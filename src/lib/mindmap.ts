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
  /** 双向布局时节点在中心主题的哪一侧。 */
  side: 1 | -1;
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

/** 节点行里的纯文字（去掉形状后缀与缩进）。 */
export function nodeLabelOf(line: string) {
  return stripShape(line).trim();
}

/** 只改节点文字，保留缩进与行尾形状标记。 */
export function withNodeLabel(line: string, label: string) {
  const indent = line.match(/^\s*/)?.[0] ?? '';
  const shape = nodeShapeOf(line);
  return `${indent}${label.trim()}${shape ? ` {shape:${shape}}` : ''}`;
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
      side: 1,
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
    // 中心主题按顺序取色；第一层分支各自一色，更深层继承父分支。
    node.branch = !parent ? roots.length : parent.depth === 0 ? parent.children.length : parent.branch;
    if (parent) parent.children.push(node);
    else roots.push(node);
    stack.push(node);
  });
  return roots;
}

export const MIND_NODE_WIDTH = 176;
const NODE_W = MIND_NODE_WIDTH;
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

function estimateWidth(text: string) {
  let width = 0;
  for (const char of text) width += /[⺀-￿]/.test(char) ? NODE_FONT : NODE_FONT * 0.56;
  return width;
}

/** 估算文字宽度并截断，保证节点里的标题不会溢出可点击区域。 */
function fitLabel(text: string) {
  const limit = NODE_W - 24;
  let result = '';
  for (const char of text) {
    if (estimateWidth(result + char) > limit - NODE_FONT * 0.8) return `${result}…`;
    result += char;
  }
  return result;
}

export type MindDirection =
  | 'right'
  | 'left'
  | 'both'
  | 'up'
  | 'down'
  | 'right-up'
  | 'right-down'
  | 'left-up'
  | 'left-down';

/** 子树占用的纵向空间：叶子按一行，父节点等于所有子节点高度之和。 */
function nodeHeight(node: MindNode, rowGap = ROW_GAP): number {
  return node.children.length
    ? node.children.reduce((sum, child) => sum + nodeHeight(child, rowGap), 0)
    : rowGap;
}

/** 在给定顶端位置递归分配 y，父节点垂直居中于首尾子节点之间。 */
function assignY(node: MindNode, top: number, rowGap = ROW_GAP) {
  if (!node.children.length) {
    node.y = top + (rowGap - NODE_H) / 2;
    return;
  }
  let cursor = top;
  for (const child of node.children) {
    assignY(child, cursor, rowGap);
    cursor += nodeHeight(child, rowGap);
  }
  node.y = (node.children[0].y + node.children[node.children.length - 1].y) / 2;
}

const DIAGONAL = Math.SQRT1_2;
/** 每种布局的方向向量、层间距与兄弟节点间距（横向/纵向/斜向各一套）。 */
const DIRECTION_SPECS: Record<
  Exclude<MindDirection, 'both'>,
  { cos: number; sin: number; rowGap: number; depthStep: number }
> = {
  right: { cos: 1, sin: 0, rowGap: ROW_GAP, depthStep: COL_GAP },
  left: { cos: -1, sin: 0, rowGap: ROW_GAP, depthStep: COL_GAP },
  down: { cos: 0, sin: 1, rowGap: 200, depthStep: 96 },
  up: { cos: 0, sin: -1, rowGap: 200, depthStep: 96 },
  'right-down': { cos: DIAGONAL, sin: DIAGONAL, rowGap: 240, depthStep: 200 },
  'left-down': { cos: -DIAGONAL, sin: DIAGONAL, rowGap: 240, depthStep: 200 },
  'left-up': { cos: -DIAGONAL, sin: -DIAGONAL, rowGap: 240, depthStep: 200 },
  'right-up': { cos: DIAGONAL, sin: -DIAGONAL, rowGap: 240, depthStep: 200 },
};

function markSide(node: MindNode, side: 1 | -1) {
  node.side = side;
  node.children.forEach((child) => markSide(child, side));
}

function collectNodes(node: MindNode, out: MindNode[]) {
  out.push(node);
  node.children.forEach((child) => collectNodes(child, out));
}

function edgePath(parent: MindNode, child: MindNode, parentWidth: number) {
  const y1 = parent.y + NODE_H / 2;
  const y2 = child.y + NODE_H / 2;
  const right = child.side > 0;
  const parentIsRoot = parent.depth === 0;
  // 文字节点没有可见边框：线从父节点文字末端出发，落到子节点文字开头，确保「连着」。
  const x1 = right
    ? parentIsRoot
      ? parent.x + NODE_W
      : parent.x + 10 + parentWidth + 2
    : parentIsRoot
      ? parent.x
      : parent.x + NODE_W - 10 - parentWidth - 2;
  const x2 = right ? child.x + 9 : child.x + NODE_W - 9;
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

/** 从文字中心沿连线的相反方向退到文字边缘，保证线贴着文字而不压字。 */
function textAnchor(cx: number, cy: number, dx: number, dy: number, halfWidth: number) {
  const scale = Math.min(
    Math.max(halfWidth, 8) / (Math.abs(dx) || 1e-6),
    (NODE_H / 2) / (Math.abs(dy) || 1e-6),
  );
  return [cx + dx * scale, cy + dy * scale] as const;
}

function edgePathGeneric(
  parent: MindNode,
  child: MindNode,
  parentWidth: number,
  childWidth: number,
) {
  const pcx = parent.x + NODE_W / 2;
  const pcy = parent.y + NODE_H / 2;
  const ccx = child.x + NODE_W / 2;
  const ccy = child.y + NODE_H / 2;
  const dx = ccx - pcx;
  const dy = ccy - pcy;
  const [x1, y1] = textAnchor(
    pcx,
    pcy,
    dx,
    dy,
    parent.depth === 0 ? NODE_W / 2 : parentWidth / 2,
  );
  const [x2, y2] = textAnchor(ccx, ccy, -dx, -dy, childWidth / 2);
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

/** 返回可直接内嵌的 SVG 字符串；输入为空时返回 null。 */
export function renderMindmapSvg(
  source: string,
  shape: MindNodeShape = 'rounded',
  selectedLine?: number,
  direction: MindDirection = 'right',
  interactive = false,
): string | null {
  const roots = parseOutline(source);
  if (!roots.length) return null;

  const ordered: MindNode[] = [];

  const both = direction === 'both' && roots.length === 1;
  if (both) {
    const root = roots[0];
    const rightKids = root.children.filter((_, index) => index % 2 === 0);
    const leftKids = root.children.filter((_, index) => index % 2 === 1);
    if (!rightKids.length || !leftKids.length) {
      return renderMindmapSvg(source, shape, selectedLine, 'right', interactive);
    }
    rightKids.forEach((child) => markSide(child, 1));
    leftKids.forEach((child) => markSide(child, -1));

    const hRight = rightKids.reduce((sum, child) => sum + nodeHeight(child), 0);
    const hLeft = leftKids.reduce((sum, child) => sum + nodeHeight(child), 0);
    const rootY = PAD + Math.max(hRight, hLeft) / 2;
    root.y = rootY;
    let cursor = rootY - hRight / 2;
    for (const child of rightKids) {
      assignY(child, cursor);
      cursor += nodeHeight(child);
    }
    cursor = rootY - hLeft / 2;
    for (const child of leftKids) {
      assignY(child, cursor);
      cursor += nodeHeight(child);
    }

    collectNodes(root, ordered);
    let leftDepth = 0;
    let rightDepth = 0;
    for (const node of ordered) {
      if (node.side > 0) rightDepth = Math.max(rightDepth, node.depth);
      else leftDepth = Math.max(leftDepth, node.depth);
    }
    const rootX = PAD + leftDepth * COL_GAP;
    root.x = rootX;
    for (const node of ordered) {
      if (node === root) continue;
      node.x = node.side > 0 ? rootX + node.depth * COL_GAP : rootX - node.depth * COL_GAP;
    }
  } else {
    const spec = (DIRECTION_SPECS as Record<string, (typeof DIRECTION_SPECS)['right']>)[direction]
      ?? DIRECTION_SPECS.right;
    const side: 1 | -1 = spec.cos < 0 ? -1 : 1;
    let cursor = PAD;
    for (const root of roots) {
      markSide(root, side);
      assignY(root, cursor, spec.rowGap);
      cursor += nodeHeight(root, spec.rowGap);
    }
    for (const root of roots) collectNodes(root, ordered);

    // 先在未旋转坐标系里排好（depth 沿主轴、兄弟节点沿副轴），再按方向旋转。
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    for (const node of ordered) {
      const depthPos = node.depth * spec.depthStep;
      const siblingPos = node.y;
      if (direction === 'left') {
        // 纯左向只镜像横轴，保持分支从上到下的顺序。
        node.x = -depthPos;
        node.y = siblingPos;
      } else {
        node.x = depthPos * spec.cos - siblingPos * spec.sin;
        node.y = depthPos * spec.sin + siblingPos * spec.cos;
      }
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
    }
    for (const node of ordered) {
      node.x += PAD - minX;
      node.y += PAD - minY;
    }
  }

  let width = 0;
  let height = 0;
  for (const node of ordered) {
    width = Math.max(width, node.x + NODE_W);
    height = Math.max(height, node.y + NODE_H);
  }
  width += PAD + (interactive ? 24 : 0);
  height += PAD;

  const horizontal = direction === 'right' || direction === 'left' || direction === 'both';
  const labelWidths = new Map<MindNode, number>();
  for (const node of ordered) labelWidths.set(node, estimateWidth(fitLabel(node.text)));

  const edges: string[] = [];
  const boxes: string[] = [];
  for (const node of ordered) {
    for (const child of node.children) {
      const path = horizontal
        ? edgePath(node, child, labelWidths.get(node) ?? 0)
        : edgePathGeneric(
            node,
            child,
            labelWidths.get(node) ?? 0,
            labelWidths.get(child) ?? 0,
          );
      edges.push(
        `<path d="${path}" fill="none" stroke="${branchColor(child.branch)}" stroke-width="2" stroke-linecap="round" />`,
      );
    }
    const selected = selectedLine === node.line;
    const isRoot = node.depth === 0;
    const label = fitLabel(node.text);
    const rx = SHAPE_RADIUS[node.shape ?? shape];
    const addButton = (() => {
      if (!interactive) return '';
      const color = branchColor(node.branch);
      const labelWidth = estimateWidth(label);
      let cx: number;
      if (!horizontal) {
        cx = node.x + NODE_W / 2 + labelWidth / 2 + 14;
      } else if (isRoot) {
        cx = node.side > 0 ? node.x + NODE_W + 14 : node.x - 14;
      } else if (node.side > 0) {
        cx = node.x + 10 + labelWidth + 14;
      } else {
        cx = node.x + NODE_W - 10 - labelWidth - 14;
      }
      const cy = node.y + NODE_H / 2;
      return (
        `<g class="mind-add" data-action="add-child" data-line="${node.line}" transform="translate(${cx} ${cy})" role="button" tabindex="0" aria-label="添加子节点">` +
        `<circle r="8" fill="var(--surface)" stroke="${color}" stroke-width="1.5" />` +
        `<path d="M -3.5 0 H 3.5 M 0 -3.5 V 3.5" stroke="${color}" stroke-width="1.5" stroke-linecap="round" />` +
        '</g>'
      );
    })();
    // 语雀风格：中心主题是浅灰圆角框，其余节点只显示文字，颜色交给连线。
    const rect = isRoot
      ? `<rect x="${node.x}" y="${node.y}" width="${NODE_W}" height="${NODE_H}" rx="${rx}" fill="${selected ? 'var(--accent-soft)' : 'var(--hover)'}" stroke="${selected ? 'var(--accent)' : 'var(--subtle)'}" stroke-width="${selected ? 2 : 1}" />`
      : `<rect x="${node.x}" y="${node.y}" width="${NODE_W}" height="${NODE_H}" rx="${rx}" fill="${selected ? 'var(--accent-soft)' : 'transparent'}" stroke="none" />`;
    const textX =
      isRoot || !horizontal
        ? node.x + NODE_W / 2
        : node.side > 0
          ? node.x + 10
          : node.x + NODE_W - 10;
    const anchor = isRoot || !horizontal ? 'middle' : node.side > 0 ? 'start' : 'end';
    // 横向布局像语雀一样把文字放在连线之上；纵向/斜向保持文字居中。
    const textY = node.y + NODE_H / 2 - (horizontal && !isRoot ? 8 : 0);
    boxes.push(
      `<g class="mind-node${isRoot ? ' mind-root' : ''}${selected ? ' on' : ''}" data-node="${node.line}" role="button" tabindex="0">${rect}` +
        `<text x="${textX}" y="${textY}" text-anchor="${anchor}" dominant-baseline="central" font-size="${NODE_FONT}" font-family="var(--font)" font-weight="${isRoot ? 600 : 400}" fill="var(--ink-1)">${escapeXml(label)}</text>` +
        `${addButton}</g>`,
    );
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="思维导图">` +
    edges.join('') +
    boxes.join('') +
    '</svg>'
  );
}

/** 把大纲包成 ```mindmap 代码块，供编辑器插入；形状与方向写在围栏语言后。 */
export function mindmapBlock(
  outline: string,
  shape: MindNodeShape = 'rounded',
  direction: MindDirection = 'right',
) {
  const meta = ['mindmap'];
  if (shape !== 'rounded') meta.push(`shape=${shape}`);
  if (direction !== 'right') meta.push(`dir=${direction}`);
  return [`\`\`\`${meta.join(' ')}`, outline.trim(), '```'].join('\n');
}

/** 从围栏语言里解析导图形状。 */
export function mindmapShapeFromLanguage(language: string): MindNodeShape {
  const shape = language.match(/shape=(\w+)/)?.[1];
  return shape === 'rect' || shape === 'pill' ? shape : 'rounded';
}

/** 从围栏语言里解析思维导图布局方向。 */
export function mindmapDirectionFromLanguage(language: string): MindDirection {
  const dir = language.match(/dir=([\w-]+)/)?.[1];
  const allowed: MindDirection[] = [
    'left',
    'both',
    'up',
    'down',
    'right-up',
    'right-down',
    'left-up',
    'left-down',
  ];
  return allowed.includes(dir as MindDirection) ? (dir as MindDirection) : 'right';
}
