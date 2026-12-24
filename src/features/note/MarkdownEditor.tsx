import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type RefObject,
} from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { TableStyle, TableTheme, markdownTables } from 'codemirror-markdown-tables';
import { localizeTableLabel } from '../../lib/tableLocale';
import { findHighlight } from '../../lib/findHighlight';
import { languages } from '@codemirror/language-data';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { EditorView } from '@codemirror/view';
import { livePreview, type LivePreviewHandlers } from '../../lib/livePreview';
import type { UiLang } from '../../lib/types';

export type ViewMode = 'wysiwyg' | 'split' | 'code' | 'preview';

export interface MarkdownEditorApi {
  /** 滚动编辑区到指定文档位置；编辑器尚未挂载时为空操作。 */
  scrollToPosition(pos: number, y?: 'center' | 'start'): void;
}

/** 表格编辑组件沿用应用主题变量，避免默认配色和明暗主题脱节。 */
const tableTheme = TableTheme.light.with({
  '--tbl-theme-row-background': 'var(--surface)',
  '--tbl-theme-header-row-background': 'var(--hover)',
  '--tbl-theme-even-row-background': 'var(--surface)',
  '--tbl-theme-odd-row-background': 'var(--surface)',
  '--tbl-theme-text-color': 'var(--ink-1)',
  '--tbl-theme-border-color': 'var(--subtle)',
  '--tbl-theme-border-hover-color': 'var(--ink-3)',
  '--tbl-theme-border-active-color': 'var(--accent)',
  '--tbl-theme-outline-color': 'var(--accent)',
  '--tbl-theme-menu-background': 'var(--surface)',
  '--tbl-theme-menu-text-color': 'var(--ink-1)',
  '--tbl-theme-menu-border-color': 'var(--subtle)',
  '--tbl-theme-menu-hover-background': 'var(--hover)',
  '--tbl-theme-menu-hover-text-color': 'var(--ink-1)',
});

/** 表格与菜单沿用应用的字体和字号，避免默认 system-ui 与正文脱节。 */
const tableStyle = TableStyle.default.with({
  '--tbl-style-font-family': 'var(--font)',
  '--tbl-style-font-size': '13px',
  '--tbl-style-menu-font-family': 'var(--font)',
  '--tbl-style-menu-font-size': '13px',
  '--tbl-style-default-header-alignment': 'left',
});

const editorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--ink-1)',
    fontSize: '13px',
    fontFamily: 'var(--mono)',
  },
  '.cm-content': { padding: '18px 20px', caretColor: 'var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface)',
    color: 'var(--ink-3)',
    borderRight: '1px solid var(--subtle)',
  },
  // 当前行底色必须半透明：选区层在内容层下方（z-index: -1），不透明底色会把选中高亮整个盖住
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--hover) 40%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--hover) 40%, transparent)' },
  '.cm-scroller': { lineHeight: '1.75' },
  '&.cm-focused': { outline: 'none' },
});

/** 代码块/内联代码的语法高亮：颜色走主题变量，明暗两套自动切换，避免默认浅色配色在暗色下看不清。 */
const codeHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.self], color: 'var(--info)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--success)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--warning)' },
  { tag: t.comment, color: 'var(--ink-3)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: 'var(--accent)' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--warning)' },
  { tag: [t.tagName, t.invalid], color: 'var(--danger)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--info)' },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: 'var(--ink-2)' },
  { tag: t.link, color: 'var(--info)', textDecoration: 'underline' },
]);

// CodeMirror 配置里这些扩展对象必须保持引用稳定：@uiw/react-codemirror 会在
// extensions / basicSetup / onChange 引用变化时 dispatch reconfigure，逐字重建
// 整个编辑器配置（语法树、表格、所见即所得插件），输入会明显卡顿。
const markdownExtension = markdown({ codeLanguages: languages, base: markdownLanguage });
const highlightExtension = syntaxHighlighting(codeHighlight);
const findHighlightExtension = findHighlight();
const tablesExtension = markdownTables({ theme: tableTheme, style: tableStyle });
const lineWrappingExtension = EditorView.lineWrapping;

/**
 * CodeMirror 编辑器本体。单独拆成懒加载模块，让默认预览路径不用下载 / 解析
 * CodeMirror 及编辑器扩展；手写编辑相关依赖（工具栏、查找浮窗）也在同一懒加载链路。
 */
export function MarkdownEditor({
  value,
  mode,
  viewRef,
  apiRef,
  livePreviewHandlers,
  uiLang,
  onChange,
}: {
  value: string;
  mode: ViewMode;
  viewRef: RefObject<EditorView | null>;
  apiRef: RefObject<MarkdownEditorApi | null>;
  livePreviewHandlers: LivePreviewHandlers;
  uiLang: UiLang;
  onChange: (value: string) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const livePreviewExtension = useMemo(
    () => livePreview(livePreviewHandlers),
    [livePreviewHandlers],
  );
  const extensions = useMemo(
    () => [
      findHighlightExtension,
      markdownExtension,
      highlightExtension,
      lineWrappingExtension,
      editorTheme,
      // 只有所见即所得使用可交互表格；分屏左侧与代码模式都必须保持 Markdown 源码。
      ...(mode === 'wysiwyg' ? [tablesExtension, livePreviewExtension] : []),
    ],
    [livePreviewExtension, mode],
  );
  const basicSetup = useMemo(
    () => ({
      lineNumbers: mode !== 'wysiwyg',
      foldGutter: false,
      autocompletion: false,
      highlightActiveLine: true,
      bracketMatching: true,
      closeBrackets: true,
      // 正文搜索由自定义浮窗接管，禁用 CodeMirror 自带的 Mod-F 面板。
      searchKeymap: false,
    }),
    [mode],
  );

  const handleCreateEditor = useCallback(
    (view: EditorView) => {
      viewRef.current = view;
    },
    [viewRef],
  );

  useEffect(() => {
    apiRef.current = {
      scrollToPosition(pos, y = 'center') {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({ effects: EditorView.scrollIntoView(pos, { y }) });
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, viewRef]);

  // codemirror-markdown-tables 的菜单文案写死为英文，渲染后按当前界面语言替换。
  useEffect(() => {
    const root = wrapRef.current;
    if (!root) return undefined;
    const localize = () => {
      root.querySelectorAll<HTMLElement>('.tbl-menu-item-text').forEach((node) => {
        const next = localizeTableLabel(node.textContent ?? '', uiLang);
        // 只改文本节点，保留 Svelte 的注释锚点，避免它后续更新时丢失引用。
        const textNode = Array.from(node.childNodes).find(
          (child) => child.nodeType === Node.TEXT_NODE,
        );
        if (next && textNode && textNode.textContent !== next) textNode.textContent = next;
      });
    };
    localize();
    const observer = new MutationObserver(localize);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [uiLang, mode]);

  return (
    <div ref={wrapRef} className={`md-cm${mode === 'wysiwyg' ? ' wysiwyg' : ''}`}>
      <CodeMirror
        value={value}
        height="100%"
        theme="none"
        basicSetup={basicSetup}
        extensions={extensions}
        onCreateEditor={handleCreateEditor}
        onChange={onChange}
      />
    </div>
  );
}
