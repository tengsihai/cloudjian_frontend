import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Overlays';
import {
  DEFAULT_MINDMAP,
  renderMindmapSvg,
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
 * 右侧节点可点选，工具栏可加子节点、加分支、加新结构、删除节点和切换节点形状。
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
  const [outline, setOutline] = useState(DEFAULT_MINDMAP);
  const [shape, setShape] = useState<MindNodeShape>('rounded');
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (open) {
      setOutline(DEFAULT_MINDMAP);
      setShape('rounded');
      setSelected(0);
    }
  }, [open]);

  const lines = useMemo(() => outline.split(/\r?\n/), [outline]);
  const svg = renderMindmapSvg(outline, shape, selected);

  function updateLines(next: string[], nextSelected?: number) {
    setOutline(next.join('\n'));
    if (nextSelected !== undefined) setSelected(nextSelected);
  }

  function insertAfterSubtree(text: string, indent: number) {
    const safeIndex = Math.min(selected, lines.length - 1);
    const end = subtreeEnd(lines, safeIndex);
    const next = [...lines];
    next.splice(end, 0, `${' '.repeat(Math.max(0, indent))}${text}`);
    updateLines(next, end);
  }

  function addChild() {
    const index = Math.min(selected, lines.length - 1);
    const indent = indentOf(lines[index] ?? '') + 2;
    insertAfterSubtree(t('新节点'), indent);
  }

  function addBranch() {
    const index = Math.min(selected, lines.length - 1);
    const indent = indentOf(lines[index] ?? '');
    insertAfterSubtree(t('新分支'), indent);
  }

  function addRoot() {
    const next = [...lines.filter((line, index) => line.trim() || index < lines.length - 1), t('新结构')];
    updateLines(next, next.length - 1);
  }

  function removeNode() {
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
      width={860}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{t('取消')}</button>
          <button
            type="button"
            className="btn primary"
            disabled={!svg}
            onClick={() => {
              onInsert(outline, shape);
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
        <button type="button" className="btn sm" onClick={addRoot}>＋ {t('结构')}</button>
        <button type="button" className="btn sm" onClick={removeNode}>{t('删除节点')}</button>
        <span className="sp" />
        <label className="row" style={{ gap: 6 }}>
          <span className="caption">{t('节点形状')}</span>
          <select
            className="select"
            value={shape}
            onChange={(event) => setShape(event.target.value as MindNodeShape)}
          >
            <option value="rounded">{t('圆角')}</option>
            <option value="rect">{t('矩形')}</option>
            <option value="pill">{t('胶囊')}</option>
          </select>
        </label>
      </div>
      <div className="mindmap-editor">
        <textarea
          className="field mindmap-source"
          aria-label={t('思维导图大纲')}
          spellCheck={false}
          value={outline}
          onChange={(event) => {
            setOutline(event.target.value);
            setSelected(0);
          }}
        />
        <div
          className="mindmap-preview"
          aria-label={t('预览')}
          onClick={(event) => {
            const node = (event.target as Element | null)?.closest('[data-node]');
            const line = node?.getAttribute('data-node');
            if (line !== null && line !== undefined) setSelected(Number(line));
          }}
        >
          {svg ? (
            <div dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <span className="caption">{t('输入大纲后可预览导图')}</span>
          )}
        </div>
      </div>
    </Modal>
  );
}
