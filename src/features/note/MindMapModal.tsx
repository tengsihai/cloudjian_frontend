import { useEffect, useMemo, useRef, useState } from 'react';
import { Popover, Tooltip } from 'antd';
import {
  ArrowsIn,
  ArrowLeft,
  ArrowRight,
  GitBranch,
  Plus,
  Trash,
  TreeStructure,
} from '@phosphor-icons/react';
import type { Markmap } from 'markmap-view';
import { Modal } from '../../components/Overlays';
import { DEFAULT_MINDMAP, renderMindmapSvg, type MindDirection } from '../../lib/mindmap';
import { createMarkmap, markmapData } from '../../lib/markmap';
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

function shiftSubtree(lines: string[], index: number, delta: number) {
  const end = subtreeEnd(lines, index);
  return lines.map((line, lineIndex) => {
    if (lineIndex < index || lineIndex >= end || !line.trim()) return line;
    if (lineIndex === index) {
      return `${' '.repeat(Math.max(0, indentOf(line) + delta))}${line.trim()}`;
    }
    return `${' '.repeat(Math.max(0, indentOf(line) + delta))}${line.trim()}`;
  });
}

/**
 * Markmap 思维导图插入器：左侧缩进大纲，右侧实时预览。
 * 用户点选大纲行，用工具栏按钮新增子节点/分支、提升/降低层级或删除。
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
  const [outline, setOutline] = useState(DEFAULT_MINDMAP);
  const [activeLine, setActiveLine] = useState(0);
  const [direction, setDirection] = useState<MindDirection>('right');
  const [layoutOpen, setLayoutOpen] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const mapRef = useRef<Markmap | null>(null);

  const lines = useMemo(() => outline.split('\n'), [outline]);
  const safeLine = Math.min(Math.max(activeLine, 0), lines.length - 1);

  useEffect(() => {
    mapRef.current?.destroy();
    mapRef.current = null;
    if (!open || direction !== 'right') return undefined;
    const svg = svgRef.current;
    if (!svg) return undefined;
    mapRef.current = createMarkmap(svg, outline);
    return () => {
      mapRef.current?.destroy();
      mapRef.current = null;
    };
    // 只在打开/切换布局时创建实例，内容变化走下面的 setData。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, direction]);

  useEffect(() => {
    if (!open || direction !== 'right' || !mapRef.current) return;
    void mapRef.current.setData(markmapData(outline));
    void mapRef.current.fit();
  }, [outline, open, direction]);

  function focusLine(next: string[], index: number) {
    setOutline(next.join('\n'));
    setActiveLine(index);
    window.requestAnimationFrame(() => {
      const textarea = textRef.current;
      if (!textarea) return;
      let start = 0;
      for (let lineIndex = 0; lineIndex < index; lineIndex += 1) start += (next[lineIndex] ?? '').length + 1;
      textarea.focus();
      textarea.setSelectionRange(start, start + (next[index]?.trim().length ?? 0));
    });
  }

  function apply(next: string[], index: number) {
    focusLine(next, Math.min(Math.max(index, 0), next.length - 1));
  }

  function syncCaret() {
    const textarea = textRef.current;
    if (!textarea) return;
    const before = textarea.value.slice(0, textarea.selectionStart);
    setActiveLine(before.split('\n').length - 1);
  }

  function selectCanvasNode(event: React.MouseEvent<HTMLDivElement>) {
    const node = (event.target as Element).closest('g.markmap-node') as
      | (Element & { __data__?: { payload?: { lines?: string } } })
      | null;
    const rawLine = node?.__data__?.payload?.lines?.split(',')[0];
    const line = Number(rawLine);
    if (Number.isFinite(line)) setActiveLine(line);
  }

  function addChild() {
    const base = indentOf(lines[safeLine] ?? '');
    const end = subtreeEnd(lines, safeLine);
    const next = [...lines];
    next.splice(end, 0, `${' '.repeat(base + 2)}${t('新子节点')}`);
    apply(next, end);
  }

  function addBranch() {
    const base = safeLine === 0 ? 2 : indentOf(lines[safeLine] ?? '');
    const end = subtreeEnd(lines, safeLine);
    const next = [...lines];
    next.splice(end, 0, `${' '.repeat(base)}${t('新分支')}`);
    apply(next, end);
  }

  function indentNode() {
    if (safeLine === 0) return;
    const next = shiftSubtree(lines, safeLine, 2);
    apply(next, safeLine);
  }

  function outdentNode() {
    if (safeLine === 0 || indentOf(lines[safeLine] ?? '') < 2) return;
    const next = shiftSubtree(lines, safeLine, -2);
    apply(next, safeLine);
  }

  function removeNode() {
    if (safeLine === 0) return;
    const end = subtreeEnd(lines, safeLine);
    const next = [...lines.slice(0, safeLine), ...lines.slice(end)];
    apply(next, Math.max(0, safeLine - 1));
  }

  const layoutOptions: Array<{ value: MindDirection; glyph: string; label: string }> = [
    { value: 'right', glyph: '→', label: t('向右') },
    { value: 'left', glyph: '←', label: t('向左') },
    { value: 'both', glyph: '↔', label: t('双向') },
    { value: 'up', glyph: '↑', label: t('向上') },
    { value: 'down', glyph: '↓', label: t('向下') },
    { value: 'right-up', glyph: '↗', label: t('右上') },
    { value: 'right-down', glyph: '↘', label: t('右下') },
    { value: 'left-up', glyph: '↖', label: t('左上') },
    { value: 'left-down', glyph: '↙', label: t('左下') },
  ];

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
            disabled={!outline.trim()}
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
        <div className="mindmap-source-wrap">
          <textarea
            ref={textRef}
            className="field mindmap-source"
            aria-label={t('思维导图大纲')}
            spellCheck={false}
            value={outline}
            onChange={(event) => {
              setOutline(event.target.value);
              const before = event.target.value.slice(0, event.target.selectionStart ?? 0);
              setActiveLine(before.split('\n').length - 1);
            }}
            onClick={syncCaret}
            onKeyUp={syncCaret}
          />
          <p className="caption mindmap-hint">{t('点击一行，再用上方按钮添加子节点、分支或调整层级。')}</p>
        </div>
        <div className="mindmap-stage">
          <div className="mindmap-float-toolbar" role="toolbar" aria-label={t('编辑导图')}>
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
                      }}
                    >
                      {option.glyph}
                    </button>
                  ))}
                </div>
              }
            >
              <button type="button" className="mindmap-tool" title={t('布局方向')} aria-label={t('布局方向')}>
                <TreeStructure size={15} />
              </button>
            </Popover>
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('新增子节点')}>
              <button type="button" className="mindmap-tool" aria-label={t('新增子节点')} onClick={addChild}>
                <Plus size={15} weight="bold" />
              </button>
            </Tooltip>
            <Tooltip title={t('新增同级分支')}>
              <button type="button" className="mindmap-tool" aria-label={t('新增同级分支')} onClick={addBranch}>
                <GitBranch size={15} />
              </button>
            </Tooltip>
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('降低层级')}>
              <button type="button" className="mindmap-tool" aria-label={t('降低层级')} onClick={indentNode}>
                <ArrowRight size={15} />
              </button>
            </Tooltip>
            <Tooltip title={t('提升层级')}>
              <button type="button" className="mindmap-tool" aria-label={t('提升层级')} onClick={outdentNode}>
                <ArrowLeft size={15} />
              </button>
            </Tooltip>
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('删除节点')}>
              <button type="button" className="mindmap-tool" aria-label={t('删除节点')} onClick={removeNode}>
                <Trash size={15} />
              </button>
            </Tooltip>
          </div>
          <div className="mindmap-float-zoom">
            <button
              type="button"
              className="mindmap-tool"
              aria-label={t('适应画布')}
              title={t('适应画布')}
              onClick={() => void mapRef.current?.fit()}
            >
              <ArrowsIn size={15} />
            </button>
          </div>
          {direction === 'right' ? (
            <div className="mindmap-preview" onClick={selectCanvasNode}>
              <svg ref={svgRef} className="mindmap-canvas-svg" role="img" aria-label={t('思维导图预览')} />
            </div>
          ) : (
            <div
              className="mindmap-preview mindmap-preview-static"
              dangerouslySetInnerHTML={{ __html: renderMindmapSvg(outline, 'rounded', undefined, direction) ?? '' }}
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
