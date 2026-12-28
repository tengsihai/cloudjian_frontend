/**
 * 预览任务列表勾选：定位 Markdown 正文中的任务列表行并按序号切换 `[ ]` / `[x]`。
 *
 * 预览 / 分屏右侧渲染的复选框顺序与正文中「任务列表项」行顺序一一对应；
 * 扫描口径对齐 marked 的 GFM 任务列表解析：列表标记后 `[ ]` / `[x]` / `[X]`
 * 且紧跟空白与内容；跳过围栏代码块（``` / ~~~）与顶层缩进代码块；
 * 支持嵌套列表、有序列表与引用块 / 提示块内的任务项。
 */

const QUOTE_PREFIX_RE = /^(?: {0,3}> ?)*/;
const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;
const THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}$/;
const LIST_ITEM_RE = /^( *)(\d{1,9}[.)]|[-*+])(?:([ \t]+)(.*))?$/;
// 与 marked 的 listIsTask 同口径：`[ ]` / `[x]` / `[X]` 后必须有空白和非空白内容。
const TASK_TEXT_RE = /^\[[ xX]\][ \t]+\S/;
const TASK_STATE_LINE_RE = /^((?: {0,3}> ?)* *(?:\d{1,9}[.)]|[-*+])[ \t]+\[)([ xX])(\])/;

/** 正文中任务列表项所在的行下标（从 0 开始），顺序与预览渲染出的复选框一致。 */
export function taskListLineIndices(source: string): number[] {
  const lines = source.split('\n');
  const indices: number[] = [];
  // 当前嵌套列表栈：只关心缩进，用于区分列表内缩进与顶层缩进代码块。
  const stack: number[] = [];
  let fence: { char: string; len: number } | null = null;

  lines.forEach((rawLine, index) => {
    const quote = QUOTE_PREFIX_RE.exec(rawLine)?.[0] ?? '';
    const line = rawLine.slice(quote.length);

    if (fence) {
      const close = FENCE_CLOSE_RE.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) fence = null;
      return;
    }
    const fenceOpen = FENCE_OPEN_RE.exec(line);
    if (fenceOpen) {
      fence = { char: fenceOpen[1][0], len: fenceOpen[1].length };
      const indent = /^ */.exec(line)?.[0].length ?? 0;
      while (stack.length && stack[stack.length - 1] >= indent) stack.pop();
      return;
    }
    if (line.trim() === '') return;

    const indent = /^ */.exec(line)?.[0].length ?? 0;
    while (stack.length && stack[stack.length - 1] >= indent) stack.pop();
    if (THEMATIC_BREAK_RE.test(line) || (!stack.length && indent >= 4)) return;

    const item = LIST_ITEM_RE.exec(line);
    if (!item) return;
    stack.push(indent);
    if (TASK_TEXT_RE.test(item[4] ?? '')) indices.push(index);
  });

  return indices;
}

/** 切换指定序号任务项的勾选状态，返回更新后的正文；序号无效或无法定位时返回 null。 */
export function toggleTaskListItem(source: string, index: number, checked: boolean): string | null {
  const lineIndex = taskListLineIndices(source)[index];
  if (lineIndex === undefined) return null;
  const lines = source.split('\n');
  const line = lines[lineIndex];
  const next = line.replace(TASK_STATE_LINE_RE, (_match, head: string, _state: string, tail: string) => {
    const state = checked ? 'x' : ' ';
    return `${head}${state}${tail}`;
  });
  if (next === line) return null;
  lines[lineIndex] = next;
  return lines.join('\n');
}
