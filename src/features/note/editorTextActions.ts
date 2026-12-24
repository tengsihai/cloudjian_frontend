import type { EditorView } from '@codemirror/view';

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

/** 插入文件链接：有选区用选区作文本，否则用文件名。 */
export function insertFileLink(view: EditorView, filename: string, url: string) {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to) || filename;
  const insert = `[${text}](${url})`;
  const anchor = from + insert.length;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor } });
  view.focus();
}
