import { RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { localize } from './i18n';
import { resolveAssetPreview } from './assets';

export interface LivePreviewHandlers {
  noteId: string;
  onFullscreen: (src: string, alt: string) => void;
  onDelete: (src: string, alt: string, assetId: string | null) => void;
}

interface Entry {
  from: number;
  to: number;
  decoration: Decoration;
}

type FullscreenHandler = (src: string, alt: string) => void;
type DeleteHandler = (src: string, alt: string, assetId: string | null) => void;

class TextWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly className: string,
  ) {
    super();
  }

  eq(other: TextWidget) {
    return other.text === this.text && other.className === this.className;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = this.className;
    span.textContent = this.text;
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

class TableWidget extends WidgetType {
  constructor(private readonly rows: string[][]) {
    super();
  }

  eq(other: TableWidget) {
    return other.rows.length === this.rows.length &&
      other.rows.every((row, index) => row.join('\u0001') === this.rows[index].join('\u0001'));
  }

  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-table-wrap';
    const table = document.createElement('table');
    table.className = 'cm-lp-table';
    const [head, ...body] = this.rows;
    if (head) {
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      for (const cell of head) {
        const th = document.createElement('th');
        th.textContent = cell;
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      table.appendChild(thead);
    }
    const tbody = document.createElement('tbody');
    for (const row of body) {
      const tr = document.createElement('tr');
      for (const cell of row) {
        const td = document.createElement('td');
        td.textContent = cell;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly assetId: string | null,
    private readonly noteId: string,
    private readonly onFullscreen: FullscreenHandler,
    private readonly onDelete: DeleteHandler,
  ) {
    super();
  }

  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt;
  }

  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = 'cm-lp-image';
    const image = document.createElement('img');
    image.alt = this.alt;
    image.loading = 'lazy';
    if (/^asset:\/\//i.test(this.src)) {
      if (this.assetId) void resolveAssetPreview(this.assetId, this.noteId).then((url) => {
        if (url) image.src = url;
      });
    } else {
      image.src = this.src;
    }

    const actions = document.createElement('span');
    actions.className = 'cm-lp-image-actions';
    const full = document.createElement('button');
    full.type = 'button';
    full.textContent = '⤢';
    full.title = localize('全屏预览');
    full.setAttribute('aria-label', localize('全屏预览'));
    full.addEventListener('mousedown', (event) => event.preventDefault());
    full.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onFullscreen(image.src || this.src, this.alt);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '✕';
    remove.title = localize('删除图片');
    remove.setAttribute('aria-label', localize('删除图片'));
    remove.addEventListener('mousedown', (event) => event.preventDefault());
    remove.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onDelete(image.src || this.src, this.alt, this.assetId);
    });
    actions.append(full, remove);
    wrap.append(image, actions);
    return wrap;
  }

  ignoreEvent() {
    return false;
  }
}

function parseTableRow(text: string) {
  return text
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableRow(text: string) {
  return /^\s*\|.*\|/.test(text);
}

function isTableSeparator(text: string) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(text);
}

function buildDecorations(view: EditorView, handlers: LivePreviewHandlers): DecorationSet {
  const entries: Entry[] = [];
  const doc = view.state.doc;
  const ranges = view.state.selection.ranges;
  /** 光标是否落在某个语法片段里；在片段内显示原始标记便于编辑，否则就地渲染。 */
  const cursorIn = (from: number, to: number) =>
    ranges.some((range) => range.from <= to && range.to >= from);

  const addReplace = (from: number, to: number) => {
    if (to > from) entries.push({ from, to, decoration: Decoration.replace({}) });
  };
  const addMark = (from: number, to: number, cls: string) => {
    if (to > from) entries.push({ from, to, decoration: Decoration.mark({ class: cls }) });
  };
  const addLine = (pos: number, cls: string) => {
    entries.push({ from: pos, to: pos, decoration: Decoration.line({ class: cls }) });
  };

  let inFence = false;
  for (let index = 1; index <= doc.lines; index += 1) {
    const line = doc.line(index);
    const text = line.text;

    // 代码围栏：隐藏围栏行，内容行加代码块底色。
    if (/^\s*(```|~~~)/.test(text)) {
      addLine(line.from, 'cm-lp-fence');
      if (!cursorIn(line.from, line.to)) addReplace(line.from, line.to);
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      addLine(line.from, 'cm-lp-codeblock');
      continue;
    }

    // 表格：整块替换为 HTML 表格；光标进入表格时显示原始 Markdown。
    if (isTableRow(text) && index + 1 <= doc.lines && isTableSeparator(doc.line(index + 1).text)) {
      let endIndex = index + 2;
      while (endIndex <= doc.lines && isTableRow(doc.line(endIndex).text)) endIndex += 1;
      const start = line.from;
      const end = doc.line(endIndex - 1).to;
      if (!cursorIn(start, end)) {
        const rows: string[][] = [parseTableRow(text)];
        for (let rowIndex = index + 2; rowIndex < endIndex; rowIndex += 1) {
          rows.push(parseTableRow(doc.line(rowIndex).text));
        }
        entries.push({
          from: start,
          to: end,
          decoration: Decoration.replace({ widget: new TableWidget(rows), block: true }),
        });
        index = endIndex - 1;
        continue;
      }
    }

    // 分隔线
    const hr = text.match(/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/);
    if (hr) {
      addLine(line.from, 'cm-lp-hr');
      if (!cursorIn(line.from, line.to)) addReplace(line.from, line.to);
      continue;
    }

    const heading = text.match(/^(#{1,6})\s+/);
    if (heading) {
      addLine(line.from, `cm-lp-h${heading[1].length}`);
      if (!cursorIn(line.from, line.from + heading[0].length)) {
        addReplace(line.from, line.from + heading[0].length);
      }
    }

    const quote = text.match(/^>\s?/);
    if (quote) {
      addLine(line.from, 'cm-lp-quote');
      if (!cursorIn(line.from, line.from + quote[0].length)) {
        addReplace(line.from, line.from + quote[0].length);
      }
    }

    const task = text.match(/^(\s*)([-*+]|\d+\.)\s+\[([ xX])\]\s+/);
    const list = task ?? text.match(/^(\s*)([-*+]|\d+\.)\s+/);
    if (list) {
      addLine(line.from, 'cm-lp-list');
      const markerStart = line.from + list[1].length;
      const markerEnd = line.from + list[0].length;
      if (task) {
        if (!cursorIn(markerStart, markerEnd)) {
          entries.push({
            from: markerStart,
            to: markerEnd,
            decoration: Decoration.replace({
              widget: new TextWidget(task[3].toLowerCase() === 'x' ? '☑ ' : '☐ ', 'cm-lp-checkbox'),
            }),
          });
        }
      } else if (/^[-*+]$/.test(list[2]) && !cursorIn(markerStart, markerEnd)) {
        entries.push({
          from: markerStart,
          to: markerEnd,
          decoration: Decoration.replace({ widget: new TextWidget('• ', 'cm-lp-bullet') }),
        });
      }
    }

    const imagePattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match: RegExpExecArray | null;
    const claimed: Array<[number, number]> = [];
    while ((match = imagePattern.exec(text))) {
      const from = line.from + match.index;
      const to = from + match[0].length;
      claimed.push([from, to]);
      if (cursorIn(from, to)) continue;
      const assetId = match[2].match(/^asset:\/\/([^/?#]+)/i)?.[1] ?? null;
      entries.push({
        from,
        to,
        decoration: Decoration.replace({
          widget: new ImageWidget(
            match[2],
            match[1],
            assetId,
            handlers.noteId,
            handlers.onFullscreen,
            handlers.onDelete,
          ),
        }),
      });
    }
    const insideWidget = (from: number, to: number) =>
      claimed.some(([start, end]) => from < end && to > start);

    const patterns: Array<{ regex: RegExp; mark: string }> = [
      { regex: /\*\*\*([^*\n]+)\*\*\*/g, mark: 'cm-lp-strong cm-lp-em' },
      { regex: /\*\*([^*\n]+)\*\*/g, mark: 'cm-lp-strong' },
      { regex: /~~([^~\n]+)~~/g, mark: 'cm-lp-strike' },
      { regex: /(?<!\*)\*([^*\n]+)\*(?!\*)/g, mark: 'cm-lp-em' },
      { regex: /(?<!_)_([^_\n]+)_(?!_)/g, mark: 'cm-lp-em' },
      { regex: /`([^`\n]+)`/g, mark: 'cm-lp-code' },
    ];
    const claimedInline: Array<[number, number]> = [];

    for (const pattern of patterns) {
      pattern.regex.lastIndex = 0;
      while ((match = pattern.regex.exec(text))) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (
          insideWidget(start, end) ||
          cursorIn(start, end) ||
          claimedInline.some(([claimedFrom, claimedTo]) => start < claimedTo && end > claimedFrom)
        ) {
          continue;
        }
        const side = (match[0].length - match[1].length) / 2;
        addReplace(start, start + side);
        addReplace(end - side, end);
        addMark(start + side, end - side, pattern.mark);
        claimedInline.push([start, end]);
      }
    }

    const linkPattern = /\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    while ((match = linkPattern.exec(text))) {
      const start = line.from + match.index;
      const end = start + match[0].length;
      if (insideWidget(start, end) || cursorIn(start, end)) continue;
      const labelStart = start + 1;
      const labelEnd = labelStart + match[1].length;
      addReplace(start, labelStart);
      addReplace(labelEnd, end);
      addMark(labelStart, labelEnd, 'cm-lp-link');
    }
  }

  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  let lastFrom = -1;
  let lastTo = -1;
  for (const entry of entries) {
    if (entry.from === lastFrom && entry.to === lastTo) continue;
    if (entry.from < lastFrom || (entry.from === lastFrom && entry.to < lastTo)) continue;
    builder.add(entry.from, entry.to, entry.decoration);
    lastFrom = entry.from;
    lastTo = entry.to;
  }
  return builder.finish();
}

/** 所见即所得：在 CodeMirror 上隐藏 Markdown 标记、就地渲染强调、表格与图片。 */
export function livePreview(handlers: LivePreviewHandlers) {
  class Plugin {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view, handlers);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        this.decorations = buildDecorations(update.view, handlers);
      }
    }
  }

  return ViewPlugin.fromClass(Plugin, {
    decorations: (plugin: Plugin) => plugin.decorations,
  });
}
