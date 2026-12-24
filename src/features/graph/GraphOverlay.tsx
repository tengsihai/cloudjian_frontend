import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Settings as SettingsGlyph, X } from 'lucide-react';
import { api } from '../../lib/api';
import { canNavigate } from '../../lib/events';
import { usePendingNoteDeleteIds } from '../../app/usePendingNoteDelete';
import type { FileItem, GraphNote } from '../../lib/types';
import {
  colorForNote,
  loadGraphSettings,
  localGraphNoteIds,
  matchesGraphQuery,
  noteEdges,
  resetGraphSettings,
  saveGraphSettings,
  type GraphEdge,
  type GraphSettings,
  type RenderGraphNode,
} from '../../lib/graph';
import {
  FORCE_LAYOUT_TICKS,
  stepForceLayout,
  type ForceLayoutLink,
} from '../../lib/graphLayout';
import { useI18n } from '../../app/useI18n';
import { errorText, useToast } from '../../app/ToastContext';
import { EmptyState } from '../../components/EmptyState';
import { GraphSettingsPanel } from './GraphSettingsPanel';
import { Button, IconButton, Tooltip } from '../../ui';

interface LayoutNode extends RenderGraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface ContextMenuState {
  x: number;
  y: number;
  node: RenderGraphNode;
}

/** 每帧最多用于布局计算的时间预算（毫秒），其余时间留给输入与绘制。 */
const LAYOUT_FRAME_BUDGET_MS = 8;

function GraphCanvas({
  nodes: sourceNodes,
  edges,
  settings,
  rootId,
  playKey,
  onOpenNode,
  onContextMenuNode,
}: {
  nodes: RenderGraphNode[];
  edges: GraphEdge[];
  settings: GraphSettings;
  rootId: string | null;
  playKey: number;
  onOpenNode: (node: RenderGraphNode) => void;
  onContextMenuNode: (node: RenderGraphNode | null, x: number, y: number) => void;
}) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<LayoutNode[]>([]);
  const viewRef = useRef({ scale: 1, x: 0, y: 0 });
  const drawRef = useRef<() => void>(() => {});
  const hoverIdRef = useRef<string | null>(null);
  const animRef = useRef({ progress: 1, raf: 0 });
  const fitRef = useRef({ structureKey: '', sizeKey: '' });
  const sourceNodesRef = useRef(sourceNodes);
  const edgesRef = useRef(edges);
  const onOpenNodeRef = useRef(onOpenNode);
  const onContextMenuRef = useRef(onContextMenuNode);
  const [size, setSize] = useState({ width: 0, height: 0 });
  /** 力导向模拟进度 0–1；完成或空闲时为 null。 */
  const [layoutProgress, setLayoutProgress] = useState<number | null>(null);

  sourceNodesRef.current = sourceNodes;
  edgesRef.current = edges;
  onOpenNodeRef.current = onOpenNode;
  onContextMenuRef.current = onContextMenuNode;

  const structureKey = useMemo(
    () =>
      `${sourceNodes
        .map((node) => node.id)
        .sort()
        .join('|')}#${edges.map((edge) => `${edge.kind}:${edge.source}>${edge.target}`).join('|')}`,
    [sourceNodes, edges],
  );

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const observer = new ResizeObserver(() => {
      setSize({ width: wrap.clientWidth, height: wrap.clientHeight });
    });
    observer.observe(wrap);
    setSize({ width: wrap.clientWidth, height: wrap.clientHeight });
    return () => observer.disconnect();
  }, []);

  // 布局：节点 / 边或力度设置变化时重新运行力导向模拟。
  // 大规模图用 Barnes-Hut 近似，并按帧预算分片推进，避免同步长任务冻结主线程。
  useEffect(() => {
    if (!size.width || !size.height) return undefined;
    const nodes: LayoutNode[] = sourceNodesRef.current.map((node, index, list) => {
      const count = Math.max(list.length, 1);
      const radius = Math.min(260, 90 + count * 4);
      const angle = (index / count) * Math.PI * 2;
      return {
        ...node,
        x: Math.cos(angle) * radius + (index % 3) * 8,
        y: Math.sin(angle) * radius + (index % 5) * 6,
        vx: 0,
        vy: 0,
      };
    });
    const indexById = new Map(nodes.map((node, index) => [node.id, index]));
    const links: ForceLayoutLink[] = [];
    for (const edge of edgesRef.current) {
      const source = indexById.get(edge.source);
      const target = indexById.get(edge.target);
      if (source === undefined || target === undefined) continue;
      links.push({ source, target });
    }

    const params = {
      repel: 1600 * (settings.repelForce / 100),
      attraction: 0.012 * (settings.linkForce / 100),
      center: 0.0015 * (settings.centerForce / 100),
      linkDistance: settings.linkDistance,
    };
    const sizeKey = `${size.width}x${size.height}`;
    let cancelled = false;
    let raf = 0;
    let remaining = FORCE_LAYOUT_TICKS;
    setLayoutProgress(0);

    const finish = () => {
      if (cancelled) return;
      setLayoutProgress(null);
      if (!nodes.length) {
        nodesRef.current = [];
      } else {
        nodesRef.current = nodes;
        const minX = Math.min(...nodes.map((node) => node.x));
        const maxX = Math.max(...nodes.map((node) => node.x));
        const minY = Math.min(...nodes.map((node) => node.y));
        const maxY = Math.max(...nodes.map((node) => node.y));
        const width = Math.max(size.width - 80, 120);
        const height = Math.max(size.height - 80, 120);
        const scale = Math.min(
          width / Math.max(maxX - minX, 1),
          height / Math.max(maxY - minY, 1),
          1.4,
        );
        if (fitRef.current.structureKey !== structureKey || fitRef.current.sizeKey !== sizeKey) {
          viewRef.current = {
            scale,
            x: size.width / 2 - ((minX + maxX) / 2) * scale,
            y: size.height / 2 - ((minY + maxY) / 2) * scale,
          };
        }
      }

      if (fitRef.current.structureKey !== structureKey) {
        if (animRef.current.raf) cancelAnimationFrame(animRef.current.raf);
        animRef.current = { progress: 1, raf: 0 };
        hoverIdRef.current = null;
      }
      fitRef.current = { ...fitRef.current, structureKey, sizeKey };

      // 首次挂载 / 布局完成后立即重绘（drawRef 在当前提交后更新）。
      window.requestAnimationFrame(() => drawRef.current());
    };

    const runChunk = () => {
      if (cancelled) return;
      const start = performance.now();
      // 至少推进 1 tick，超出帧预算后把剩余 tick 让给下一帧。
      do {
        stepForceLayout(nodes, links, params, 1);
        remaining -= 1;
      } while (remaining > 0 && performance.now() - start < LAYOUT_FRAME_BUDGET_MS);
      if (remaining > 0) {
        setLayoutProgress(1 - remaining / FORCE_LAYOUT_TICKS);
        raf = window.requestAnimationFrame(runChunk);
      } else {
        finish();
      }
    };

    runChunk();
    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      setLayoutProgress(null);
    };
  }, [
    structureKey,
    size.width,
    size.height,
    settings.centerForce,
    settings.repelForce,
    settings.linkForce,
    settings.linkDistance,
  ]);

  // 绘制：合并最新节点元数据（颜色 / 标题 / 度数）并更新画布。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width || !size.height) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;

    const sourceById = new Map(sourceNodes.map((node) => [node.id, node]));
    for (const node of nodesRef.current) {
      const source = sourceById.get(node.id);
      if (source) Object.assign(node, source);
    }

    const styles = getComputedStyle(document.documentElement);
    const accent = styles.getPropertyValue('--accent').trim() || '#0a84ff';
    const tagColor = styles.getPropertyValue('--success').trim() || '#34c759';
    const attachmentColor = styles.getPropertyValue('--warning').trim() || '#ff9f0a';
    const label = styles.getPropertyValue('--label').trim() || '#111';
    const subtle = styles.getPropertyValue('--separator').trim() || 'rgba(0,0,0,.15)';
    const byId = new Map(nodesRef.current.map((node) => [node.id, node]));

    function animationCutoff(): number | null {
      const progress = animRef.current.progress;
      if (progress >= 1) return null;
      const values = nodesRef.current.map((node) => node.created_at || 0);
      if (!values.length) return null;
      const min = Math.min(...values);
      const max = Math.max(...values);
      if (max <= min) return max;
      return min + (max - min) * progress;
    }

    function nodeRadius(node: RenderGraphNode, scale: number) {
      const base = (3.5 + Math.sqrt(Math.max(node.degree, 0)) * 2.4) * (settings.nodeSize / 100);
      return Math.max(2, base / Math.sqrt(scale));
    }

    function draw() {
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.clearRect(0, 0, size.width, size.height);
      const nodes = nodesRef.current;
      if (!nodes.length) return;
      const cutoff = animationCutoff();
      const visibleIds = new Set<string>();
      for (const node of nodes) {
        if (cutoff === null || (node.created_at || 0) <= cutoff) visibleIds.add(node.id);
      }
      const view = viewRef.current;
      const hoverId = hoverIdRef.current;
      const highlighted = new Set<string>();
      if (hoverId) {
        highlighted.add(hoverId);
        for (const edge of edges) {
          if (edge.source === hoverId) highlighted.add(edge.target);
          if (edge.target === hoverId) highlighted.add(edge.source);
        }
      }

      ctx!.save();
      ctx!.translate(view.x, view.y);
      ctx!.scale(view.scale, view.scale);

      const baseLineWidth = settings.linkThickness / 100 / view.scale;
      const arrowSize = 7 / view.scale;
      for (const edge of edges) {
        if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target)) continue;
        const a = byId.get(edge.source);
        const b = byId.get(edge.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(Math.hypot(dx, dy), 0.01);
        const ux = dx / dist;
        const uy = dy / dist;
        const ra = nodeRadius(a, view.scale);
        const rb = nodeRadius(b, view.scale);
        const isHighlight = hoverId ? edge.source === hoverId || edge.target === hoverId : false;
        const dim = hoverId ? !isHighlight : false;
        const endRadius = rb + (settings.arrows ? arrowSize : 0);
        const startX = a.x + ux * ra;
        const startY = a.y + uy * ra;
        const endX = b.x - ux * endRadius;
        const endY = b.y - uy * endRadius;

        ctx!.globalAlpha = dim ? 0.16 : 1;
        ctx!.strokeStyle = isHighlight ? accent : subtle;
        ctx!.lineWidth = baseLineWidth * (isHighlight ? 1.8 : 1);
        ctx!.beginPath();
        ctx!.moveTo(startX, startY);
        ctx!.lineTo(endX, endY);
        ctx!.stroke();

        if (settings.arrows) {
          const tipX = b.x - ux * rb;
          const tipY = b.y - uy * rb;
          const bx = tipX - ux * arrowSize;
          const by = tipY - uy * arrowSize;
          const px = -uy * arrowSize * 0.48;
          const py = ux * arrowSize * 0.48;
          ctx!.fillStyle = isHighlight ? accent : subtle;
          ctx!.beginPath();
          ctx!.moveTo(tipX, tipY);
          ctx!.lineTo(bx + px, by + py);
          ctx!.lineTo(bx - px, by - py);
          ctx!.closePath();
          ctx!.fill();
        }
      }

      ctx!.textBaseline = 'middle';
      ctx!.font = `${11 / view.scale}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
      for (const node of nodes) {
        if (!visibleIds.has(node.id)) continue;
        const dim = hoverId ? !highlighted.has(node.id) : false;
        ctx!.globalAlpha = dim ? 0.2 : 1;
        const r = nodeRadius(node, view.scale);
        const fill =
          node.kind === 'tag'
            ? tagColor
            : node.kind === 'attachment'
              ? attachmentColor
              : node.color || accent;
        ctx!.beginPath();
        ctx!.fillStyle = fill;
        ctx!.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx!.fill();
        if (rootId === node.id) {
          ctx!.beginPath();
          ctx!.strokeStyle = accent;
          ctx!.lineWidth = 2 / view.scale;
          ctx!.arc(node.x, node.y, r + 3 / view.scale, 0, Math.PI * 2);
          ctx!.stroke();
        }
        ctx!.globalAlpha = (dim ? 0.25 : 1) * (settings.textOpacity / 100);
        if (settings.textOpacity > 0) {
          ctx!.fillStyle = label;
          const text = node.label.length > 28 ? `${node.label.slice(0, 27)}…` : node.label;
          ctx!.fillText(text, node.x + r + 5 / view.scale, node.y);
        }
      }
      ctx!.globalAlpha = 1;
      ctx!.restore();
    }

    drawRef.current = draw;
    draw();
    return undefined;
  }, [sourceNodes, edges, settings, rootId, size.width, size.height]);

  // 生长动画：按创建时间依次显示节点。
  useEffect(() => {
    if (!playKey) return undefined;
    const nodes = nodesRef.current;
    if (!nodes.length) return undefined;
    const values = nodes.map((node) => node.created_at || 0);
    if (Math.max(...values) <= Math.min(...values)) {
      animRef.current.progress = 1;
      drawRef.current();
      return undefined;
    }
    if (animRef.current.raf) cancelAnimationFrame(animRef.current.raf);
    animRef.current.progress = 0;
    const start = performance.now();
    const duration = 2400;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      animRef.current.progress = progress;
      drawRef.current();
      if (progress < 1) {
        animRef.current.raf = requestAnimationFrame(step);
      } else {
        animRef.current.raf = 0;
        animRef.current.progress = 1;
        drawRef.current();
      }
    };
    animRef.current.raf = requestAnimationFrame(step);
    return () => {
      if (animRef.current.raf) {
        cancelAnimationFrame(animRef.current.raf);
        animRef.current.raf = 0;
      }
    };
  }, [playKey]);

  // 交互：悬停高亮、点击打开、右键菜单、滚轮与键盘缩放 / 平移。
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    function toWorld(clientX: number, clientY: number) {
      const rect = canvas!.getBoundingClientRect();
      const view = viewRef.current;
      return {
        x: (clientX - rect.left - view.x) / view.scale,
        y: (clientY - rect.top - view.y) / view.scale,
      };
    }

    function findNode(clientX: number, clientY: number): LayoutNode | null {
      const point = toWorld(clientX, clientY);
      const view = viewRef.current;
      const progress = animRef.current.progress;
      const values = nodesRef.current.map((node) => node.created_at || 0);
      let cutoff: number | null = null;
      if (progress < 1 && values.length) {
        const min = Math.min(...values);
        const max = Math.max(...values);
        cutoff = max <= min ? max : min + (max - min) * progress;
      }
      let best: LayoutNode | null = null;
      let bestDistance = Infinity;
      for (const node of nodesRef.current) {
        if (cutoff !== null && (node.created_at || 0) > cutoff) continue;
        const r = Math.max(
          8 / view.scale,
          ((3.5 + Math.sqrt(Math.max(node.degree, 0)) * 2.4) * (settings.nodeSize / 100)) /
            Math.sqrt(view.scale),
        );
        const distance = Math.hypot(node.x - point.x, node.y - point.y);
        if (distance <= r * 1.4 && distance < bestDistance) {
          best = node;
          bestDistance = distance;
        }
      }
      return best;
    }

    function updateHover(clientX: number, clientY: number, dragging: boolean) {
      const hit = dragging ? null : findNode(clientX, clientY);
      const nextId = hit?.id ?? null;
      canvas!.style.cursor = dragging ? 'grabbing' : hit && hit.kind !== 'tag' ? 'pointer' : 'grab';
      if (hoverIdRef.current !== nextId) {
        hoverIdRef.current = nextId;
        drawRef.current();
      }
    }

    let dragging = false;
    let moved = false;
    let last = { x: 0, y: 0 };

    function onPointerDown(event: PointerEvent) {
      if (event.button !== 0) return;
      canvas!.focus();
      dragging = true;
      moved = false;
      last = { x: event.clientX, y: event.clientY };
      canvas!.setPointerCapture(event.pointerId);
      canvas!.style.cursor = 'grabbing';
      if (hoverIdRef.current !== null) {
        hoverIdRef.current = null;
        drawRef.current();
      }
      onContextMenuRef.current(null, event.clientX, event.clientY);
    }

    function onPointerMove(event: PointerEvent) {
      if (dragging) {
        const dx = event.clientX - last.x;
        const dy = event.clientY - last.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        viewRef.current.x += dx;
        viewRef.current.y += dy;
        last = { x: event.clientX, y: event.clientY };
        drawRef.current();
        return;
      }
      updateHover(event.clientX, event.clientY, false);
    }

    function onPointerUp(event: PointerEvent) {
      if (!dragging) return;
      dragging = false;
      try {
        canvas!.releasePointerCapture(event.pointerId);
      } catch {
        // 指针可能已释放
      }
      if (moved) {
        updateHover(event.clientX, event.clientY, false);
        return;
      }
      const hit = findNode(event.clientX, event.clientY);
      canvas!.style.cursor = hit && hit.kind !== 'tag' ? 'pointer' : 'grab';
      if (hit && hit.kind !== 'tag') onOpenNodeRef.current(hit);
    }

    function onPointerLeave() {
      if (dragging) return;
      if (hoverIdRef.current !== null) {
        hoverIdRef.current = null;
        drawRef.current();
      }
    }

    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const rect = canvas!.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const view = viewRef.current;
      const prev = view.scale;
      const scale = Math.min(5, Math.max(0.15, prev * (event.deltaY < 0 ? 1.12 : 0.89)));
      view.x = px - ((px - view.x) / prev) * scale;
      view.y = py - ((py - view.y) / prev) * scale;
      view.scale = scale;
      drawRef.current();
    }

    function onContextMenu(event: MouseEvent) {
      event.preventDefault();
      const hit = findNode(event.clientX, event.clientY);
      if (hit && hit.kind !== 'tag') {
        onContextMenuRef.current(hit, event.clientX, event.clientY);
      } else {
        onContextMenuRef.current(null, event.clientX, event.clientY);
      }
    }

    function zoomAtCenter(factor: number) {
      const view = viewRef.current;
      const cx = canvas!.clientWidth / 2;
      const cy = canvas!.clientHeight / 2;
      const prev = view.scale;
      const scale = Math.min(5, Math.max(0.15, prev * factor));
      view.x = cx - ((cx - view.x) / prev) * scale;
      view.y = cy - ((cy - view.y) / prev) * scale;
      view.scale = scale;
    }

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const view = viewRef.current;
      const step = event.shiftKey ? 90 : 30;
      let changed = false;
      switch (event.key) {
        case '+':
        case '=':
          zoomAtCenter(1.15);
          changed = true;
          break;
        case '-':
        case '_':
          zoomAtCenter(0.87);
          changed = true;
          break;
        case 'ArrowLeft':
          view.x += step;
          changed = true;
          break;
        case 'ArrowRight':
          view.x -= step;
          changed = true;
          break;
        case 'ArrowUp':
          view.y += step;
          changed = true;
          break;
        case 'ArrowDown':
          view.y -= step;
          changed = true;
          break;
        default:
          break;
      }
      if (changed) {
        event.preventDefault();
        drawRef.current();
      }
    }

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    canvas.style.cursor = 'grab';
    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [settings.nodeSize]);

  const layoutPercent = layoutProgress === null ? 0 : Math.round(layoutProgress * 100);
  const layoutLabel = t('正在布局… {percent}%', { percent: layoutPercent });

  return (
    <div className="graph-canvas-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="graph-canvas" tabIndex={0} aria-label={t('双链图谱')} />
      {layoutProgress !== null && (
        <div
          className="graph-layout-progress"
          role="progressbar"
          aria-label={layoutLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={layoutPercent}
        >
          {layoutLabel}
        </div>
      )}
    </div>
  );
}

export type GraphMode = 'local' | 'notebook';

/** 笔记内的双链图谱悬浮面板：只展示当前笔记所在笔记本，可在局部图谱与本笔记本图谱间切换。 */
export function GraphOverlay({
  noteId,
  categoryPath,
  initialMode = 'local',
  onClose,
}: {
  noteId: string;
  categoryPath: string;
  initialMode?: GraphMode;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const navigate = useNavigate();
  const pendingDeleteIds = usePendingNoteDeleteIds();
  const [mode, setMode] = useState<GraphMode>(initialMode);
  const [localRootId, setLocalRootId] = useState(noteId);
  const [settings, setSettings] = useState<GraphSettings>(() => loadGraphSettings());
  const [searchFilter, setSearchFilter] = useState(settings.search);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [playKey, setPlayKey] = useState(0);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    saveGraphSettings(settings);
  }, [settings]);

  // 逐键过滤会触发整张图谱重新布局，输入停顿后再应用搜索词。
  useEffect(() => {
    if (!settings.search.trim()) {
      setSearchFilter('');
      return undefined;
    }
    const id = window.setTimeout(() => setSearchFilter(settings.search), 150);
    return () => window.clearTimeout(id);
  }, [settings.search]);

  useEffect(() => {
    if (!contextMenu) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('.graph-context-menu')) return;
      setContextMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContextMenu(null);
    };
    const close = () => setContextMenu(null);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !contextMenu) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contextMenu, onClose]);

  const graphQuery = useQuery({
    queryKey: ['graph'],
    queryFn: ({ signal }) => api.getGraph({ signal }),
    staleTime: 30_000,
  });
  const notes = useMemo(
    () => (graphQuery.data?.notes ?? []).filter((note) => !pendingDeleteIds.has(note.note_id)),
    [graphQuery.data, pendingDeleteIds],
  );

  const filesQuery = useQuery({
    queryKey: ['files'],
    queryFn: ({ signal }) => api.listFiles({ signal }),
    enabled: settings.showAttachments,
    staleTime: 30_000,
  });
  const filesById = useMemo(
    () => new Map((filesQuery.data?.items ?? []).map((item: FileItem) => [item.file_id, item])),
    [filesQuery.data],
  );

  // 图谱严格限定在当前笔记所在笔记本：不提供跨笔记本的节点、边或选择器。
  const notebookNotes = useMemo(
    () => notes.filter((note) => (note.category_path ?? '') === categoryPath),
    [notes, categoryPath],
  );
  const activeRootId =
    mode === 'local'
      ? notebookNotes.some((note) => note.note_id === localRootId)
        ? localRootId
        : noteId
      : null;
  const rootNote = useMemo(
    () => (activeRootId ? notebookNotes.find((note) => note.note_id === activeRootId) : undefined),
    [notebookNotes, activeRootId],
  );

  const noteLinkEdges = useMemo(() => noteEdges(notebookNotes), [notebookNotes]);
  const neighborCount = useMemo(() => {
    const neighbors = new Map<string, Set<string>>();
    for (const edge of noteLinkEdges) {
      if (!neighbors.has(edge.source)) neighbors.set(edge.source, new Set());
      if (!neighbors.has(edge.target)) neighbors.set(edge.target, new Set());
      neighbors.get(edge.source)!.add(edge.target);
      neighbors.get(edge.target)!.add(edge.source);
    }
    return new Map([...neighbors].map(([id, set]) => [id, set.size]));
  }, [noteLinkEdges]);

  const visibleNotes = useMemo(() => {
    const localIds = activeRootId
      ? localGraphNoteIds(activeRootId, noteLinkEdges, settings.localDepth)
      : null;
    return notebookNotes.filter((note) => {
      if (localIds && !localIds.has(note.note_id)) return false;
      const isRoot = activeRootId === note.note_id;
      if (!settings.showOrphans && !isRoot && (neighborCount.get(note.note_id) ?? 0) === 0) {
        return false;
      }
      return matchesGraphQuery(note, searchFilter);
    });
  }, [
    notebookNotes,
    activeRootId,
    noteLinkEdges,
    settings.localDepth,
    settings.showOrphans,
    searchFilter,
    neighborCount,
  ]);

  const visibleIds = useMemo(() => new Set(visibleNotes.map((note) => note.note_id)), [visibleNotes]);
  const visibleLinkEdges = useMemo(
    () => noteLinkEdges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)),
    [noteLinkEdges, visibleIds],
  );

  const { nodes, edges } = useMemo(() => {
    const nextNodes: RenderGraphNode[] = [];
    const nextEdges: GraphEdge[] = [];
    const noteNodes = new Map<string, RenderGraphNode>();
    for (const note of visibleNotes) {
      const node: RenderGraphNode = {
        id: note.note_id,
        kind: 'note',
        label: note.title || t('无标题文档'),
        note,
        color: colorForNote(note, settings.colorGroups) ?? '',
        created_at: note.created_at ?? 0,
        degree: 0,
      };
      nextNodes.push(node);
      noteNodes.set(note.note_id, node);
    }
    for (const edge of visibleLinkEdges) {
      nextEdges.push(edge);
      const source = noteNodes.get(edge.source);
      const target = noteNodes.get(edge.target);
      if (source) source.degree += 1;
      if (target) target.degree += 1;
    }
    if (settings.showTags) {
      const tagNodes = new Map<string, { node: RenderGraphNode; notes: Set<string> }>();
      for (const note of visibleNotes) {
        for (const rawTag of note.tags ?? []) {
          const tag = rawTag.trim();
          if (!tag) continue;
          const key = tag.toLocaleLowerCase();
          let entry = tagNodes.get(key);
          if (!entry) {
            const node: RenderGraphNode = {
              id: `tag:${key}`,
              kind: 'tag',
              label: `#${tag}`,
              color: '',
              created_at: note.created_at ?? 0,
              degree: 0,
            };
            entry = { node, notes: new Set() };
            tagNodes.set(key, entry);
            nextNodes.push(node);
          } else {
            entry.node.created_at = Math.min(entry.node.created_at, note.created_at ?? 0);
          }
          if (entry.notes.has(note.note_id)) continue;
          entry.notes.add(note.note_id);
          nextEdges.push({ source: note.note_id, target: entry.node.id, kind: 'tag' });
          entry.node.degree += 1;
          const noteNode = noteNodes.get(note.note_id);
          if (noteNode) noteNode.degree += 1;
        }
      }
    }
    if (settings.showAttachments) {
      const fileNodes = new Map<string, RenderGraphNode>();
      for (const note of visibleNotes) {
        for (const fileId of note.files ?? []) {
          const item = filesById.get(fileId);
          if (!item) continue;
          let node = fileNodes.get(fileId);
          if (!node) {
            node = {
              id: `file:${fileId}`,
              kind: 'attachment',
              label: item.filename || t('附件'),
              fileId,
              color: '',
              created_at: item.created_at ?? 0,
              degree: 0,
            };
            fileNodes.set(fileId, node);
            nextNodes.push(node);
          }
          const edgeKey = `${note.note_id}>${node.id}`;
          if (nextEdges.some((edge) => edge.kind === 'attachment' && `${edge.source}>${edge.target}` === edgeKey)) {
            continue;
          }
          nextEdges.push({ source: note.note_id, target: node.id, kind: 'attachment' });
          node.degree += 1;
          const noteNode = noteNodes.get(note.note_id);
          if (noteNode) noteNode.degree += 1;
        }
      }
    }
    return { nodes: nextNodes, edges: nextEdges };
  }, [visibleNotes, visibleLinkEdges, settings.showTags, settings.showAttachments, settings.colorGroups, filesById, t]);

  const updateSettings = useCallback((patch: Partial<GraphSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(resetGraphSettings());
  }, []);

  const openNote = useCallback(
    (note: GraphNote) => {
      const switching = note.note_id !== noteId;
      if (switching && !canNavigate()) return;
      const dir = note.category_path ? `?dir=${encodeURIComponent(note.category_path)}` : '';
      if (!switching) {
        onClose();
        return;
      }
      onClose();
      navigate(`/notes/${note.note_id}${dir}`);
    },
    [navigate, noteId, onClose],
  );

  const openNode = useCallback(
    (node: RenderGraphNode) => {
      if (node.kind === 'note' && node.note) {
        openNote(node.note);
      } else if (node.kind === 'attachment' && node.fileId) {
        if (!canNavigate()) return;
        onClose();
        navigate(`/files/${encodeURIComponent(node.fileId)}`);
      }
    },
    [navigate, onClose, openNote],
  );

  const openLocalGraph = useCallback((note: GraphNote) => {
    setContextMenu(null);
    setLocalRootId(note.note_id);
    setMode('local');
  }, []);

  const copyWikiLink = useCallback(
    async (note: GraphNote) => {
      try {
        await navigator.clipboard.writeText(`[[${note.title || t('无标题文档')}]]`);
        toast(t('已复制双链'));
      } catch (err) {
        toast(t('复制失败：{msg}', { msg: errorText(err) }), 'error');
      }
    },
    [t, toast],
  );

  const handleContextMenuNode = useCallback((node: RenderGraphNode | null, x: number, y: number) => {
    if (!node) {
      setContextMenu(null);
      return;
    }
    setContextMenu({ x, y, node });
  }, []);

  const noteCount = visibleNotes.length;
  const linkCount = visibleLinkEdges.length;
  const menuLeft = contextMenu ? Math.max(8, Math.min(contextMenu.x, window.innerWidth - 190)) : 0;
  const menuTop = contextMenu ? Math.max(8, Math.min(contextMenu.y, window.innerHeight - 150)) : 0;

  return (
    <div
      className="graph-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="graph-panel" role="dialog" aria-modal="true" aria-label={t('双链图谱')}>
        <div className="graph-head">
          <div>
            <h1>{t('双链图谱')}</h1>
            <p className="caption">
              {mode === 'local' && rootNote && (
                <>
                  {rootNote.title || t('无标题文档')}
                  {' · '}
                  {t('深度')} {settings.localDepth}
                  {' · '}
                </>
              )}
              {mode === 'notebook' && (
                <>
                  {categoryPath || t('未分类')}
                  {' · '}
                </>
              )}
              {t('{notes} 篇笔记 · {links} 条双链', { notes: noteCount, links: linkCount })}
            </p>
          </div>
          <div className="graph-head-actions">
            <div className="graph-mode-switch" role="tablist" aria-label={t('图谱范围')}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'local'}
                className={mode === 'local' ? 'on' : ''}
                onClick={() => setMode('local')}
              >
                {t('局部图谱')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'notebook'}
                className={mode === 'notebook' ? 'on' : ''}
                onClick={() => setMode('notebook')}
              >
                {t('本笔记本图谱')}
              </button>
            </div>
            <Tooltip title={t('图谱设置')} side="bottom">
              <IconButton label={t('图谱设置')} onClick={() => setSettingsOpen((open) => !open)}>
                <SettingsGlyph size={15} />
              </IconButton>
            </Tooltip>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void graphQuery.refetch()}
              disabled={graphQuery.isFetching}
            >
              <RefreshCw size={14} /> {t('刷新')}
            </Button>
            <Tooltip title={t('关闭')} side="bottom">
              <IconButton label={t('关闭')} onClick={onClose}>
                <X size={16} />
              </IconButton>
            </Tooltip>
          </div>
        </div>

        <GraphSettingsPanel
          open={settingsOpen}
          settings={settings}
          localMode={mode === 'local'}
          onChange={updateSettings}
          onReset={resetSettings}
          onPlayAnimation={() => setPlayKey((key) => key + 1)}
          onClose={() => setSettingsOpen(false)}
        />

        {graphQuery.isLoading ? (
          <div className="graph-empty">
            <p className="caption">{t('加载中…')}</p>
          </div>
        ) : graphQuery.isError && !graphQuery.data ? (
          <div className="graph-empty">
            <EmptyState
              title={t('加载失败')}
              hint={errorText(graphQuery.error)}
              action={
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={graphQuery.isFetching}
                  onClick={() => void graphQuery.refetch()}
                >
                  {t('重试')}
                </Button>
              }
            />
          </div>
        ) : notebookNotes.length === 0 ? (
          <div className="graph-empty">
            <EmptyState title={t('还没有笔记')} hint={t('在当前笔记本内用 [[标题]] 建立双链。')} />
          </div>
        ) : nodes.length === 0 ? (
          <div className="graph-empty">
            <EmptyState title={t('没有匹配的笔记')} hint={t('调整筛选条件或搜索词。')} />
          </div>
        ) : (
          <GraphCanvas
            nodes={nodes}
            edges={edges}
            settings={settings}
            rootId={activeRootId}
            playKey={playKey}
            onOpenNode={openNode}
            onContextMenuNode={handleContextMenuNode}
          />
        )}

        {contextMenu && (
          <div
            className="graph-context-menu"
            style={{ left: menuLeft, top: menuTop }}
            role="menu"
            onContextMenu={(event) => event.preventDefault()}
          >
            {contextMenu.node.kind === 'note' && contextMenu.node.note ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const note = contextMenu.node.note!;
                    setContextMenu(null);
                    openNote(note);
                  }}
                >
                  {t('打开笔记')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const note = contextMenu.node.note!;
                    setContextMenu(null);
                    openLocalGraph(note);
                  }}
                >
                  {t('查看局部图谱')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const note = contextMenu.node.note!;
                    setContextMenu(null);
                    void copyWikiLink(note);
                  }}
                >
                  {t('复制双链')}
                </button>
              </>
            ) : contextMenu.node.kind === 'attachment' && contextMenu.node.fileId ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (!canNavigate()) return;
                  const fileId = contextMenu.node.fileId!;
                  setContextMenu(null);
                  onClose();
                  navigate(`/files/${encodeURIComponent(fileId)}`);
                }}
              >
                {t('打开附件')}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
