import MindMap from 'simple-mind-map';
import Drag from 'simple-mind-map/src/plugins/Drag.js';
import { localize } from './i18n';
import {
  parseMindMapDoc,
  sanitizeMindMapDoc,
  type MindMapDoc,
} from './mindmap';

MindMap.usePlugin(Drag);

interface CreateMindMapOptions {
  readonly?: boolean;
  insertText?: {
    secondLevel: string;
    belowSecondLevel: string;
  };
}

export function createMindMap(el: HTMLElement, doc: MindMapDoc, options: CreateMindMapOptions = {}) {
  const readonly = options.readonly ?? false;
  return new MindMap({
    el,
    data: doc.root,
    layout: doc.layout,
    theme: doc.theme,
    readonly,
    fit: true,
    fitPadding: 28,
    mousewheelAction: 'move',
    defaultInsertSecondLevelNodeText: options.insertText?.secondLevel,
    defaultInsertBelowSecondLevelNodeText: options.insertText?.belowSecondLevel,
    // 只读预览不响应任何快捷键，避免在编辑器里悬停导图时误改预览实例。
    customCheckEnableShortcut: readonly ? () => false : undefined,
  });
}

interface MountedMap {
  map: MindMap;
  holder: HTMLElement;
  placeholder: HTMLElement;
}

const mounts = new WeakMap<HTMLElement, { items: MountedMap[]; observer: ResizeObserver }>();

/** 销毁某个预览容器里挂载的全部导图实例。 */
export function destroyMindMaps(container: HTMLElement) {
  const mounted = mounts.get(container);
  if (!mounted) return;
  mounted.observer.disconnect();
  mounted.items.forEach(({ map, placeholder }) => {
    try {
      map.destroy();
    } catch {
      // 容器可能已被 React 替换，销毁失败不影响页面。
    }
    // 清掉就绪标记，下一次 mountMindMaps 才会重新挂载同一个占位节点。
    placeholder.removeAttribute('data-mindmap-ready');
    placeholder.replaceChildren();
  });
  mounts.delete(container);
}

/** 把渲染结果里的占位节点逐个挂载成 simple-mind-map。 */
export function mountMindMaps(container: HTMLElement) {
  destroyMindMaps(container);
  const placeholders = container.querySelectorAll<HTMLElement>('[data-mindmap]:not([data-mindmap-ready])');
  if (!placeholders.length) return;

  const items: MountedMap[] = [];
  const observer = new ResizeObserver(() => {
    items.forEach(({ map }) => {
      try {
        map.resize();
      } catch {
        // 实例销毁与 observer 回调之间存在短暂竞态，忽略即可。
      }
    });
  });

  placeholders.forEach((node) => {
    const source = node.dataset.mindmap ? decodeURIComponent(node.dataset.mindmap) : '';
    const parsed = parseMindMapDoc(source);
    if (!parsed) {
      node.textContent = localize('思维导图数据无效');
      node.classList.add('md-mindmap-invalid');
      node.removeAttribute('data-mindmap');
      return;
    }
    const holder = document.createElement('div');
    holder.className = 'md-mindmap-canvas';
    node.replaceChildren(holder);
    try {
      const map = createMindMap(holder, sanitizeMindMapDoc(parsed), { readonly: true });
      node.dataset.mindmapReady = '1';
      items.push({ map, holder, placeholder: node });
      observer.observe(holder);
    } catch {
      node.textContent = localize('思维导图渲染失败');
      node.classList.add('md-mindmap-invalid');
      node.removeAttribute('data-mindmap');
    }
  });

  if (!items.length) {
    observer.disconnect();
    return;
  }
  mounts.set(container, { items, observer });
}
