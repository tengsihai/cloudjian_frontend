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
  }

  export interface MindMapView {
    fit(): void;
    enlarge(): void;
    narrow(): void;
    reset(): void;
  }

  export interface MindMapRenderer {
    root: MindMapNodeHandle;
    activeNodeList: MindMapNodeHandle[];
  }

  export default class MindMap {
    constructor(options: MindMapOptions);
    static usePlugin(plugin: unknown, options?: Record<string, unknown>): typeof MindMap;
    on(event: string, handler: (...args: any[]) => void): void;
    off(event: string, handler?: (...args: any[]) => void): void;
    emit(event: string, ...args: any[]): void;
    execCommand(name: string, ...args: any[]): void;
    getData(withConfig?: boolean): MindMapFullData;
    setData(data: MindMapNode): void;
    setLayout(layout: string): void;
    resize(): void;
    destroy(): void;
    view: MindMapView;
    renderer: MindMapRenderer;
    opt: { readonly: boolean; [key: string]: unknown };
  }
}

declare module 'simple-mind-map/src/plugins/Drag.js' {
  const Drag: unknown;
  export default Drag;
}
