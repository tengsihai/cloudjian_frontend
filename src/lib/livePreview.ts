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

function buildDecorations(view: EditorView, handlers: LivePreviewHandlers): DecorationSet {
  const entries: Entry[] = [];
  const doc = view.state.doc;
  const ranges = view.state.selection.ranges;
  const cursorOnLine = (from: number, to: number) =>
    ranges.some((range) => range.from <= to && range.to >= from);

  const addReplace = (from: number, to: number) => {
    if (to > from) entries.push({ from, to, decoration: Decoration.replace({}) });
  };
  const addMark = (from: number, to: number, cls: string) => {
    if (to > from) entries.push({ from, to, decoration: Decoration.mark({ class: cls }) });
  };

  let inFence = false;
  for (let index = 1; index <= doc.lines; index += 1) {
    const line = doc.line(index);
    const text = line.text;
    if (/^\s*(```|~~~)/.test(text)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const active = cursorOnLine(line.from, line.to);

    const heading = text.match(/^(#{1,6})\s+/);
    if (heading) {
      entries.push({
        from: line.from,
        to: line.from,
        decoration: Decoration.line({ class: `cm-lp-h${heading[1].length}` }),
      });
      if (!active) addReplace(line.from, line.from + heading[0].length);
    }

    const quote = text.match(/^>\s?/);
    if (quote) {
      entries.push({
        from: line.from,
        to: line.from,
        decoration: Decoration.line({ class: 'cm-lp-quote' }),
      });
      if (!active) addReplace(line.from, line.from + quote[0].length);
    }

    const list = text.match(/^(\s*)([-*+]|\d+\.)\s+/);
    if (list) {
      entries.push({
        from: line.from,
        to: line.from,
        decoration: Decoration.line({ class: 'cm-lp-list' }),
      });
    }

    if (active) continue;

    const imagePattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match: RegExpExecArray | null;
    const claimed: Array<[number, number]> = [];
    while ((match = imagePattern.exec(text))) {
      const from = line.from + match.index;
      const to = from + match[0].length;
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
      claimed.push([from, to]);
    }
    const insideWidget = (from: number, to: number) =>
      claimed.some(([start, end]) => from < end && to > start);

    const patterns: Array<{ regex: RegExp; mark: string; markers: 'both' | 'outside' }> = [
      { regex: /\*\*([^*\n]+)\*\*/g, mark: 'cm-lp-strong', markers: 'both' },
      { regex: /~~([^~\n]+)~~/g, mark: 'cm-lp-strike', markers: 'both' },
      { regex: /(?<!\*)\*([^*\n]+)\*(?!\*)/g, mark: 'cm-lp-em', markers: 'both' },
      { regex: /(?<!_)_([^_\n]+)_(?!_)/g, mark: 'cm-lp-em', markers: 'both' },
      { regex: /`([^`\n]+)`/g, mark: 'cm-lp-code', markers: 'both' },
    ];

    for (const pattern of patterns) {
      pattern.regex.lastIndex = 0;
      while ((match = pattern.regex.exec(text))) {
        const start = line.from + match.index;
        const end = start + match[0].length;
        if (insideWidget(start, end)) continue;
        const marker = pattern.markers === 'both' ? match[0].length - match[1].length : 0;
        const side = marker / 2;
        addReplace(start, start + side);
        addReplace(end - side, end);
        addMark(start + side, end - side, pattern.mark);
      }
    }

    const linkPattern = /\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    while ((match = linkPattern.exec(text))) {
      const start = line.from + match.index;
      if (insideWidget(start, start + match[0].length)) continue;
      const labelStart = start + 1;
      const labelEnd = labelStart + match[1].length;
      addReplace(start, labelStart);
      addReplace(labelEnd, start + match[0].length);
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

/** 所见即所得：在 CodeMirror 上隐藏 Markdown 标记、就地渲染强调与图片。 */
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
