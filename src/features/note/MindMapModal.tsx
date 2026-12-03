import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../../components/Overlays';
import {
  DEFAULT_MINDMAP,
  nodeShapeOf,
  renderMindmapSvg,
  withNodeShape,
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
 * 思维导图插入器：左侧大纲与右侧图形双向配合。
 * 点选右侧节点会就地弹出操作条，可直接加子节点、分支或新结构；顶部工具栏负责删除与形状。
 */
export function MindMapModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (outline: string, shape: MindNodeShape) => void;
}) {
  const { t } = useI18n();
  const previewRef = useRef<HTMLDivElement>(null);
  const [outline, setOutline] = useState(DEFAULT_MINDMAP);
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(100);
  /** 点选节点后在画布上就地弹出的快捷操作条。 */
  const [nodeMenu, setNodeMenu] = useState<{ line: number; left: number; top: number } | null>(null);

  useEffect(() => {
    if (open) {
      setOutline(DEFAULT_MINDMAP);
      setSelected(0);
      setZoom(100);
      setNodeMenu(null);
    }
  }, [open]);

  const lines = useMemo(() => outline.split(/\r?\n/), [outline]);
  const svg = renderMindmapSvg(outline, 'rounded', selected);
  const selectedLine = lines[Math.min(selected, lines.length - 1)] ?? '';
  const selectedShape = nodeShapeOf(selectedLine) ?? 'rounded';
  /** 只有中心主题（顶层节点）能新建结构，分支/子节点不允许。 */
  const selectedIsRoot = selectedLine.trim() !== '' && indentOf(selectedLine) === 0;

  /** 形状只改当前选中节点；选回圆角即恢复默认，不写后缀。 */
  function changeShape(next: MindNodeShape) {
    const index = Math.min(selected, lines.length - 1);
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
  }

  function addChildAt(index: number) {
    const safeIndex = Math.min(index, lines.length - 1);
    const indent = indentOf(lines[safeIndex] ?? '') + 2;
    insertAfterSubtree(t('新节点'), indent, safeIndex);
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

  function addRoot() {
    const next = [...lines.filter((line, index) => line.trim() || index < lines.length - 1), t('新结构')];
    updateLines(next, next.length - 1);
    setNodeMenu(null);
  }

  /** 在画布上点节点：选中并把快捷操作条锚定到节点上方。 */
  function selectFromCanvas(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target as Element | null;
    const node = target?.closest('[data-node]');
    const raw = node?.getAttribute('data-node');
    if (raw === null || raw === undefined) {
      setNodeMenu(null);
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
              onInsert(outline, 'rounded');
              onClose();
            }}
          >
            {t('插入')}
          </button>
        </>
      }
    >
      <div className="mindmap-toolbar">
        <button type="button" className="btn sm" onClick={addChild}>＋ {t('子节点')}</button>
        <button type="button" className="btn sm" onClick={addBranch}>＋ {t('分支')}</button>
        <button
          type="button"
          className="btn sm"
          onClick={addRoot}
          disabled={!selectedIsRoot}
          title={selectedIsRoot ? undefined : t('结构只能从中心主题添加')}
        >
          ＋ {t('结构')}
        </button>
        <button type="button" className="btn sm" onClick={removeNode}>{t('删除节点')}</button>
        <span className="sp" />
        <div className="mindmap-zoom" role="group" aria-label={t('缩放')}>
          <button
            type="button"
            className="btn sm"
            aria-label={t('缩小')}
            title={t('缩小')}
            onClick={() => {
              setZoom((value) => Math.max(50, value - 25));
              setNodeMenu(null);
            }}
          >
            −
          </button>
          <span className="caption">{zoom}%</span>
          <button
            type="button"
            className="btn sm"
            aria-label={t('放大')}
            title={t('放大')}
            onClick={() => {
              setZoom((value) => Math.min(400, value + 25));
              setNodeMenu(null);
            }}
          >
            ＋
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setZoom(100);
              setNodeMenu(null);
            }}
          >
            {t('适应')}
          </button>
        </div>
        <label className="row" style={{ gap: 6 }} title={t('只作用于选中的节点')}>
          <span className="caption">{t('选中节点形状')}</span>
          <select
            className="select"
            value={selectedShape}
            onChange={(event) => {
              changeShape(event.target.value as MindNodeShape);
              setNodeMenu(null);
            }}
          >
            <option value="rounded">{t('圆角')}</option>
            <option value="rect">{t('矩形')}</option>
            <option value="pill">{t('胶囊')}</option>
          </select>
        </label>
      </div>
      <p className="caption" style={{ marginBottom: 8 }}>
        {t('点击右侧节点可添加子节点或分支，结构仅从中心主题添加')}
      </p>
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
          }}
        />
        <div
          ref={previewRef}
          className="mindmap-preview"
          aria-label={t('预览')}
          onClick={selectFromCanvas}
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
              {indentOf(lines[nodeMenu.line] ?? '') === 0 && (
                <button type="button" className="btn sm" onClick={addRoot}>
                  ＋ {t('结构')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
