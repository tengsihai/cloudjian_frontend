import { markdownLanguage } from '@codemirror/lang-markdown';

export interface FormattedMarkdown {
  text: string;
  /** 格式化后每个内容行对应的源文档行号（0-based）；自动插入的空白行为 null。 */
  lineOrigins: Array<number | null>;
}

type LineKind =
  | 'blank'
  | 'heading'
  | 'list'
  | 'fence-open'
  | 'fence-body'
  | 'fence-close'
  | 'math-open'
  | 'math-body'
  | 'math-close'
  | 'table'
  | 'protected'
  | 'other';

interface FormatLine {
  text: string;
  kind: LineKind;
  origin: number | null;
  topLevel: boolean;
  listFamily?: 'unordered' | 'ordered';
}

interface FenceOpen {
  indent: string;
  char: '`' | '~';
  len: number;
  info: string;
}

const PROTECTED_NODES = new Set(['CodeBlock', 'FencedCode', 'HTMLBlock', 'Table']);

function parseFenceOpen(text: string): FenceOpen | null {
  const match = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(text);
  if (!match) return null;
  return {
    indent: match[1],
    char: match[2][0] as '`' | '~',
    len: match[2].length,
    info: match[3].trim(),
  };
}

function isFenceClose(text: string, fence: FenceOpen) {
  const match = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/.exec(text);
  return !!match && match[2][0] === fence.char && match[2].length >= fence.len;
}

function isTableSeparator(text: string) {
  if (!text.includes('|')) return false;
  return (
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(text) ||
    /^\s*\|\s*:?-{3,}:?\s*\|\s*$/.test(text)
  );
}

function isThematicBreak(text: string) {
  return /^ {0,3}([-*_])(?:[ \t]*\1){2,}$/.test(text);
}

function leadingWhitespace(text: string) {
  return /^[ \t]*/.exec(text)?.[0] ?? '';
}

/** 借助 Markdown 语法树标出代码块、HTML 块、表格等不应改写的行。 */
function collectProtectedLines(source: string, lines: string[]) {
  const lineStarts: number[] = new Array(lines.length);
  let offset = 0;
  for (let index = 0; index < lines.length; index += 1) {
    lineStarts[index] = offset;
    offset += lines[index].length + 1;
  }
  const lineIndexAt = (position: number) => {
    let low = 0;
    let high = lines.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lineStarts[mid] <= position) {
        if (mid === lines.length - 1 || lineStarts[mid + 1] > position) return mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return Math.max(0, Math.min(lines.length - 1, high));
  };
  const protectedLines = new Set<number>();
  const tree = markdownLanguage.parser.parse(source);
  tree.iterate({
    enter(node) {
      if (!PROTECTED_NODES.has(node.name)) return;
      const fromLine = lineIndexAt(node.from);
      const toLine = lineIndexAt(Math.max(node.from, node.to - 1));
      for (let line = fromLine; line <= toLine; line += 1) protectedLines.add(line);
      return false;
    },
  });
  return protectedLines;
}

function formatPlainLine(raw: string, origin: number): FormatLine {
  const trailingMatch = /[ \t]+$/.exec(raw);
  const trailing = trailingMatch?.[0] ?? '';
  const core = trailingMatch ? raw.slice(0, trailingMatch.index) : raw;
  const hardBreak = / {2,}$/.test(trailing);

  const heading = /^([ \t]{0,3})(#{1,6})(?:[ \t]+(.*))?$/.exec(core);
  if (heading) {
    const indent = heading[1];
    const content = (heading[3] ?? '')
      .trim()
      .replace(/[ \t]+#+$/, '')
      .trim();
    return {
      text: content ? `${indent}${heading[2]} ${content}` : `${indent}${heading[2]}`,
      kind: 'heading',
      origin,
      topLevel: indent === '',
    };
  }

  // 分隔线 / Setext 下划线保持原样（`---` 紧跟段落时是 Setext 标题，不能改写成其他标记）。
  if (isThematicBreak(core) || /^ {0,3}=+$/.test(core)) {
    return { text: core, kind: 'other', origin, topLevel: leadingWhitespace(core) === '' };
  }

  const unordered = /^([ \t]*)([-*+])(?:[ \t]+(.*))?$/.exec(core);
  if (unordered) {
    const indent = unordered[1];
    const rest = unordered[3] ?? '';
    const task = /^\[([ xX])\](?:[ \t]+(.*))?$/.exec(rest);
    if (task) {
      const state = task[1].toLowerCase();
      const body = task[2] ?? '';
      const text = body ? `${indent}- [${state}] ${body}` : `${indent}- [${state}] `;
      return { text, kind: 'list', origin, topLevel: indent === '', listFamily: 'unordered' };
    }
    const body = rest.trimStart();
    const text = body ? `${indent}- ${body}${hardBreak ? '  ' : ''}` : `${indent}- `;
    return { text, kind: 'list', origin, topLevel: indent === '', listFamily: 'unordered' };
  }

  const ordered = /^([ \t]*)(\d+)([.)])(?:[ \t]+(.*))?$/.exec(core);
  if (ordered) {
    const indent = ordered[1];
    const body = (ordered[4] ?? '').trimStart();
    const text = body ? `${indent}${ordered[2]}. ${body}${hardBreak ? '  ' : ''}` : `${indent}${ordered[2]}. `;
    return { text, kind: 'list', origin, topLevel: indent === '', listFamily: 'ordered' };
  }

  return {
    text: hardBreak ? `${core}  ` : core,
    kind: 'other',
    origin,
    topLevel: leadingWhitespace(core) === '',
  };
}

function shouldInsertBlankBefore(token: FormatLine, previous: FormatLine | undefined) {
  if (!previous || previous.kind === 'blank' || !token.topLevel) return false;
  if (token.kind === 'heading' || token.kind === 'fence-open' || token.kind === 'math-open') return true;
  if (token.kind === 'table') return previous.kind !== 'table';
  if (token.kind === 'list') {
    if (previous.kind !== 'list') return true;
    return previous.topLevel && token.listFamily !== previous.listFamily;
  }
  return false;
}

function shouldInsertBlankAfter(token: FormatLine, next: FormatLine | undefined) {
  if (!next || next.kind === 'blank' || !token.topLevel) return false;
  if (token.kind === 'heading' || token.kind === 'fence-close' || token.kind === 'math-close') return true;
  if (token.kind === 'table') return next.kind !== 'table';
  if (token.kind === 'list') {
    if (next.kind === 'list') {
      return next.topLevel && token.listFamily !== next.listFamily;
    }
    return next.topLevel;
  }
  return false;
}

/** 格式化 Markdown 全文，并保留每行与原文档的对应关系用于映射光标。 */
export function formatMarkdownWithMeta(source: string): FormattedMarkdown {
  const normalized = source.replace(/\r\n?/g, '\n');
  const sourceLines = normalized.split('\n');
  // 文末换行产生的空行不作为正文行，避免未闭合围栏或受保护块每次格式化多出一个换行。
  if (sourceLines.length > 1 && sourceLines[sourceLines.length - 1] === '') sourceLines.pop();
  const protectedLines = collectProtectedLines(normalized, sourceLines);
  const tokens: FormatLine[] = [];

  for (let index = 0; index < sourceLines.length; ) {
    const raw = sourceLines[index];

    // 围栏代码块：保留内容原样，仅规范起止围栏与语言标记间距。
    const fence = parseFenceOpen(raw);
    if (fence) {
      tokens.push({
        text: `${fence.indent}${fence.char.repeat(fence.len)}${fence.info}`,
        kind: 'fence-open',
        origin: index,
        topLevel: fence.indent === '',
      });
      let end = index + 1;
      while (end < sourceLines.length && !isFenceClose(sourceLines[end], fence)) {
        tokens.push({
          text: sourceLines[end],
          kind: 'fence-body',
          origin: end,
          topLevel: false,
        });
        end += 1;
      }
      if (end < sourceLines.length) {
        tokens.push({
          text: `${fence.indent}${fence.char.repeat(fence.len)}`,
          kind: 'fence-close',
          origin: end,
          topLevel: fence.indent === '',
        });
      }
      index = end + 1;
      continue;
    }

    // 块级公式：`$$` 单独成行，内部 TeX 原样保留。
    if (raw.trim() === '$$') {
      let end = index + 1;
      while (end < sourceLines.length && sourceLines[end].trim() !== '$$') end += 1;
      if (end < sourceLines.length) {
        const indent = leadingWhitespace(raw);
        tokens.push({
          text: `${indent}$$`,
          kind: 'math-open',
          origin: index,
          topLevel: indent === '',
        });
        for (let row = index + 1; row < end; row += 1) {
          tokens.push({
            text: sourceLines[row],
            kind: 'math-body',
            origin: row,
            topLevel: false,
          });
        }
        tokens.push({
          text: `${indent}$$`,
          kind: 'math-close',
          origin: end,
          topLevel: indent === '',
        });
        index = end + 1;
        continue;
      }
    }

    // 管道表格：保持单元格内容，仅去除行尾空白。
    if (raw.includes('|') && index + 1 < sourceLines.length && isTableSeparator(sourceLines[index + 1])) {
      let end = index + 2;
      while (
        end < sourceLines.length &&
        sourceLines[end].trim() !== '' &&
        sourceLines[end].includes('|') &&
        !parseFenceOpen(sourceLines[end])
      ) {
        end += 1;
      }
      for (let row = index; row < end; row += 1) {
        tokens.push({
          text: sourceLines[row].replace(/[ \t]+$/, ''),
          kind: 'table',
          origin: row,
          topLevel: leadingWhitespace(sourceLines[row]) === '',
        });
      }
      index = end;
      continue;
    }

    if (protectedLines.has(index)) {
      tokens.push({
        text: raw,
        kind: 'protected',
        origin: index,
        topLevel: leadingWhitespace(raw) === '',
      });
      index += 1;
      continue;
    }

    if (raw.trim() === '') {
      tokens.push({ text: '', kind: 'blank', origin: index, topLevel: true });
      index += 1;
      continue;
    }

    tokens.push(formatPlainLine(raw, index));
    index += 1;
  }

  const result: FormatLine[] = [];
  const pushBlank = (origin: number | null = null) => {
    if (result.length && result[result.length - 1].kind !== 'blank') {
      result.push({ text: '', kind: 'blank', origin, topLevel: true });
    }
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.kind === 'blank') {
      if (result.length) pushBlank(token.origin);
      continue;
    }
    if (shouldInsertBlankBefore(token, result[result.length - 1])) pushBlank();
    result.push(token);
    const next = tokens[index + 1];
    if (next && next.kind !== 'blank' && shouldInsertBlankAfter(token, next)) pushBlank();
  }

  while (result.length && result[result.length - 1].kind === 'blank') result.pop();
  if (!result.length) return { text: '', lineOrigins: [] };

  return {
    text: `${result.map((line) => line.text).join('\n')}\n`,
    lineOrigins: result.map((line) => line.origin),
  };
}

export function formatMarkdown(source: string) {
  return formatMarkdownWithMeta(source).text;
}
