import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import type { GraphNote } from '../lib/types';
import { resolveWikiLink } from '../lib/wikiLinks';
import { useI18n } from '../app/useI18n';
import { EmptyState } from '../components/EmptyState';
import { Button } from '../ui';

interface LayoutNode extends GraphNote {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface LayoutEdge {
  source: string;
  target: string;
}

function useGraphData(notes: GraphNote[]) {
  return useMemo(() => {
    const edges: LayoutEdge[] = [];
    const seen = new Set<string>();
    for (const note of notes) {
      for (const raw of note.links ?? []) {
        const target = resolveWikiLink(raw, notes, note.category_path);
        if (!target || target.note_id === note.note_id) continue;
        const key = `${note.note_id}>${target.note_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ source: note.note_id, target: target.note_id });
      }
    }
    return edges;
  }, [notes]);
}

function GraphCanvas({
  notes,
  edges,
  onOpenNote,
}: {
  notes: GraphNote[];
  edges: LayoutEdge[];
  onOpenNote: (noteId: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<LayoutNode[]>([]);
  const viewRef = useRef({ scale: 1, x: 0, y: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });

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

  useEffect(() => {
    const count = Math.max(notes.length, 1);
    const radius = Math.min(260, 90 + count * 4);
    const nodes: LayoutNode[] = notes.map((note, index) => {
      const angle = (index / count) * Math.PI * 2;
      return {
        ...note,
        x: Math.cos(angle) * radius + (index % 3) * 8,
        y: Math.sin(angle) * radius + (index % 5) * 6,
        vx: 0,
        vy: 0,
      };
    });
    const byId = new Map(nodes.map((node) => [node.note_id, node]));

    for (let tick = 0; tick < 260; tick += 1) {
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist2 = Math.max(dx * dx + dy * dy, 40);
          const force = 1600 / dist2;
          const dist = Math.sqrt(dist2);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }
      for (const edge of edges) {
        const a = byId.get(edge.source);
        const b = byId.get(edge.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.max(Math.hypot(dx, dy), 1);
        const force = (dist - 110) * 0.012;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
      for (const node of nodes) {
        node.vx -= node.x * 0.0015;
        node.vy -= node.y * 0.0015;
        node.vx *= 0.82;
        node.vy *= 0.82;
        node.x += node.vx;
        node.y += node.vy;
      }
    }

    const minX = Math.min(...nodes.map((node) => node.x));
    const maxX = Math.max(...nodes.map((node) => node.x));
    const minY = Math.min(...nodes.map((node) => node.y));
    const maxY = Math.max(...nodes.map((node) => node.y));
    const width = Math.max(size.width - 80, 120);
    const height = Math.max(size.height - 80, 120);
    const scale = Math.min(width / Math.max(maxX - minX, 1), height / Math.max(maxY - minY, 1), 1.4);
    viewRef.current = {
      scale,
      x: size.width / 2 - ((minX + maxX) / 2) * scale,
      y: size.height / 2 - ((minY + maxY) / 2) * scale,
    };
    nodesRef.current = nodes;
  }, [notes, edges, size.width, size.height]);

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
    const styles = getComputedStyle(document.documentElement);
    const accent = styles.getPropertyValue('--accent').trim() || '#0a84ff';
    const label = styles.getPropertyValue('--label').trim() || '#111';
    const subtle = styles.getPropertyValue('--separator').trim() || 'rgba(0,0,0,.15)';
    const byId = new Map(nodesRef.current.map((node) => [node.note_id, node]));

    function draw() {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      const view = viewRef.current;
      ctx.save();
      ctx.translate(view.x, view.y);
      ctx.scale(view.scale, view.scale);
      ctx.strokeStyle = subtle;
      ctx.lineWidth = 1 / view.scale;
      for (const edge of edges) {
        const a = byId.get(edge.source);
        const b = byId.get(edge.target);
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.font = `${11 / view.scale}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
      ctx.textBaseline = 'middle';
      for (const node of nodesRef.current) {
        ctx.beginPath();
        ctx.fillStyle = accent;
        ctx.arc(node.x, node.y, 5 / Math.sqrt(view.scale), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = label;
        ctx.fillText(node.title.slice(0, 24), node.x + 9 / view.scale, node.y);
      }
      ctx.restore();
    }
    draw();

    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const rect = canvas!.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const view = viewRef.current;
      const prev = view.scale;
      const scale = Math.min(3.5, Math.max(0.25, prev * (event.deltaY < 0 ? 1.12 : 0.89)));
      view.x = px - ((px - view.x) / prev) * scale;
      view.y = py - ((py - view.y) / prev) * scale;
      view.scale = scale;
      draw();
    }
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let dragging = false;
    let moved = false;
    let last = { x: 0, y: 0 };
    function toWorld(clientX: number, clientY: number) {
      const rect = canvas!.getBoundingClientRect();
      const view = viewRef.current;
      return {
        x: (clientX - rect.left - view.x) / view.scale,
        y: (clientY - rect.top - view.y) / view.scale,
      };
    }
    function onPointerDown(event: PointerEvent) {
      dragging = true;
      moved = false;
      last = { x: event.clientX, y: event.clientY };
      canvas!.setPointerCapture(event.pointerId);
    }
    function onPointerMove(event: PointerEvent) {
      if (!dragging) return;
      const dx = event.clientX - last.x;
      const dy = event.clientY - last.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      viewRef.current.x += dx;
      viewRef.current.y += dy;
      last = { x: event.clientX, y: event.clientY };
      draw();
    }
    function onPointerUp(event: PointerEvent) {
      if (!dragging) return;
      dragging = false;
      if (moved) return;
      const point = toWorld(event.clientX, event.clientY);
      const hit = nodesRef.current.find(
        (node) => Math.hypot(node.x - point.x, node.y - point.y) < 12 / viewRef.current.scale,
      );
      if (hit) onOpenNote(hit.note_id);
    }
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
    };
  }, [edges, size.width, size.height, notes, onOpenNote]);

  return (
    <div className="graph-canvas-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="graph-canvas" />
    </div>
  );
}

export function GraphPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const graphQuery = useQuery({
    queryKey: ['graph'],
    queryFn: () => api.getGraph(),
    staleTime: 30_000,
  });
  const notes = graphQuery.data?.notes ?? [];
  const edges = useGraphData(notes);

  return (
    <div className="graph-page">
      <div className="graph-head">
        <div>
          <h1>{t('双链图谱')}</h1>
          <p className="caption">
            {t('{notes} 篇笔记 · {links} 条双链', { notes: notes.length, links: edges.length })}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void graphQuery.refetch()}
          disabled={graphQuery.isFetching}
        >
          <RefreshCw size={14} /> {t('刷新')}
        </Button>
      </div>
      {graphQuery.isLoading ? (
        <div className="graph-empty">
          <p className="caption">{t('加载中…')}</p>
        </div>
      ) : notes.length === 0 ? (
        <div className="graph-empty">
          <EmptyState title={t('还没有笔记')} hint={t('在笔记里用 [[标题]] 建立双链。')} />
        </div>
      ) : (
        <GraphCanvas notes={notes} edges={edges} onOpenNote={(id) => navigate(`/notes/${id}`)} />
      )}
    </div>
  );
}
