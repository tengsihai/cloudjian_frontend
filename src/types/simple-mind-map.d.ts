declare module 'simple-mind-map' {
  export interface MindMapNodeData {
    text?: string;
    expand?: boolean;
    richText?: boolean;
    uid?: string;
    [key: string]: unknown;
  }

  export interface MindMapNode {
    data: MindMapNodeData;
    children?: MindMapNode[];
  }

  export interface MindMapFullData {
    root: MindMapNode;
    layout?: string;
    theme?: {
      template?: string;
      config?: Record<string, unknown>;
    };
    view?: unknown;
  }

  export interface MindMapOptions {
    el: HTMLElement;
    data?: MindMapNode | null;
    layout?: string;
    theme?: string;
    themeConfig?: Record<string, unknown>;
    readonly?: boolean;
    fit?: boolean;
    fitPadding?: number;
    mousewheelAction?: 'move' | 'zoom';
    initRootNodePosition?: [string, string] | null;
    defaultInsertSecondLevelNodeText?: string;
    defaultInsertBelowSecondLevelNodeText?: string;
    customCheckEnableShortcut?: (event: KeyboardEvent) => boolean;
    [key: string]: unknown;
  }

  export interface MindMapNodeHandle {
    isRoot: boolean;
    layerIndex: number;
    parent: MindMapNodeHandle | null;
    children: MindMapNodeHandle[];
    active(): void;
    deactivate(): void;
    getData(prop?: string): any;
    getStyle(prop?: string): any;
    setData(data: Record<string, unknown>): void;
  }

  export interface MindMapView {
    fit(): void;
    enlarge(): void;
    narrow(): void;
    reset(): void;
    setScale(scale: number): void;
    scale: number;
  }

  export interface MindMapRenderer {
    root: MindMapNodeHandle;
    activeNodeList: MindMapNodeHandle[];
  }

  export interface MindMapSearch {
    search(text?: string): void;
    endSearch(): void;
    currentIndex: number;
    matchNodeList: unknown[];
  }

  export default class MindMap {
    constructor(options: MindMapOptions);
    static usePlugin(plugin: unknown, options?: Record<string, unknown>): typeof MindMap;
    static defineTheme(name: string, config?: Record<string, unknown>): Error | undefined;
    on(event: string, handler: (...args: any[]) => void): void;
    off(event: string, handler?: (...args: any[]) => void): void;
    emit(event: string, ...args: any[]): void;
    execCommand(name: string, ...args: any[]): void;
    getData(withConfig?: boolean): MindMapFullData;
    getSvgData(options?: { paddingX?: number; paddingY?: number }): { svgHTML: string };
    setData(data: MindMapNode): void;
    setLayout(layout: string): void;
    setTheme(theme: string): void;
    resize(): void;
    destroy(): void;
    view: MindMapView;
    renderer: MindMapRenderer;
    command: { history: unknown[]; activeHistoryIndex: number };
    search: MindMapSearch;
    opt: { readonly: boolean; [key: string]: unknown };
  }
}

declare module 'simple-mind-map/src/plugins/Drag.js' {
  const Drag: unknown;
  export default Drag;
}

declare module 'simple-mind-map/src/plugins/KeyboardNavigation.js' {
  const KeyboardNavigation: unknown;
  export default KeyboardNavigation;
}

declare module 'simple-mind-map/src/plugins/Search.js' {
  const Search: unknown;
  export default Search;
}

declare module 'simple-mind-map/src/svg/icons.js' {
  export interface NodeIconGroup {
    name: string;
    type: string;
    list: Array<{ name: string; icon: string }>;
  }
  export const nodeIconList: NodeIconGroup[];
}
