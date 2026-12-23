export interface ForceLayoutNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface ForceLayoutLink {
  source: number;
  target: number;
}

export interface ForceLayoutParams {
  repel: number;
  attraction: number;
  center: number;
  linkDistance: number;
}

export const FORCE_LAYOUT_TICKS = 260;

/** 小规模图用精确 O(n²) 斥力；超过该阈值改用 Barnes-Hut 近似，避免主线程长时间占用。 */
export const DIRECT_REPULSION_LIMIT = 160;
const BARNES_HUT_THETA = 0.8;
const MIN_DIST2 = 40;
const LEAF_BUCKET = 4;
const MAX_QUAD_DEPTH = 24;
const MIN_CELL_HALF = 1e-4;

interface QuadCell {
  cx: number;
  cy: number;
  half: number;
  mass: number;
  comX: number;
  comY: number;
  children: QuadCell[] | null;
  points: number[];
}

function createCell(cx: number, cy: number, half: number): QuadCell {
  return { cx, cy, half, mass: 0, comX: cx, comY: cy, children: null, points: [] };
}

function quadrantIndex(cell: QuadCell, x: number, y: number): number {
  return (x >= cell.cx ? 1 : 0) + (y >= cell.cy ? 2 : 0);
}

function insertPoint(
  cell: QuadCell,
  index: number,
  xs: Float64Array,
  ys: Float64Array,
  depth: number,
): void {
  if (cell.children === null) {
    cell.points.push(index);
    if (
      cell.points.length > LEAF_BUCKET &&
      depth < MAX_QUAD_DEPTH &&
      cell.half > MIN_CELL_HALF
    ) {
      subdivideCell(cell, xs, ys, depth);
    }
    return;
  }
  const child = cell.children[quadrantIndex(cell, xs[index], ys[index])];
  insertPoint(child, index, xs, ys, depth + 1);
}

function subdivideCell(
  cell: QuadCell,
  xs: Float64Array,
  ys: Float64Array,
  depth: number,
): void {
  const half = cell.half / 2;
  cell.children = [
    createCell(cell.cx - half, cell.cy - half, half),
    createCell(cell.cx + half, cell.cy - half, half),
    createCell(cell.cx - half, cell.cy + half, half),
    createCell(cell.cx + half, cell.cy + half, half),
  ];
  const points = cell.points;
  cell.points = [];
  for (const index of points) {
    const child = cell.children[quadrantIndex(cell, xs[index], ys[index])];
    insertPoint(child, index, xs, ys, depth + 1);
  }
}

function aggregateCell(cell: QuadCell, xs: Float64Array, ys: Float64Array): void {
  if (cell.children) {
    let mass = 0;
    let sumX = 0;
    let sumY = 0;
    for (const child of cell.children) {
      aggregateCell(child, xs, ys);
      if (child.mass > 0) {
        mass += child.mass;
        sumX += child.comX * child.mass;
        sumY += child.comY * child.mass;
      }
    }
    cell.mass = mass;
    if (mass > 0) {
      cell.comX = sumX / mass;
      cell.comY = sumY / mass;
    }
    return;
  }
  if (!cell.points.length) {
    cell.mass = 0;
    return;
  }
  let sumX = 0;
  let sumY = 0;
  for (const index of cell.points) {
    sumX += xs[index];
    sumY += ys[index];
  }
  cell.mass = cell.points.length;
  cell.comX = sumX / cell.mass;
  cell.comY = sumY / cell.mass;
}

function accumulateForce(
  cell: QuadCell,
  index: number,
  xi: number,
  yi: number,
  repel: number,
  theta2: number,
  out: { fx: number; fy: number },
  xs: Float64Array,
  ys: Float64Array,
): void {
  if (cell.mass === 0) return;
  if (cell.children === null) {
    for (const other of cell.points) {
      if (other === index) continue;
      const dx = xi - xs[other];
      const dy = yi - ys[other];
      const dist2 = Math.max(dx * dx + dy * dy, MIN_DIST2);
      const dist = Math.sqrt(dist2);
      const force = repel / dist2;
      out.fx += (dx / dist) * force;
      out.fy += (dy / dist) * force;
    }
    return;
  }
  const contains =
    Math.abs(xi - cell.cx) <= cell.half && Math.abs(yi - cell.cy) <= cell.half;
  const dx = xi - cell.comX;
  const dy = yi - cell.comY;
  const dist2 = dx * dx + dy * dy;
  const size = cell.half * 2;
  // 包含自身的单元必须继续下探，避免把自身质量计入近似斥力。
  if (!contains && size * size < theta2 * dist2) {
    const soft = Math.max(dist2, MIN_DIST2);
    const dist = Math.sqrt(soft);
    const force = (repel * cell.mass) / soft;
    out.fx += (dx / dist) * force;
    out.fy += (dy / dist) * force;
    return;
  }
  for (const child of cell.children) {
    accumulateForce(child, index, xi, yi, repel, theta2, out, xs, ys);
  }
}

/** 精确成对斥力：O(n²)，用于小规模图。 */
export function applyDirectRepulsion(nodes: ForceLayoutNode[], repel: number): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist2 = Math.max(dx * dx + dy * dy, MIN_DIST2);
      const dist = Math.sqrt(dist2);
      const force = repel / dist2;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx -= fx;
      a.vy -= fy;
      b.vx += fx;
      b.vy += fy;
    }
  }
}

/** Barnes-Hut 四叉树近似斥力：O(n log n)，用于大规模图。 */
export function applyBarnesHutRepulsion(
  nodes: ForceLayoutNode[],
  repel: number,
  theta = BARNES_HUT_THETA,
): void {
  const count = nodes.length;
  if (count < 2) return;
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const { x, y } = nodes[i];
    xs[i] = x;
    ys[i] = y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const root = createCell(
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    Math.max(maxX - minX, maxY - minY, 1) / 2 + 1,
  );
  for (let i = 0; i < count; i += 1) insertPoint(root, i, xs, ys, 0);
  aggregateCell(root, xs, ys);

  const theta2 = theta * theta;
  const out = { fx: 0, fy: 0 };
  for (let i = 0; i < count; i += 1) {
    out.fx = 0;
    out.fy = 0;
    accumulateForce(root, i, xs[i], ys[i], repel, theta2, out, xs, ys);
    nodes[i].vx += out.fx;
    nodes[i].vy += out.fy;
  }
}

/** 推进力导向模拟若干 tick（斥力 + 弹簧引力 + 向心 + 阻尼）。 */
export function stepForceLayout(
  nodes: ForceLayoutNode[],
  links: ForceLayoutLink[],
  params: ForceLayoutParams,
  ticks = 1,
): void {
  const { repel, attraction, center, linkDistance } = params;
  const useApproximation = nodes.length > DIRECT_REPULSION_LIMIT;
  for (let tick = 0; tick < ticks; tick += 1) {
    if (useApproximation) {
      applyBarnesHutRepulsion(nodes, repel);
    } else {
      applyDirectRepulsion(nodes, repel);
    }
    if (attraction > 0) {
      for (const link of links) {
        const a = nodes[link.source];
        const b = nodes[link.target];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(Math.hypot(dx, dy), 1);
        const force = (dist - linkDistance) * attraction;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }
    for (const node of nodes) {
      node.vx -= node.x * center;
      node.vy -= node.y * center;
      node.vx *= 0.82;
      node.vy *= 0.82;
      node.x += node.vx;
      node.y += node.vy;
    }
  }
}
