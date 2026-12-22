import MindMap from 'simple-mind-map';
import Drag from 'simple-mind-map/src/plugins/Drag.js';
import KeyboardNavigation from 'simple-mind-map/src/plugins/KeyboardNavigation.js';
import Search from 'simple-mind-map/src/plugins/Search.js';
import { localize } from './i18n';
import {
  normalizeTheme,
  parseMindMapDoc,
  sanitizeMindMapDoc,
  type MindMapDoc,
} from './mindmap';

// eslint-disable-next-line react-hooks/rules-of-hooks -- simple-mind-map 的插件注册 API，不是 React Hook
MindMap.usePlugin(Drag).usePlugin(KeyboardNavigation).usePlugin(Search);

/** 与云笺视觉一致的内置风格；只覆盖差异字段，其余继承 simple-mind-map 默认主题。 */
const APP_THEMES: Record<string, Record<string, unknown>> = {
  appBlue: {
    backgroundColor: '#ffffff',
    lineColor: '#0071e3',
    root: { fillColor: '#0071e3', color: '#ffffff', borderColor: 'transparent' },
    second: { fillColor: '#ffffff', borderColor: '#0071e3', color: '#1d1d1f' },
    node: { color: '#3a3a3c' },
  },
  appDark: {
    backgroundColor: '#1c1c1e',
    lineColor: '#0a84ff',
    root: { fillColor: '#0a84ff', color: '#ffffff', borderColor: 'transparent' },
    second: { fillColor: '#2c2c2e', borderColor: '#0a84ff', color: '#f5f5f7' },
    node: { color: '#d1d1d6' },
  },
  paper: {
    backgroundColor: '#fbf8f1',
    lineColor: '#b08968',
    root: { fillColor: '#b08968', color: '#ffffff', borderColor: 'transparent' },
    second: { fillColor: '#fffdf8', borderColor: '#b08968', color: '#4a3f35' },
    node: { color: '#6b5d4f' },
  },
};

Object.entries(APP_THEMES).forEach(([name, config]) => {
  MindMap.defineTheme(name, config);
});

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
    theme: normalizeTheme(doc.theme),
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

interface MountedState {
  items: MountedMap[];
  observer: ResizeObserver;
}

const mounts = new WeakMap<HTMLElement, MountedState>();

function destroyItem(item: MountedMap) {
  try {
    item.map.destroy();
  } catch {
    // 容器可能已被替换，销毁失败不影响页面。
  }
  item.placeholder.removeAttribute('data-mindmap-ready');
  item.placeholder.replaceChildren();
}

/** 销毁某个预览容器里挂载的全部导图实例。 */
export function destroyMindMaps(container: HTMLElement) {
  const mounted = mounts.get(container);
  if (!mounted) return;
  mounted.observer.disconnect();
  mounted.items.forEach(destroyItem);
  mounts.delete(container);
}

/**
 * 把渲染结果里的占位节点逐个挂载成 simple-mind-map。
 * 可重复调用：已挂载且仍留在容器里的占位节点保持实例不动，只补挂新增的占位节点。
 */
export function mountMindMaps(container: HTMLElement) {
  let state = mounts.get(container);
  if (!state) {
    const created: MountedState = { items: [], observer: null as unknown as ResizeObserver };
    created.observer = new ResizeObserver(() => {
      created.items.forEach(({ map }) => {
        try {
          map.resize();
        } catch {
          // 实例销毁与 observer 回调之间存在短暂竞态，忽略即可。
        }
      });
    });
    state = created;
  }

  const kept = state.items.filter((item) => {
    if (container.contains(item.placeholder) && item.placeholder.dataset.mindmapReady === '1') {
      return true;
    }
    state!.observer.unobserve(item.holder);
    destroyItem(item);
    return false;
  });
  state.items.length = 0;
  state.items.push(...kept);

  const placeholders = container.querySelectorAll<HTMLElement>(
    'div[data-mindmap]:not([data-mindmap-ready]):not([data-mindmap-invalid])',
  );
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
      state!.items.push({ map, holder, placeholder: node });
      state!.observer.observe(holder);
    } catch {
      node.textContent = localize('思维导图渲染失败');
      node.classList.add('md-mindmap-invalid');
      node.removeAttribute('data-mindmap');
    }
  });

  if (!state.items.length) {
    state.observer.disconnect();
    mounts.delete(container);
    return;
  }
  mounts.set(container, state);
}
