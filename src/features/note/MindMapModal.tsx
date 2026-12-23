import { useEffect, useRef, useState } from 'react';
import type MindMap from 'simple-mind-map';
import { Modal } from '../../components/Overlays';
import { Button } from '../../ui';
import {
  createDefaultMindMap,
  serializeMindMap,
  type MindMapDoc,
} from '../../lib/mindmap';
import { createMindMap } from '../../lib/mindmapView';
import { useI18n } from '../../app/useI18n';
import { MindMapToolbar } from './MindMapToolbar';

/**
 * simple-mind-map 思维导图编辑弹窗：画布内直接双击改名、拖拽换层级、Tab/Enter 新增节点；
 * 顶部工具栏提供样式、图标、标签、链接、概要、搜索、布局与主题。
 */
export function MindMapModal({
  open,
  initialDoc = null,
  onClose,
  onInsert,
}: {
  open: boolean;
  initialDoc?: MindMapDoc | null;
  onClose: () => void;
  onInsert: (doc: MindMapDoc, svg: string) => void;
}) {
  const { t } = useI18n();
  const docRef = useRef<MindMapDoc | null>(null);
  if (!docRef.current) {
    docRef.current = createDefaultMindMap(t('中心主题'), t('分支'), t('子节点'));
  }
  const [layout, setLayout] = useState(docRef.current.layout);
  const [theme, setTheme] = useState(docRef.current.theme);
  const [ready, setReady] = useState(false);
  const [map, setMap] = useState<MindMap | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const mapRef = useRef<MindMap | null>(null);
  const wasOpenRef = useRef(false);
  const appliedInitialRef = useRef<MindMapDoc | null>(null);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setReady(false);
      return undefined;
    }
    const freshOpen = !wasOpenRef.current;
    const initialChanged = initialDoc !== appliedInitialRef.current;
    if (freshOpen || initialChanged) {
      const nextDoc = initialDoc ?? createDefaultMindMap(t('中心主题'), t('分支'), t('子节点'));
      docRef.current = nextDoc;
      appliedInitialRef.current = initialDoc;
      setLayout(nextDoc.layout);
      setTheme(nextDoc.theme);
    }
    wasOpenRef.current = true;
    const initial = docRef.current;
    if (!container || !initial) return undefined;

    let observer: ResizeObserver | null = null;
    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      if (!docRef.current) return;
      void createMindMap(container, docRef.current, {
        insertText: { secondLevel: t('分支'), belowSecondLevel: t('子节点') },
      }).then((instance) => {
        if (cancelled || !docRef.current) {
          instance.destroy();
          return;
        }
        mapRef.current = instance;
        setMap(instance);
        setLayout(docRef.current.layout);
        setTheme(docRef.current.theme);
        setReady(true);

        instance.renderer.root?.active();

        observer = new ResizeObserver(() => {
          try {
            instance.resize();
          } catch {
            // 弹窗关闭过程中 observer 可能比实例晚一步回调。
          }
        });
        observer.observe(container);
      }).catch(() => {
        if (!cancelled) setReady(false);
      });
    });

    return () => {
      cancelled = true;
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
      setMap(null);
      setReady(false);
    };
  }, [open, container, t, initialDoc]);

  function changeLayout(next: string) {
    const current = mapRef.current;
    if (!current) return;
    current.setLayout(next);
    setLayout(next);
    window.requestAnimationFrame(() => {
      try {
        current.view.fit();
      } catch {
        // 实例已销毁。
      }
    });
  }

  function changeTheme(next: string) {
    const current = mapRef.current;
    if (!current) return;
    current.setTheme(next);
    setTheme(next);
  }

  function handleInsert() {
    const current = mapRef.current;
    if (!current) return;
    const doc = serializeMindMap(current.getData(true));
    docRef.current = doc;
    onInsert(doc, current.getSvgData({ paddingX: 24, paddingY: 24 }).svgHTML);
    onClose();
  }

  const editing = initialDoc !== null;

  return (
    <Modal
      open={open}
      title={editing ? t('编辑思维导图') : t('插入思维导图')}
      className="mindmap-modal"
      width="min(1360px, 96vw)"
      onClose={onClose}
      onInteractOutside={(event) => {
        const target = event.target as HTMLElement | null;
        // 下拉菜单与嵌套弹窗在 portal 里，对 Dialog 来说算 outside；别因此关掉导图弹窗。
        if (target?.closest?.('[data-floating-layer]')) event.preventDefault();
      }}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>{t('取消')}</Button>
          <Button type="button" variant="primary" disabled={!ready} onClick={handleInsert}>
            {editing ? t('保存') : t('插入')}
          </Button>
        </>
      }
    >
      <div className="mindmap-editor">
        <MindMapToolbar
          map={map}
          theme={theme}
          layout={layout}
          onThemeChange={changeTheme}
          onLayoutChange={changeLayout}
        />
        <div className="mindmap-stage">
          <div className="mindmap-preview">
            <div ref={setContainer} className="mindmap-canvas" />
          </div>
        </div>
        <p className="caption mindmap-hint">
          {t('双击节点重命名，拖拽节点可调整层级；Tab 新增子节点，Enter 新增同级节点。')}
        </p>
      </div>
    </Modal>
  );
}
