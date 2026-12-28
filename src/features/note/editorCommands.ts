import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { CalloutType } from '../../lib/callouts';
import { mermaidTemplateBlock } from '../../lib/mermaidTemplates';
import { formatMarkdownWithMeta } from '../../lib/markdownFormat';

/** 选区包裹：选中文本加前后标记；无选区时插入占位文本并选中。 */
export function wrapInline(view: EditorView, before: string, after = before, placeholder = '文本') {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const text = selected || placeholder;
  view.dispatch({
    changes: { from, to, insert: `${before}${text}${after}` },
    selection: { anchor: from + before.length, head: from + before.length + text.length },
  });
  view.focus();
}

function selectedLines(view: EditorView) {
  const { from, to } = view.state.selection.main;
  const first = view.state.doc.lineAt(from);
  const last = view.state.doc.lineAt(to);
  const lines = [];
  for (let n = first.number; n <= last.number; n += 1) lines.push(view.state.doc.line(n));
  return lines;
}

/** 行首标记（引用、列表）：全部已带标记时移除，否则补齐。 */
export function toggleLinePrefix(view: EditorView, prefix: string) {
  const lines = selectedLines(view);
  const allPrefixed = lines.every((line) => line.text.startsWith(prefix));
  const changes = lines.map((line) =>
    allPrefixed
      ? { from: line.from, to: line.from + prefix.length, insert: '' }
      : { from: line.from, insert: prefix },
  );
  // 插入前缀后把光标映射到标记之后，否则光标停在前缀内部，所见即所得会继续
  // 显示原始标记（`- `），看起来像列表没渲染。
  const mapped = view.state.changes(changes);
  const selection = EditorSelection.create(
    view.state.selection.ranges.map((range) => range.map(mapped, 1)),
    view.state.selection.mainIndex,
  );
  view.dispatch({ changes, selection });
  view.focus();
}

/** 任务列表：全部已是任务项时移除标记，否则给每行补 `- [ ] `。 */
export function toggleTaskList(view: EditorView) {
  const task = /^\s*[-*+]\s+\[[ xX]\]\s+/;
  const lines = selectedLines(view);
  const allTasks = lines.every((line) => task.test(line.text));
  const changes = lines.map((line) => {
    const match = task.exec(line.text);
    if (allTasks && match) {
      return { from: line.from, to: line.from + match[0].length, insert: '' };
    }
    return match ? null : { from: line.from, insert: '- [ ] ' };
  }).filter((change): change is { from: number; to?: number; insert: string } => !!change);
  const mapped = view.state.changes(changes);
  const selection = EditorSelection.create(
    view.state.selection.ranges.map((range) => range.map(mapped, 1)),
    view.state.selection.mainIndex,
  );
  view.dispatch({ changes, selection });
  view.focus();
}

/** 标题：同一级别再点一次取消，跨级别直接替换。 */
export function toggleHeading(view: EditorView, level: number) {
  const prefix = `${'#'.repeat(level)} `;
  const changes = selectedLines(view).map((line) => {
    const match = /^#{1,6}\s+/.exec(line.text);
    if (!match) return { from: line.from, insert: prefix };
    if (match[0] === prefix) return { from: line.from, to: line.from + match[0].length, insert: '' };
    return { from: line.from, to: line.from + match[0].length, insert: prefix };
  });
  view.dispatch({ changes });
  view.focus();
}

/** 代码块：包裹选区，无选区时插入空块并把光标放进块内。 */
export function insertCodeBlock(view: EditorView) {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const body = selected || '';
  const insert = `\`\`\`\n${body}\n\`\`\``;
  const anchor = from + 4;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor, head: anchor + body.length },
  });
  view.focus();
}

/** 计算插入独立块时与上下文之间的空行分隔。 */
function blockPadding(view: EditorView) {
  const { from, to } = view.state.selection.main;
  const before = from > 0 ? view.state.sliceDoc(from - 1, from) : '';
  const after = to < view.state.doc.length ? view.state.sliceDoc(to, to + 1) : '';
  return {
    from,
    to,
    prefix: before && before !== '\n' ? '\n\n' : '',
    suffix: after && after !== '\n' ? '\n\n' : '\n',
  };
}

/** 在光标处插入一段独立的块（如思维导图），自动与上下文空行分隔。 */
export function insertBlock(view: EditorView, block: string) {
  const { from, to, prefix, suffix } = blockPadding(view);
  const content = `${prefix}${block}${suffix}`;
  view.dispatch({
    changes: { from, to, insert: content },
    selection: { anchor: from + content.length },
  });
  view.focus();
}

/**
 * 提示块：无选区在光标处插入 `> [!TYPE]` 与占位文本并选中占位；
 * 有选区把选中文本逐行加 `> ` 前缀作为提示块正文，前后按块级元素补空行隔离。
 */
export function insertCallout(view: EditorView, type: CalloutType, placeholder = '提示内容') {
  const header = `> [!${type.toUpperCase()}]`;
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  if (selected) {
    const body = selected.replace(/\n+$/, '');
    const quoted = body
      .split('\n')
      .map((line) => (line ? `> ${line}` : '>'))
      .join('\n');
    const block = `${header}\n${quoted}`;
    const before = from > 0 ? view.state.sliceDoc(from - 1, from) : '';
    const after = to < view.state.doc.length ? view.state.sliceDoc(to, to + 1) : '';
    const prefix = before && before !== '\n' ? '\n\n' : '';
    let suffix = '';
    if (after) {
      if (after !== '\n') suffix = '\n\n';
      else {
        const next = to + 1 < view.state.doc.length ? view.state.sliceDoc(to + 1, to + 2) : '';
        suffix = next && next !== '\n' ? '\n' : '';
      }
    }
    view.dispatch({
      changes: { from, to, insert: `${prefix}${block}${suffix}` },
      selection: { anchor: from + prefix.length + block.length },
    });
    view.focus();
    return;
  }
  const { from: start, to: end, prefix, suffix } = blockPadding(view);
  const block = `${header}\n> ${placeholder}`;
  const insert = `${prefix}${block}${suffix}`;
  const placeholderStart = start + prefix.length + header.length + 3;
  view.dispatch({
    changes: { from: start, to: end, insert },
    selection: { anchor: placeholderStart, head: placeholderStart + placeholder.length },
  });
  view.focus();
}

/** 插入 Mermaid 图表模板：在光标处插入带围栏的块，光标落在块后方便立刻看到渲染结果。 */
export function insertDiagram(view: EditorView, key: string) {
  const block = mermaidTemplateBlock(key);
  if (!block) return;
  insertBlock(view, block);
}

/** 数学公式：单行选区包成 `$...$`，否则插入 `$$` 块级公式并把公式体选中，输入即替换。 */
export function insertMathFormula(view: EditorView, example = 'E = mc^2') {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  if (selected && !selected.includes('\n')) {
    view.dispatch({
      changes: { from, to, insert: `$${selected}$` },
      selection: { anchor: from + 1, head: from + 1 + selected.length },
    });
    view.focus();
    return;
  }
  const body = selected || example;
  const { from: start, to: end, prefix, suffix } = blockPadding(view);
  const insert = `${prefix}$$\n${body}\n$$${suffix}`;
  const bodyStart = start + prefix.length + 3;
  view.dispatch({
    changes: { from: start, to: end, insert },
    selection: { anchor: bodyStart, head: bodyStart + body.length },
  });
  view.focus();
}

/** 化学公式（mhchem `\ce{}`）：单行选区包成行内公式，否则插入块级公式并选中示例式量。 */
export function insertChemistryFormula(view: EditorView, example = 'H2O') {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  if (selected && !selected.includes('\n')) {
    const insert = `$\\ce{${selected}}$`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + 5, head: from + 5 + selected.length },
    });
    view.focus();
    return;
  }
  const body = `\\ce{${selected || example}}`;
  const { from: start, to: end, prefix, suffix } = blockPadding(view);
  const insert = `${prefix}$$\n${body}\n$$${suffix}`;
  const bodyStart = start + prefix.length + 3;
  const selectFrom = bodyStart + 4;
  view.dispatch({
    changes: { from: start, to: end, insert },
    selection: { anchor: selectFrom, head: selectFrom + (selected || example).length },
  });
  view.focus();
}

/** 插入文件链接：有选区用选区作文本，否则用文件名。 */
export function insertFileLink(view: EditorView, filename: string, url: string) {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to) || filename;
  const insert = `[${text}](${url})`;
  const anchor = from + insert.length;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor } });
  view.focus();
}

/** 链接：有选区用选区作文本，否则插入占位；选中 URL 位置便于直接替换。 */
export function insertLink(view: EditorView, placeholder = '链接文字') {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to) || placeholder;
  const url = 'https://';
  const insert = `[${selected}](${url})`;
  const urlStart = from + selected.length + 3;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: urlStart, head: urlStart + url.length },
  });
  view.focus();
}

/** 格式化整篇 Markdown 文档，并尽量保持当前光标 / 选区位置。 */
export function formatMarkdownDocument(view: EditorView) {
  const current = view.state.doc.toString();
  const { text, lineOrigins } = formatMarkdownWithMeta(current);
  if (text === current) {
    view.focus();
    return;
  }

  const contentLines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of contentLines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }
  const originToLine = new Map<number, number>();
  lineOrigins.forEach((origin, lineIndex) => {
    if (origin !== null && !originToLine.has(origin)) originToLine.set(origin, lineIndex);
  });

  const mapPosition = (position: number) => {
    const oldLine = view.state.doc.lineAt(position);
    const oldLineIndex = oldLine.number - 1;
    const column = position - oldLine.from;
    const exact = originToLine.get(oldLineIndex);
    if (exact !== undefined) {
      const lineStart = lineStarts[exact] ?? text.length;
      const lineLength = contentLines[exact]?.length ?? 0;
      return lineStart + Math.min(column, lineLength);
    }
    // 原行被合并 / 删除（例如多余的空白行）时，落到其后第一行行首；否则落到文末。
    for (let index = 0; index < lineOrigins.length; index += 1) {
      const origin = lineOrigins[index];
      if (origin !== null && origin > oldLineIndex) {
        return lineStarts[index] ?? text.length;
      }
    }
    return text.length;
  };

  const selection = EditorSelection.create(
    view.state.selection.ranges.map((range) =>
      EditorSelection.range(mapPosition(range.anchor), mapPosition(range.head)),
    ),
    view.state.selection.mainIndex,
  );
  view.dispatch({
    changes: { from: 0, to: current.length, insert: text },
    selection,
  });
  view.focus();
}
