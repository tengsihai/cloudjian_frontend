import { describe, expect, it } from 'vitest';
import {
  DIRECT_REPULSION_LIMIT,
  FORCE_LAYOUT_TICKS,
  applyBarnesHutRepulsion,
  applyDirectRepulsion,
  stepForceLayout,
  type ForceLayoutNode,
} from '../graphLayout';

function makeNodes(count: number, seed = 1): ForceLayoutNode[] {
  let state = seed >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return Array.from({ length: count }, () => ({
    x: (rand() - 0.5) * 1000,
    y: (rand() - 0.5) * 1000,
    vx: 0,
    vy: 0,
  }));
}

describe('graphLayout', () => {
  it('Barnes-Hut 近似与精确斥力在小角度下接近', () => {
    const exact = makeNodes(120, 7);
    const approx = exact.map((node) => ({ ...node }));
    applyDirectRepulsion(exact, 1600);
    applyBarnesHutRepulsion(approx, 1600, 0.4);
    let maxDiff = 0;
    let maxMag = 0;
    for (let i = 0; i < exact.length; i += 1) {
      maxDiff = Math.max(
        maxDiff,
        Math.hypot(exact[i].vx - approx[i].vx, exact[i].vy - approx[i].vy),
      );
      maxMag = Math.max(maxMag, Math.hypot(exact[i].vx, exact[i].vy));
    }
    expect(maxDiff / maxMag).toBeLessThan(0.05);
  });

  it('重合点不会导致无限细分或非有限值', () => {
    const nodes = Array.from({ length: 20 }, () => ({ x: 5, y: -3, vx: 0, vy: 0 }));
    applyBarnesHutRepulsion(nodes, 1600);
    for (const node of nodes) {
      expect(Number.isFinite(node.vx)).toBe(true);
      expect(Number.isFinite(node.vy)).toBe(true);
    }
  });

  it('stepForceLayout 超过阈值时使用近似并推进到稳定有限坐标', () => {
    const count = DIRECT_REPULSION_LIMIT + 240;
    const nodes = makeNodes(count, 11);
    const links = Array.from({ length: count }, (_, i) => ({
      source: i,
      target: (i + 1) % count,
    }));
    stepForceLayout(
      nodes,
      links,
      { repel: 1600, attraction: 0.012, center: 0.0015, linkDistance: 110 },
      FORCE_LAYOUT_TICKS,
    );
    for (const node of nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });
});
