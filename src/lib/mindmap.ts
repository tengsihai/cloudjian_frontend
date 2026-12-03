/**
 * 极简思维导图：用缩进大纲描述树，渲染成内联 SVG 存进 Markdown 代码块。
 *
 * 选择 SVG 而不是第三方图库，是因为预览管线已支持内联 SVG（见 markdown.ts），
 * 这样导图能随笔记一起保存、导出和公开分享，不需要额外的运行时依赖。
 */
export type MindNodeShape = 'rounded' | 'rect' | 'pill';

interface MindNode {
  text: string;
  shape: MindNodeShape | null;
  /** 所属顶层分支的序号，决定节点与连线的颜色。 */
  branch: number;
  depth: number;
  line: number;
  children: MindNode[];
  x: number;
  y: number;
  parent: MindNode | null;
}

const SHAPE_RADIUS: Record<MindNodeShape, number> = {
  rounded: 8,
  rect: 0,
  pill: 15,
};

/** 行尾 `{shape:rect}` 表示该节点单独使用的形状；不写则跟随代码块默认形状。 */
const SHAPE_SUFFIX = /\s*\{shape:(rounded|rect|pill)\}\s*$/;

export function nodeShapeOf(line: string): MindNodeShape | null {
  const found = line.match(SHAPE_SUFFIX)?.[1];
  return found === 'rounded' || found === 'rect' || found === 'pill' ? found : null;
}

function stripShape(line: string) {
  return line.replace(SHAPE_SUFFIX, '');
}

/** 设置某一行的节点形状；shape 为 null 时恢复跟随默认形状。 */
export function withNodeShape(line: string, shape: MindNodeShape | null): string {
  const base = stripShape(line).replace(/\s+$/, '');
  return shape ? `${base} {shape:${shape}}` : base;
}

export const DEFAULT_MINDMAP = `中心主题
  分支一
    子节点
  分支二
    子节点`;

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseOutline(source: string): MindNode[] {
  const roots: MindNode[] = [];
  const stack: MindNode[] = [];
  source.split(/\r?\n/).forEach((rawLine, line) => {
    if (!rawLine.trim()) return;
    const expanded = rawLine.replace(/\t/g, '  ');
    const indent = expanded.length - expanded.trimStart().length;
    const node: MindNode = {
      text: stripShape(expanded.trim()),
      shape: nodeShapeOf(expanded),
      branch: 0,
      depth: Math.floor(indent / 2),
      line,
      children: [],
      x: 0,
      y: 0,
      parent: null,
    };
    while (stack.length && stack[stack.length - 1].depth >= node.depth) stack.pop();
    const parent = stack[stack.length - 1] ?? null;
    node.parent = parent;
    node.branch = parent ? parent.branch : roots.length;
    if (parent) parent.children.push(node);
    else roots.push(node);
    stack.push(node);
  });
  return roots;
}

const NODE_W = 176;
const NODE_H = 34;
const COL_GAP = 220;
const ROW_GAP = 48;
const PAD = 24;
const NODE_FONT = 13;
const BRANCH_COLORS = [
  'var(--mm-1)',
  'var(--mm-2)',
  'var(--mm-3)',
  'var(--mm-4)',
  'var(--mm-5)',
  'var(--mm-6)',
];

function branchColor(branch: number) {
  return BRANCH_COLORS[Math.abs(branch) % BRANCH_COLORS.length];
}

/** 估算文字宽度并截断，保证节点里的标题不会溢出圆角框。 */
function fitLabel(text: string) {
  const limit = NODE_W - 24;
  let width = 0;
  let result = '';
  for (const char of text) {
    const charWidth = /[⺀-￿]/.test(char) ? NODE_FONT : NODE_FONT * 0.56;
    if (width + charWidth > limit - NODE_FONT * 0.8) return `${result}…`;
    width += charWidth;
    result += char;
  }
  return result;
}

/** 返回可直接内嵌的 SVG 字符串；输入为空时返回 null。 */
export function renderMindmapSvg(
  source: string,
  shape: MindNodeShape = 'rounded',
  selectedLine?: number,
): string | null {
  const roots = parseOutline(source);
  if (!roots.length) return null;

  let cursorY = PAD;
  let maxDepth = 0;
  const ordered: MindNode[] = [];

  function place(node: MindNode, depth: number): number {
    node.depth = depth;
    node.x = PAD + depth * COL_GAP;
    maxDepth = Math.max(maxDepth, depth);
    ordered.push(node);
    if (!node.children.length) {
      node.y = cursorY;
      cursorY += ROW_GAP;
      return node.y;
    }
    const childrenY = node.children.map((child) => place(child, depth + 1));
    node.y = (childrenY[0] + childrenY[childrenY.length - 1]) / 2;
    return node.y;
  }

  roots.forEach((root) => place(root, 0));

  const width = PAD * 2 + maxDepth * COL_GAP + NODE_W;
  const height = Math.max(cursorY, PAD * 2 + NODE_H);

  const edges: string[] = [];
  const boxes: string[] = [];
  for (const node of ordered) {
    const y = node.y;
    for (const child of node.children) {
      const x1 = node.x + NODE_W;
      const y1 = y + NODE_H / 2;
      const x2 = child.x;
      const y2 = child.y + NODE_H / 2;
      const mid = (x1 + x2) / 2;
      edges.push(
        `<path d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}" fill="none" stroke="${branchColor(child.branch)}" stroke-width="2" stroke-linecap="round" stroke-opacity="0.7" />`,
      );
    }
    const selected = selectedLine === node.line;
    const isRoot = node.depth === 0;
    const color = branchColor(node.branch);
    const fill = selected ? 'var(--accent-soft)' : isRoot ? color : 'var(--surface)';
    const stroke = selected ? 'var(--accent)' : color;
    const textFill = isRoot && !selected ? 'var(--on-accent)' : 'var(--ink-1)';
    const label = fitLabel(node.text);
    const rectStroke =
      isRoot && !selected
        ? ' stroke="none"'
        : ` stroke="${stroke}" stroke-width="${selected ? 2.5 : 1.5}"`;
    boxes.push(
      `<g class="mind-node${isRoot ? ' mind-root' : ''}${selected ? ' on' : ''}" data-node="${node.line}" role="button" tabindex="0"><rect x="${node.x}" y="${y}" width="${NODE_W}" height="${NODE_H}" rx="${SHAPE_RADIUS[node.shape ?? shape]}" fill="${fill}"${rectStroke} />` +
        `<text x="${node.x + NODE_W / 2}" y="${y + NODE_H / 2}" text-anchor="middle" dominant-baseline="central" font-size="${NODE_FONT}" font-family="var(--font)" font-weight="${isRoot ? 600 : 500}" fill="${textFill}">${escapeXml(label)}</text></g>`,
    );
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="思维导图">` +
    edges.join('') +
    boxes.join('') +
    '</svg>'
  );
}

/** 把大纲包成 ```mindmap 代码块，供编辑器插入；形状写在围栏语言后。 */
export function mindmapBlock(outline: string, shape: MindNodeShape = 'rounded') {
  const meta = shape === 'rounded' ? 'mindmap' : `mindmap shape=${shape}`;
  return [`\`\`\`${meta}`, outline.trim(), '```'].join('\n');
}

/** 从围栏语言里解析导图形状。 */
export function mindmapShapeFromLanguage(language: string): MindNodeShape {
  const shape = language.match(/shape=(\w+)/)?.[1];
  return shape === 'rect' || shape === 'pill' ? shape : 'rounded';
}
