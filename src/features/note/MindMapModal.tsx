import { useEffect, useMemo, useRef, useState } from 'react';
import { Popover, Tooltip } from 'antd';
import {
  ApartmentOutlined,
  BranchesOutlined,
  CompressOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { Modal } from '../../components/Overlays';
import {
  DEFAULT_MINDMAP,
  nodeLabelOf,
  nodeShapeOf,
  renderMindmapSvg,
  withNodeLabel,
  withNodeShape,
  type MindDirection,
  type MindNodeShape,
} from '../../lib/mindmap';
import { useI18n } from '../../app/useI18n';

function indentOf(line: string) {
  return line.replace(/\t/g, '  ').length - line.replace(/\t/g, '  ').trimStart().length;
}

/** 选中节点及其全部子孙所在的行区间（结束位置不含）。 */
function subtreeEnd(lines: string[], index: number) {
  const base = indentOf(lines[index] ?? '');
  let end = index + 1;
  while (end < lines.length) {
    const current = lines[end];
    if (!current.trim()) {
      end += 1;
      continue;
    }
    if (indentOf(current) <= base) break;
    end += 1;
  }
  return end;
}

/**
 * 思维导图插入器：左侧大纲与右侧图形双向配合，只有一个中心主题。
 * 点选右侧节点会就地弹出操作条，可加子节点或分支；顶部工具栏负责方向、形状与删除。
 */
export function MindMapModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (outline: string, direction: MindDirection) => void;
}) {
  const { t } = useI18n();
  const previewRef = useRef<HTMLDivElement>(null);
  const [outline, setOutline] = useState(DEFAULT_MINDMAP);
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [direction, setDirection] = useState<MindDirection>('right');
  const [layoutOpen, setLayoutOpen] = useState(false);
  /** 点选节点后在画布上就地弹出的快捷操作条。 */
  const [nodeMenu, setNodeMenu] = useState<{ line: number; left: number; top: number } | null>(null);
  /** 双击节点 / 点「＋」后就地编辑的输入框。 */
  const [editing, setEditing] = useState<{
    line: number;
    draft: string;
    left: number;
    top: number;
    width: number;
    height: number;
    font: number;
  } | null>(null);
  const dragRef = useRef<{ line: number; x: number; y: number; moved: boolean; target: number | null } | null>(null);
  const suppressClickRef = useRef(false);
  const cancelEditRef = useRef(false);

  useEffect(() => {
    if (open) {
      setOutline(DEFAULT_MINDMAP);
      setSelected(0);
      setZoom(100);
      setDirection('right');
      setLayoutOpen(false);
      setNodeMenu(null);
      setEditing(null);
    }
  }, [open]);

  const lines = useMemo(() => outline.split(/\r?\n/), [outline]);
  const svg = renderMindmapSvg(outline, 'rounded', selected, direction, true);
  const selectedLine = lines[Math.min(selected, lines.length - 1)] ?? '';
  const selectedShape = nodeShapeOf(selectedLine) ?? 'rounded';

  /** 形状只改当前选中节点；选回圆角即恢复默认，不写后缀。 */
  function changeShape(next: MindNodeShape) {
    const index = Math.min(selected, lines.length - 1);
    setEditing(null);
    updateLines(
      lines.map((line, lineIndex) =>
        lineIndex === index ? withNodeShape(line, next === 'rounded' ? null : next) : line,
      ),
    );
  }

  function updateLines(next: string[], nextSelected?: number) {
    setOutline(next.join('\n'));
    if (nextSelected !== undefined) setSelected(nextSelected);
  }

  function insertAfterSubtree(text: string, indent: number, baseIndex: number) {
    const safeIndex = Math.min(Math.max(baseIndex, 0), lines.length - 1);
    const end = subtreeEnd(lines, safeIndex);
    const next = [...lines];
    next.splice(end, 0, `${' '.repeat(Math.max(0, indent))}${text}`);
    updateLines(next, end);
    setNodeMenu(null);
    return end;
  }

  function addChildAt(index: number, edit = false) {
    const safeIndex = Math.min(index, lines.length - 1);
    const indent = indentOf(lines[safeIndex] ?? '') + 2;
    const inserted = insertAfterSubtree(t('新节点'), indent, safeIndex);
    if (edit) {
      // 等 SVG 重新渲染出新节点后再定位输入框。
      requestAnimationFrame(() => requestAnimationFrame(() => startEditing(inserted, t('新节点'))));
    }
  }

  function addBranchAt(index: number) {
    const safeIndex = Math.min(index, lines.length - 1);
    const indent = indentOf(lines[safeIndex] ?? '');
    insertAfterSubtree(t('新分支'), indent, safeIndex);
  }

  function addChild() {
    addChildAt(selected);
  }

  function addBranch() {
    addBranchAt(selected);
  }

  /** 在画布上点节点：选中并把快捷操作条锚定到节点上方。 */
  function selectFromCanvas(event: React.MouseEvent<HTMLDivElement>) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const target = event.target as Element | null;
    const action = target?.closest('[data-action="add-child"]');
    if (action) {
      const line = Number(action.getAttribute('data-line'));
      if (Number.isFinite(line)) addChildAt(line, true);
      return;
    }
    const node = target?.closest('[data-node]');
    const raw = node?.getAttribute('data-node');
    if (raw === null || raw === undefined) {
      setNodeMenu(null);
      setEditing(null);
      return;
    }
    const line = Number(raw);
    setSelected(line);
    const preview = previewRef.current;
    if (!preview || !node) return;
    const nodeRect = node.getBoundingClientRect();
    const previewRect = preview.getBoundingClientRect();
    const center = nodeRect.left - previewRect.left + preview.scrollLeft + nodeRect.width / 2;
    // 操作条约 220px 宽，靠近画布左右边缘时向内收，避免被裁掉。
    const half = 115;
    const minLeft = preview.scrollLeft + half + 8;
    const maxLeft = preview.scrollLeft + preview.clientWidth - half - 8;
    setNodeMenu({
      line,
      left: Math.min(Math.max(center, minLeft), maxLeft),
      top: nodeRect.top - previewRect.top + preview.scrollTop,
    });
  }

  /** 打开节点行内输入框，位置按节点在画布里的实际尺寸换算。 */
  function startEditing(line: number, draft?: string) {
    const preview = previewRef.current;
    const node = preview?.querySelector(`[data-node="${line}"]`) as Element | null;
    if (!preview || !node) return;
    const box = (node.querySelector('rect') ?? node) as Element;
    const rect = box.getBoundingClientRect();
    const previewRect = preview.getBoundingClientRect();
    cancelEditRef.current = false;
    setNodeMenu(null);
    setEditing({
      line,
      draft: draft ?? nodeLabelOf(lines[line] ?? ''),
      left: rect.left - previewRect.left + preview.scrollLeft,
      top: rect.top - previewRect.top + preview.scrollTop,
      width: Math.max(80, rect.width),
      height: Math.max(26, rect.height),
      font: Math.min(22, Math.max(12, rect.height * 0.38)),
    });
  }

  function commitEditing() {
    if (cancelEditRef.current) {
      cancelEditRef.current = false;
      return;
    }
    const current = editing;
    if (!current) return;
    setEditing(null);
    const text = current.draft.trim();
    if (!text) return;
    updateLines(
      lines.map((line, lineIndex) => (lineIndex === current.line ? withNodeLabel(line, text) : line)),
      current.line,
    );
  }

  /** 拖拽节点到另一个节点上，整棵子树换父节点。 */
  function moveSubtree(source: number, target: number) {
    const sourceEnd = subtreeEnd(lines, source);
    const sourceIndent = indentOf(lines[source] ?? '');
    const targetIndent = indentOf(lines[target] ?? '');
    const subtree = lines.slice(source, sourceEnd);
    const rest = [...lines.slice(0, source), ...lines.slice(sourceEnd)];
    const targetIndex = target > source ? target - (sourceEnd - source) : target;
    if (targetIndex < 0 || targetIndex >= rest.length) return;
    const insertAt = subtreeEnd(rest, targetIndex);
    const newIndent = targetIndent + 2;
    const delta = newIndent - sourceIndent;
    const shifted = subtree.map((line, lineIndex) => {
      if (!line.trim()) return line;
      const indent = lineIndex === 0 ? newIndent : Math.max(0, indentOf(line) + delta);
      return `${' '.repeat(indent)}${line.trim()}`;
    });
    const next = [...rest.slice(0, insertAt), ...shifted, ...rest.slice(insertAt)];
    updateLines(next, insertAt);
    setNodeMenu(null);
    setEditing(null);
  }

  function onPreviewPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target as Element;
    if (target.closest('[data-action]') || target.closest('.mind-node-input')) return;
    const node = target.closest('[data-node]');
    if (!node) return;
    const line = Number(node.getAttribute('data-node'));
    // 中心主题固定在顶部，不允许拖走。
    if (!Number.isFinite(line) || indentOf(lines[line] ?? '') === 0) return;
    dragRef.current = { line, x: event.clientX, y: event.clientY, moved: false, target: null };
  }

  function onPreviewPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const preview = previewRef.current;
    if (!drag || !preview) return;
    if (event.buttons === 0) {
      // 在画布外松开（没收到 pointerup）时清掉残留拖拽状态。
      dragRef.current = null;
      preview.classList.remove('dragging');
      preview.querySelectorAll('.mind-node.drop').forEach((element) => element.classList.remove('drop'));
      return;
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    if (!drag.moved) {
      // 真正开始拖动才捕获指针，避免普通点击被改派到画布容器。
      try {
        preview.setPointerCapture(event.pointerId);
      } catch {
        // 浏览器不支持或指针已失效时忽略。
      }
    }
    drag.moved = true;
    preview.classList.add('dragging');
    preview.querySelectorAll('.mind-node.drop').forEach((element) => element.classList.remove('drop'));
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-node]') as Element | null;
    drag.target = null;
    if (under) {
      const line = Number(under.getAttribute('data-node'));
      const end = subtreeEnd(lines, drag.line);
      // 不能拖到自己或自己的子孙下面。
      if (line !== drag.line && (line < drag.line || line >= end)) {
        under.classList.add('drop');
        drag.target = line;
      }
    }
  }

  function onPreviewPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    dragRef.current = null;
    const preview = previewRef.current;
    preview?.classList.remove('dragging');
    preview?.querySelectorAll('.mind-node.drop').forEach((element) => element.classList.remove('drop'));
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag?.moved) return;
    suppressClickRef.current = true;
    // 点击事件在 pointerup 之后派发；定时兜底，避免捕获导致 click 丢失后一直吞点击。
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
    if (drag.target !== null) moveSubtree(drag.line, drag.target);
  }

  function onPreviewDoubleClick(event: React.MouseEvent<HTMLDivElement>) {
    const node = (event.target as Element | null)?.closest('[data-node]');
    const raw = node?.getAttribute('data-node');
    if (raw === null || raw === undefined) return;
    startEditing(Number(raw));
  }

  const shapeOptions: Array<{ value: MindNodeShape; label: string }> = [
    { value: 'rounded', label: t('圆角') },
    { value: 'rect', label: t('矩形') },
    { value: 'pill', label: t('胶囊') },
  ];
  const layoutOptions: Array<{ value: MindDirection; glyph: string; label: string }> = [
    { value: 'left-up', glyph: '↖', label: t('左上') },
    { value: 'up', glyph: '↑', label: t('向上') },
    { value: 'right-up', glyph: '↗', label: t('右上') },
    { value: 'left', glyph: '←', label: t('向左') },
    { value: 'both', glyph: '↔', label: t('双向') },
    { value: 'right', glyph: '→', label: t('向右') },
    { value: 'left-down', glyph: '↙', label: t('左下') },
    { value: 'down', glyph: '↓', label: t('向下') },
    { value: 'right-down', glyph: '↘', label: t('右下') },
  ];

  function removeNode() {
    setNodeMenu(null);
    if (lines.length <= 1) {
      updateLines([t('中心主题')], 0);
      return;
    }
    const index = Math.min(selected, lines.length - 1);
    const end = subtreeEnd(lines, index);
    const next = [...lines.slice(0, index), ...lines.slice(end)];
    updateLines(next, Math.max(0, Math.min(index, next.length - 1)));
  }

  return (
    <Modal
      open={open}
      title={t('插入思维导图')}
      className="mindmap-modal"
      width="min(1360px, 96vw)"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{t('取消')}</button>
          <button
            type="button"
            className="btn primary"
            disabled={!svg}
            onClick={() => {
              onInsert(outline, direction);
              onClose();
            }}
          >
            {t('插入')}
          </button>
        </>
      }
    >
      <div className="mindmap-editor">
        <textarea
          className="field mindmap-source"
          aria-label={t('思维导图大纲')}
          spellCheck={false}
          value={outline}
          onChange={(event) => {
            setOutline(event.target.value);
            setSelected(0);
            setNodeMenu(null);
            setEditing(null);
          }}
        />
        <div className="mindmap-stage">
          <div className="mindmap-float-toolbar" role="toolbar" aria-label={t('布局方向')}>
            <Popover
              trigger="click"
              placement="bottomLeft"
              open={layoutOpen}
              onOpenChange={setLayoutOpen}
              content={
                <div className="mindmap-layout-panel">
                  {layoutOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={direction === option.value ? 'on' : ''}
                      title={option.label}
                      onClick={() => {
                        setDirection(option.value);
                        setLayoutOpen(false);
                        setNodeMenu(null);
                        setEditing(null);
                      }}
                    >
                      {option.glyph}
                    </button>
                  ))}
                </div>
              }
            >
              <button type="button" className="mindmap-tool" title={t('布局方向')} aria-label={t('布局方向')}>
                <ApartmentOutlined />
              </button>
            </Popover>
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('子节点')}>
              <button type="button" className="mindmap-tool" aria-label={t('子节点')} onClick={addChild}>
                <PlusOutlined />
              </button>
            </Tooltip>
            <Tooltip title={t('分支')}>
              <button type="button" className="mindmap-tool" aria-label={t('分支')} onClick={addBranch}>
                <BranchesOutlined />
              </button>
            </Tooltip>
            <span className="mindmap-tool-sep" />
            {shapeOptions.map((option) => (
              <Tooltip key={option.value} title={option.label}>
                <button
                  type="button"
                  className={`mindmap-tool${selectedShape === option.value ? ' on' : ''}`}
                  aria-label={option.label}
                  onClick={() => changeShape(option.value)}
                >
                  <span className={`mindmap-shape ${option.value}`} />
                </button>
              </Tooltip>
            ))}
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('删除节点')}>
              <button type="button" className="mindmap-tool" aria-label={t('删除节点')} onClick={removeNode}>
                <DeleteOutlined />
              </button>
            </Tooltip>
          </div>
          <div className="mindmap-float-zoom" role="group" aria-label={t('缩放')}>
            <button
              type="button"
              className="mindmap-tool"
              aria-label={t('缩小')}
              title={t('缩小')}
              onClick={() => {
                setZoom((value) => Math.max(50, value - 25));
                setNodeMenu(null);
                setEditing(null);
              }}
            >
              −
            </button>
            <span className="mindmap-zoom-value">{zoom}%</span>
            <button
              type="button"
              className="mindmap-tool"
              aria-label={t('放大')}
              title={t('放大')}
              onClick={() => {
                setZoom((value) => Math.min(400, value + 25));
                setNodeMenu(null);
                setEditing(null);
              }}
            >
              ＋
            </button>
            <button
              type="button"
              className="mindmap-tool"
              aria-label={t('适应')}
              title={t('适应')}
              onClick={() => {
                setZoom(100);
                setNodeMenu(null);
                setEditing(null);
              }}
            >
              <CompressOutlined />
            </button>
          </div>
          <div
            ref={previewRef}
            className="mindmap-preview"
            aria-label={t('预览')}
            onClick={selectFromCanvas}
            onPointerDown={onPreviewPointerDown}
            onPointerMove={onPreviewPointerMove}
            onPointerUp={onPreviewPointerUp}
            onPointerCancel={onPreviewPointerUp}
            onDoubleClick={onPreviewDoubleClick}
          >
          {svg ? (
            <div
              className="mindmap-canvas"
              style={{ width: `${zoom}%` }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <span className="caption">{t('输入大纲后可预览导图')}</span>
          )}
          {nodeMenu && (
            <div
              className="mindmap-node-menu"
              style={{ left: nodeMenu.left, top: Math.max(nodeMenu.top, 46) }}
              onClick={(event) => event.stopPropagation()}
            >
              <button type="button" className="btn sm" onClick={() => addChildAt(nodeMenu.line)}>
                ＋ {t('子节点')}
              </button>
              <button type="button" className="btn sm" onClick={() => addBranchAt(nodeMenu.line)}>
                ＋ {t('分支')}
              </button>
              <button type="button" className="btn sm" onClick={() => startEditing(nodeMenu.line)}>
                {t('编辑')}
              </button>
            </div>
          )}
          {editing && (
            <input
              className="mind-node-input"
              autoFocus
              value={editing.draft}
              aria-label={t('节点文字')}
              style={{
                left: editing.left,
                top: editing.top,
                width: editing.width,
                height: editing.height,
                fontSize: editing.font,
              }}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setEditing({ ...editing, draft: event.target.value })}
              onBlur={commitEditing}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitEditing();
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelEditRef.current = true;
                  setEditing(null);
                }
              }}
            />
          )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
