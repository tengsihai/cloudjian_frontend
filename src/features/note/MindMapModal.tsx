import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '../../ui';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  GitBranch,
  IndentDecrease,
  IndentIncrease,
  Minimize2,
  MoveHorizontal,
  Plus,
  Trash2,
} from 'lucide-react';
import type MindMap from 'simple-mind-map';
import type { MindMapNodeHandle } from 'simple-mind-map';
import { Modal } from '../../components/Overlays';
import { Button } from '../../ui';
import {
  MINDMAP_LAYOUTS,
  createDefaultMindMap,
  serializeMindMap,
  type MindMapDoc,
} from '../../lib/mindmap';
import { createMindMap } from '../../lib/mindmapView';
import { useI18n } from '../../app/useI18n';

const LAYOUT_ICONS = {
  logicalStructure: ArrowRight,
  logicalStructureLeft: ArrowLeft,
  mindMap: MoveHorizontal,
  organizationStructure: ArrowDown,
} as const;

/**
 * simple-mind-map 思维导图编辑弹窗：画布内直接双击改名、拖拽换层级、Tab/Enter 新增节点。
 * 插入时把节点树序列化成 ```mindmap 代码块。
 */
export function MindMapModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (doc: MindMapDoc) => void;
}) {
  const { t } = useI18n();
  const docRef = useRef<MindMapDoc | null>(null);
  if (!docRef.current) {
    docRef.current = createDefaultMindMap(t('中心主题'), t('分支'), t('子节点'));
  }
  const [layout, setLayout] = useState(docRef.current.layout);
  const [canDelete, setCanDelete] = useState(false);
  const [ready, setReady] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MindMap | null>(null);

  useEffect(() => {
    if (!open) {
      setReady(false);
      return undefined;
    }
    const el = containerRef.current;
    const initial = docRef.current;
    if (!el || !initial) return undefined;

    let observer: ResizeObserver | null = null;
    const frame = window.requestAnimationFrame(() => {
      if (!containerRef.current || !docRef.current) return;
      const map = createMindMap(containerRef.current, docRef.current, {
        insertText: { secondLevel: t('分支'), belowSecondLevel: t('子节点') },
      });
      mapRef.current = map;
      setLayout(docRef.current.layout);
      setReady(true);

      const syncSelection = () => {
        const node = map.renderer.activeNodeList[0];
        setCanDelete(!!node && !node.isRoot);
      };
      map.on('node_active', syncSelection);
      map.renderer.root?.active();
      syncSelection();

      observer = new ResizeObserver(() => {
        try {
          map.resize();
        } catch {
          // 弹窗关闭过程中 observer 可能比实例晚一步回调。
        }
      });
      observer.observe(el);
    });

    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      const current = mapRef.current;
      if (current) {
        try {
          docRef.current = serializeMindMap(current.getData(true));
        } catch {
          // 数据异常时不覆盖上一次的有效文档。
        }
        current.destroy();
        mapRef.current = null;
      }
      setReady(false);
      setCanDelete(false);
    };
  }, [open, t]);

  function activeNode(): MindMapNodeHandle | null {
    const map = mapRef.current;
    if (!map) return null;
    return map.renderer.activeNodeList[0] ?? map.renderer.root ?? null;
  }

  function addChild() {
    const map = mapRef.current;
    const node = activeNode();
    if (map && node) map.execCommand('INSERT_CHILD_NODE', true, [node]);
  }

  function addSibling() {
    const map = mapRef.current;
    const node = activeNode();
    if (!map || !node) return;
    // 中心主题没有同级节点，此时新增分支等同于新增子节点。
    if (node.isRoot) {
      map.execCommand('INSERT_CHILD_NODE', true, [node]);
      return;
    }
    map.execCommand('INSERT_NODE', true, [node]);
  }

  function indentNode() {
    const map = mapRef.current;
    const node = activeNode();
    if (!map || !node || node.isRoot) return;
    const siblings = node.parent?.children ?? [];
    const index = siblings.indexOf(node);
    if (index <= 0) return;
    map.execCommand('MOVE_NODE_TO', node, siblings[index - 1]);
    node.active();
  }

  function outdentNode() {
    const map = mapRef.current;
    const node = activeNode();
    if (!map || !node || node.isRoot || node.layerIndex <= 1) return;
    map.execCommand('MOVE_UP_ONE_LEVEL', node);
  }

  function removeNode() {
    const map = mapRef.current;
    const node = activeNode();
    if (!map || !node || node.isRoot) return;
    map.execCommand('REMOVE_NODE', [node]);
  }

  function changeLayout(next: string) {
    const map = mapRef.current;
    if (!map) return;
    map.setLayout(next);
    setLayout(next);
    window.requestAnimationFrame(() => {
      try {
        map.view.fit();
      } catch {
        // 实例已销毁。
      }
    });
  }

  function handleInsert() {
    const map = mapRef.current;
    if (!map) return;
    const doc = serializeMindMap(map.getData(true));
    docRef.current = doc;
    onInsert(doc);
    onClose();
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
          <Button type="button" variant="secondary" onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="primary" disabled={!ready} onClick={handleInsert}>
            {t('插入')}
          </Button>
        </>
      }
    >
      <div className="mindmap-editor">
        <div className="mindmap-stage">
          <div className="mindmap-float-toolbar" role="toolbar" aria-label={t('编辑导图')}>
            <Tooltip title={t('新增子节点')}>
              <button type="button" className="mindmap-tool" aria-label={t('新增子节点')} onClick={addChild}>
                <Plus size={15} />
              </button>
            </Tooltip>
            <Tooltip title={t('新增同级分支')}>
              <button type="button" className="mindmap-tool" aria-label={t('新增同级分支')} onClick={addSibling}>
                <GitBranch size={15} />
              </button>
            </Tooltip>
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('降低层级')}>
              <button type="button" className="mindmap-tool" aria-label={t('降低层级')} onClick={indentNode}>
                <IndentIncrease size={15} />
              </button>
            </Tooltip>
            <Tooltip title={t('提升层级')}>
              <button type="button" className="mindmap-tool" aria-label={t('提升层级')} onClick={outdentNode}>
                <IndentDecrease size={15} />
              </button>
            </Tooltip>
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('删除节点')}>
              <button
                type="button"
                className="mindmap-tool"
                aria-label={t('删除节点')}
                disabled={!canDelete}
                onClick={removeNode}
              >
                <Trash2 size={15} />
              </button>
            </Tooltip>
          </div>
          <div className="mindmap-float-zoom">
            <Tooltip title={t('布局方向')}>
              <span className="mindmap-tool-label">{t('布局')}</span>
            </Tooltip>
            {MINDMAP_LAYOUTS.map((item) => {
              const Icon = LAYOUT_ICONS[item.value];
              return (
                <Tooltip key={item.value} title={t(item.label)}>
                  <button
                    type="button"
                    className={`mindmap-tool${layout === item.value ? ' on' : ''}`}
                    aria-label={t(item.label)}
                    aria-pressed={layout === item.value}
                    onClick={() => changeLayout(item.value)}
                  >
                    <Icon size={15} />
                  </button>
                </Tooltip>
              );
            })}
            <span className="mindmap-tool-sep" />
            <Tooltip title={t('适应画布')}>
              <button
                type="button"
                className="mindmap-tool"
                aria-label={t('适应画布')}
                onClick={() => mapRef.current?.view.fit()}
              >
                <Minimize2 size={15} />
              </button>
            </Tooltip>
          </div>
          <div className="mindmap-preview">
            <div ref={containerRef} className="mindmap-canvas" />
          </div>
        </div>
        <p className="caption mindmap-hint">
          {t('双击节点重命名，拖拽节点可调整层级；Tab 新增子节点，Enter 新增同级节点。')}
        </p>
      </div>
    </Modal>
  );
}
