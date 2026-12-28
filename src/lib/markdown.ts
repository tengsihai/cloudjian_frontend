import {
  marked,
  Renderer,
  type RendererThis,
  type Token,
  type TokenizerThis,
  type Tokens,
  type TokensList,
} from 'marked';
import DOMPurify from 'dompurify';
import { parseImageSrc } from './imageSize';
import { localize } from './i18n';
import { fileIdFromEmbedSrc, IFRAME_ALLOW_POLICY, isAllowedIframeUrl, isHttpUrl } from './embeds';
import { useRealApi } from './config';
import { CALLOUT_META, calloutIconSvg, type CalloutType } from './callouts';
import { replaceEmojiShortcodes } from './emoji';
import hljs from 'highlight.js/lib/common';
import * as katex from 'katex';
import 'katex/contrib/mhchem';

// breaks: true —— 单个换行渲染为 <br>，与所见即所得里按行显示的编辑视图一致，
// 避免编辑时看到两行、切到预览后合并成一行。
marked.setOptions({ gfm: true, breaks: true });

/** 行内公式 $...$；不匹配货币符号与跨行片段。 */
const inlineMath = {
  name: 'inlineMath',
  level: 'inline' as const,
  start(src: string) {
    return src.indexOf('$');
  },
  tokenizer(src: string) {
    // 不用 lookbehind：Safari 16.0–16.3 不支持 (?<!...)，正则字面量会在加载时抛 SyntaxError。
    const match = /^\$(?![\s$])((?:\\.|[^$\n])*?(?:[^\s\\$]|\\[^\s\\]))\$(?!\$)/.exec(src);
    if (!match) return undefined;
    return { type: 'inlineMath', raw: match[0], text: match[1] };
  },
  renderer(token: { text: string }) {
    return katex.renderToString(token.text, { displayMode: false, throwOnError: false });
  },
};

/** 块级公式 $$...$$；fenced ```math 在 code renderer 里处理。 */
const blockMath = {
  name: 'blockMath',
  level: 'block' as const,
  start(src: string) {
    return src.indexOf('$$');
  },
  tokenizer(src: string) {
    const match = /^\$\$([\s\S]+?)\$\$(?:\n|$)/.exec(src);
    if (!match) return undefined;
    return { type: 'blockMath', raw: match[0], text: match[1] };
  },
  renderer(token: { text: string }) {
    return `<div class="md-math-block">${katex.renderToString(token.text, { displayMode: true, throwOnError: false })}</div>`;
  },
};

/** 提示块 > [!NOTE] 等；正文仍按 Markdown 解析。 */
const callout = {
  name: 'callout',
  level: 'block' as const,
  start(src: string) {
    // 只在行首识别提示块；marked 传入的 src 已去掉首字符，不能用 ^ 判断行首。
    const match = /\n {0,3}> ?\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.exec(src);
    return match ? match.index + 1 : undefined;
  },
  tokenizer(this: TokenizerThis, src: string) {
    const match =
      /^ {0,3}> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*([^\n]*)(?:\n {0,3}>[^\n]*)*(?:\n|$)/i.exec(
        src,
      );
    if (!match) return undefined;
    const lines = match[0].replace(/\n$/, '').split('\n');
    // 首行只承载类型标记与标题，正文从后续引用行开始。
    lines[0] = '';
    const body = lines
      .slice(1)
      .map((line) => line.replace(/^ {0,3}> ?/, ''))
      .join('\n');
    const title = match[2].trim();
    return {
      type: 'callout',
      raw: match[0],
      calloutType: match[1].toLowerCase() as CalloutType,
      titleTokens: title ? this.lexer.inlineTokens(title) : [],
      tokens: body.trim() ? this.lexer.blockTokens(body, []) : [],
    };
  },
  renderer(this: RendererThis, token: Tokens.Generic) {
    const type = token.calloutType as CalloutType;
    const meta = CALLOUT_META[type];
    const titleHtml =
      token.titleTokens?.length
        ? this.parser.parseInline(token.titleTokens)
        : escapeHtml(meta.label);
    const bodyHtml = this.parser.parse(token.tokens ?? []);
    return [
      `<div class="md-callout md-callout-${type}">`,
      `<div class="md-callout-title">${calloutIconSvg(type)}`,
      `<span class="md-callout-title-text">${titleHtml}</span></div>`,
      `<div class="md-callout-body">${bodyHtml}</div>`,
      '</div>',
    ].join('');
  },
};

/** 双链 [[标题]] / [[标题|显示]]；点击由页面容器委托处理。 */
const wikiLink = {
  name: 'wikiLink',
  level: 'inline' as const,
  start(src: string) {
    return src.indexOf('[[');
  },
  tokenizer(src: string) {
    const match = /^\[\[([^[\]\n]{1,300})\]\]/.exec(src);
    if (!match) return undefined;
    const [targetPart, ...labelParts] = match[1].split('|');
    const target = targetPart.split('#', 1)[0].trim();
    if (!target) return undefined;
    return {
      type: 'wikiLink',
      raw: match[0],
      target,
      label: labelParts.join('|').trim() || target,
    };
  },
  renderer(token: { target: string; label: string }) {
    return `<a class="wiki-link" href="#" data-wiki-target="${escapeHtml(token.target)}">${escapeHtml(replaceEmojiShortcodes(token.label))}</a>`;
  },
};

/** 文字高亮可选颜色；`yellow` 为默认色（不输出 data-mark-color）。 */
export const MARK_COLORS = [
  'yellow',
  'green',
  'blue',
  'purple',
  'red',
  'orange',
  'pink',
  'cyan',
  'teal',
  'lime',
  'indigo',
  'brown',
  'gray',
] as const;
export type MarkColor = (typeof MARK_COLORS)[number];
/** 颜色名正则片段，供预览与所见即所得共用，避免多处维护颜色列表。 */
export const MARK_COLOR_PATTERN = MARK_COLORS.join('|');

const HIGHLIGHT_MARK_RE = new RegExp(
  `^==(?!=)(?:\\{(${MARK_COLOR_PATTERN})\\})?((?:\\\\.|[^=\\n])+?)==(?!==)`,
);

/** 文字高亮 ==文字==（默认黄色）/ =={color}文字==；三连等号（Setext 标题下划线）不匹配。 */
const highlightMark = {
  name: 'highlightMark',
  level: 'inline' as const,
  start(src: string) {
    return src.indexOf('==');
  },
  tokenizer(this: TokenizerThis, src: string) {
    const match = HIGHLIGHT_MARK_RE.exec(src);
    if (!match) return undefined;
    const color = match[1] as MarkColor | undefined;
    return {
      type: 'highlightMark',
      raw: match[0],
      text: match[2],
      markColor: color && color !== 'yellow' ? color : undefined,
      tokens: this.lexer.inlineTokens(match[2]),
    };
  },
  renderer(this: RendererThis, token: Tokens.Generic) {
    const color = token.markColor as MarkColor | undefined;
    const attr = color ? ` data-mark-color="${color}"` : '';
    return `<mark${attr}>${this.parser.parseInline(token.tokens ?? [])}</mark>`;
  },
};

interface EmojiToken {
  type?: string;
  text?: string;
  autolink?: boolean;
  tokens?: unknown;
  titleTokens?: unknown;
  items?: unknown;
  header?: unknown;
  rows?: unknown;
}

/**
 * Emoji 短码只转换纯文本 token：代码、公式、HTML 与链接地址由各自 token 保护，自动链接保持原样。
 * 注意 token 上可能有同名的非数组字段（如表格单元格的 `header: boolean`），递归前必须判断数组。
 */
function convertEmojiShortcodes(tokens: unknown) {
  if (!Array.isArray(tokens)) return;
  for (const raw of tokens) {
    if (!raw || typeof raw !== 'object') continue;
    const token = raw as unknown as EmojiToken;
    if (token.type === 'text') {
      if (typeof token.text === 'string') token.text = replaceEmojiShortcodes(token.text);
      convertEmojiShortcodes(token.tokens);
      continue;
    }
    if (token.type === 'link' && token.autolink) continue;
    convertEmojiShortcodes(token.tokens);
    convertEmojiShortcodes(token.titleTokens);
    convertEmojiShortcodes(token.items);
    convertEmojiShortcodes(token.header);
    if (Array.isArray(token.rows)) for (const row of token.rows) convertEmojiShortcodes(row);
  }
}

marked.use({
  extensions: [inlineMath, blockMath, callout, wikiLink, highlightMark],
  hooks: {
    processAllTokens(tokens: Token[] | TokensList) {
      convertEmojiShortcodes(tokens);
      return tokens;
    },
  },
});

/**
 * highlight.js 的 markdown 语法把单词内的 `_`（如 snake_case）识别为斜体起始，
 * 且缺少闭合 `_` 时该模式会一直延伸到代码块末尾，导致后续行不再高亮。
 * 按 CommonMark 规则修补 `_` / `__` 强调分隔符：单词内部的下划线不参与强调，然后重新注册语法。
 */
function patchMarkdownGrammar() {
  const definition = hljs.getLanguage('markdown')?.rawDefinition?.();
  if (!definition) return;

  // highlight.js 编译正则时会丢弃 u 标志，需显式开启 unicodeRegex 才能使用 \p{L}。
  definition.unicodeRegex = true;

  type IgnoreCallback = (match: RegExpMatchArray, response: { ignoreMatch(): void }) => void;

  const patchVariants = (
    className: string,
    beginPattern: RegExp,
    begin: RegExp,
    end: RegExp,
    onBegin?: IgnoreCallback,
  ) => {
    const mode = definition.contains.find((item) => item.className === className);
    for (const variant of mode?.variants ?? []) {
      if (beginPattern.test(String(variant.begin))) {
        variant.begin = begin;
        variant.end = end;
        if (onBegin) variant['on:begin'] = onBegin;
      }
    }
  };

  // 不用 lookbehind：Safari 16.0–16.3 解析 (?<!...) 会直接抛 SyntaxError（整站白屏）。
  // 改为匹配 `_` 后在 on:begin 回调里检查前一个字符是否为 \p{L}/\p{N}/_。
  const ignoreAfterWordChar: IgnoreCallback = (match, response) => {
    const index = match.index ?? 0;
    if (index > 0 && match.input && /[\p{L}\p{N}_]$/u.test(match.input.slice(0, index))) {
      response.ignoreMatch();
    }
  };

  // 嵌套的 strong / emphasis 与顶层共用同一份 variants 引用，修补一处即可覆盖嵌套场景。
  patchVariants('emphasis', /_\(\?!/, /_(?![\s_])/u, /_(?![\p{L}\p{N}_])/u, ignoreAfterWordChar);
  patchVariants('strong', /_\{2\}/, /_{2}(?![\s_])/u, /_{2}(?![\p{L}\p{N}_])/u, ignoreAfterWordChar);

  hljs.registerLanguage('markdown', () => definition);
}

patchMarkdownGrammar();

const SVG_TAGS = [
  'svg',
  'g',
  'defs',
  'symbol',
  'use',
  'path',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'rect',
  'text',
  'tspan',
  'title',
  'desc',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
  'marker',
  'filter',
  'feGaussianBlur',
  'feOffset',
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feFuncA',
  'feFuncB',
  'feFuncG',
  'feFuncR',
  'feMerge',
  'feMergeNode',
  'feDropShadow',
];

const SVG_ATTRS = [
  'xmlns',
  'xmlns:xlink',
  'viewBox',
  'preserveAspectRatio',
  'x',
  'y',
  'width',
  'height',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'd',
  'points',
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'stroke-miterlimit',
  'opacity',
  'transform',
  'text-anchor',
  'dominant-baseline',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'word-spacing',
  'offset',
  'stop-color',
  'stop-opacity',
  'marker-start',
  'marker-mid',
  'marker-end',
  'clip-path',
  'clip-rule',
  'mask',
  'filter',
  'vector-effect',
  'class',
  'id',
  'role',
  'aria-label',
  'aria-hidden',
  'tabindex',
  'href',
  'xlink:href',
  'data-mindmap',
];

const SVG_SANITIZE_CONFIG = {
  ALLOWED_TAGS: SVG_TAGS,
  ALLOWED_ATTR: SVG_ATTRS,
};

const EMBED_TAGS = ['iframe', 'video', 'audio', 'source', 'track'];
const EMBED_ATTRS = [
  'src',
  'title',
  'width',
  'height',
  'allowfullscreen',
  'allow',
  'sandbox',
  'frameborder',
  'referrerpolicy',
  'loading',
  'controls',
  'preload',
  'playsinline',
  'loop',
  'muted',
  'autoplay',
  'poster',
  'kind',
  'srclang',
  'label',
  'default',
  'type',
  'class',
  'style',
  'data-file-id',
];

const MARKDOWN_SANITIZE_CONFIG = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'hr',
    'strong',
    'em',
    'u',
    'del',
    'mark',
    'sub',
    'sup',
    'code',
    'pre',
    'blockquote',
    'ul',
    'ol',
    'li',
    'a',
    'img',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'input',
    'span',
    'figure',
    'div',
    ...EMBED_TAGS,
    'math',
    'semantics',
    'annotation',
    'mrow',
    'mi',
    'mo',
    'mn',
    'ms',
    'mtext',
    'msup',
    'msub',
    'msubsup',
    'mfrac',
    'msqrt',
    'mroot',
    'munder',
    'mover',
    'munderover',
    'mtable',
    'mtr',
    'mtd',
    'mspace',
    'mstyle',
    'mpadded',
    'mphantom',
    'menclose',
    'mmultiscripts',
    'mprescripts',
    'none',
    'merror',
    ...SVG_TAGS,
  ],
  ALLOWED_ATTR: [
    'href',
    'src',
    'alt',
    'title',
    'target',
    'rel',
    'type',
    'checked',
    'disabled',
    'data-asset-id',
    'data-asset-src',
    'data-mindmap',
    'data-mark-color',
    ...EMBED_ATTRS,
    'style',
    'encoding',
    'mathvariant',
    'displaystyle',
    'scriptlevel',
    'stretchy',
    'fence',
    'separator',
    'lspace',
    'rspace',
    'accent',
    'accentunder',
    'columnalign',
    'rowspacing',
    'columnspacing',
    'columnlines',
    'rowlines',
    'frame',
    'framespacing',
    'equalrows',
    'equalcolumns',
    'linethickness',
    'movablelimits',
    'largeop',
    'symmetric',
    'minsize',
    'maxsize',
    'voffset',
    'depth',
    'lquote',
    'rquote',
    ...SVG_ATTRS,
  ],
  ADD_ATTR: ['target', 'rel'],
};

const STYLE_DIMENSION_RE =
  /^(?:0|-?(?:\d+(?:\.\d+)?|\.\d+)(?:em|ex|ch|px|pt|pc|rem|%))$/;
const STYLE_COLOR_RE =
  /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\(\s*[\d.%\s,/]+\)|transparent|currentcolor|[a-z]{3,20})$/i;
const STYLE_NUMBER_RE = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;

function isDimension(value: string): boolean {
  return STYLE_DIMENSION_RE.test(value);
}

function isColor(value: string): boolean {
  return STYLE_COLOR_RE.test(value);
}

function isBoundedOffset(value: string): boolean {
  if (value === '0') return true;
  const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(em|ex|ch|px|pt|pc|rem|%)$/.exec(value);
  if (!match) return false;
  const numeric = Math.abs(Number(match[1]));
  if (!Number.isFinite(numeric)) return false;
  const unit = match[2];
  if (unit === '%') return numeric <= 100;
  if (unit === 'px' || unit === 'pt' || unit === 'pc') return numeric <= 200;
  return numeric <= 5;
}

function isLineHeight(value: string): boolean {
  return STYLE_DIMENSION_RE.test(value) || STYLE_NUMBER_RE.test(value);
}

const STYLE_VALIDATORS: Record<string, (value: string) => boolean> = {
  color: isColor,
  'background-color': isColor,
  'border-color': isColor,
  'border-bottom-color': isColor,
  'border-left-color': isColor,
  'border-right-color': isColor,
  'border-top-color': isColor,
  width: isDimension,
  height: isDimension,
  'min-width': isDimension,
  'min-height': isDimension,
  'max-width': isDimension,
  'max-height': isDimension,
  'margin-top': isDimension,
  'margin-right': isDimension,
  'margin-bottom': isDimension,
  'margin-left': isDimension,
  'padding-top': isDimension,
  'padding-right': isDimension,
  'padding-bottom': isDimension,
  'padding-left': isDimension,
  'border-width': isDimension,
  'border-bottom-width': isDimension,
  'border-left-width': isDimension,
  'border-right-width': isDimension,
  'border-top-width': isDimension,
  'font-size': isDimension,
  'letter-spacing': isDimension,
  top: isBoundedOffset,
  bottom: isBoundedOffset,
  left: isBoundedOffset,
  right: isBoundedOffset,
  'line-height': isLineHeight,
  'vertical-align': (value) =>
    isDimension(value) ||
    /^(?:baseline|sub|super|text-top|text-bottom|middle|top|bottom)$/i.test(value),
  'font-weight': (value) => /^(?:normal|bold|bolder|lighter|[1-9]00)$/i.test(value),
  'font-style': (value) => /^(?:normal|italic|oblique)$/i.test(value),
  'text-align': (value) => /^(?:left|right|center|justify|start|end)$/i.test(value),
  'text-decoration': (value) => /^(?:none|underline|overline|line-through)$/i.test(value),
  'text-decoration-line': (value) => /^(?:none|underline|overline|line-through)$/i.test(value),
  'white-space': (value) => /^(?:normal|nowrap|pre|pre-wrap|pre-line|break-spaces)$/i.test(value),
  'word-break': (value) => /^(?:normal|break-all|keep-all)$/i.test(value),
  'overflow-wrap': (value) => /^(?:normal|break-word|anywhere)$/i.test(value),
  position: (value) => value.toLowerCase() === 'relative',
};

const STYLE_DECLARATION_LIMIT = 32;
const STYLE_VALUE_LENGTH_LIMIT = 200;

/**
 * 只保留排版所需的 CSS 声明；移除 position:fixed/absolute、z-index、url()、
 * transform/filter、动画等可用于覆盖应用 UI 或外链跟踪的属性。KaTeX 的
 * 排版内联样式（top/height/vertical-align/margin/border/color）在此白名单内。
 */
export function sanitizeInlineStyle(style: string): string {
  const declarations: string[] = [];
  const seen = new Set<string>();
  for (const rawDeclaration of style.split(';')) {
    if (declarations.length >= STYLE_DECLARATION_LIMIT) break;
    const colon = rawDeclaration.indexOf(':');
    if (colon <= 0) continue;
    const property = rawDeclaration.slice(0, colon).trim().toLowerCase();
    if (!property || seen.has(property)) continue;
    const value = rawDeclaration.slice(colon + 1).trim();
    if (!value || value.length > STYLE_VALUE_LENGTH_LIMIT) continue;
    if (/[\\]|!(?:\s*)important|(?:url|expression|var|attr|env|calc|javascript)\s*\(/i.test(value)) {
      continue;
    }
    const validator = STYLE_VALIDATORS[property];
    if (!validator || !validator(value)) continue;
    declarations.push(`${property}: ${value}`);
    seen.add(property);
  }
  return declarations.join('; ');
}

const SAFE_IMAGE_DATA_URI_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;

function dropNode(node: Element) {
  node.parentNode?.removeChild(node);
}

/** 媒体/iframe 嵌入的统一安全处理：限制地址协议、为 iframe 加沙箱并延迟加载附件地址。 */
function sanitizeEmbedNode(node: Element, tag: string): boolean {
  if (tag === 'iframe') {
    const src = (node.getAttribute('src') ?? '').trim();
    if (!isAllowedIframeUrl(src)) {
      dropNode(node);
      return true;
    }
    let sameOrigin: boolean;
    try {
      sameOrigin =
        typeof window !== 'undefined' &&
        new URL(src, window.location.href).origin === window.location.origin;
    } catch {
      dropNode(node);
      return true;
    }
    const tokens = [
      'allow-scripts',
      'allow-presentation',
      'allow-popups',
      'allow-popups-to-escape-sandbox',
      'allow-forms',
    ];
    // 同源 iframe 不授予 allow-same-origin，避免沙箱内脚本逃逸到应用上下文。
    if (!sameOrigin) tokens.push('allow-same-origin');
    node.setAttribute('sandbox', tokens.join(' '));
    node.setAttribute('loading', 'lazy');
    node.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    node.setAttribute('frameborder', '0');
    // 无论正文里写了什么 allow（如 camera/microphone/geolocation），都覆盖为固定白名单。
    node.setAttribute('allow', IFRAME_ALLOW_POLICY);
    if (!node.getAttribute('width')) node.setAttribute('width', '640');
    if (!node.getAttribute('height')) node.setAttribute('height', '360');
    node.setAttribute('allowfullscreen', '');
    return true;
  }

  if (tag === 'video' || tag === 'audio' || tag === 'source') {
    const src = node.getAttribute('src');
    if (src !== null) {
      const fileId = fileIdFromEmbedSrc(src);
      if (fileId) {
        // 不在 HTML 注入阶段请求 /files/{id}，由 hydrateFileMedia 换取短期播放地址。
        node.setAttribute('data-file-id', fileId);
        node.removeAttribute('src');
      } else if (!isHttpUrl(src)) {
        node.removeAttribute('src');
      }
    }
    if (tag === 'video' || tag === 'audio') {
      if (!node.hasAttribute('controls')) node.setAttribute('controls', '');
      if (!node.getAttribute('preload')) node.setAttribute('preload', 'metadata');
      if (tag === 'video' && !node.hasAttribute('playsinline')) node.setAttribute('playsinline', '');
    }
    const poster = node.getAttribute('poster');
    if (poster && !isHttpUrl(poster)) node.removeAttribute('poster');
    return true;
  }
  return false;
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  const tag = (node.tagName || '').toLowerCase();
  const style = node.getAttribute('style');
  if (style !== null) {
    const sanitized = sanitizeInlineStyle(style);
    if (sanitized) node.setAttribute('style', sanitized);
    else node.removeAttribute('style');
  }
  if (tag === 'a') {
    const target = (node.getAttribute('target') ?? '').trim().toLowerCase();
    if (target === '_blank') {
      const tokens = (node.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean);
      if (!tokens.some((token) => token.toLowerCase() === 'noopener')) tokens.push('noopener');
      node.setAttribute('rel', tokens.join(' '));
    }
  }
  if (tag === 'img') {
    const src = (node.getAttribute('src') ?? '').trim();
    if (/^data:/i.test(src) && !SAFE_IMAGE_DATA_URI_RE.test(src)) {
      node.removeAttribute('src');
    }
  }
  if (tag === 'mark') {
    const color = (node.getAttribute('data-mark-color') ?? '').trim().toLowerCase();
    if (!color || color === 'yellow' || !(MARK_COLORS as readonly string[]).includes(color)) {
      node.removeAttribute('data-mark-color');
    } else if (color !== node.getAttribute('data-mark-color')) {
      node.setAttribute('data-mark-color', color);
    }
  }
  if (sanitizeEmbedNode(node, tag)) return;
  if (!(node instanceof SVGElement)) return;

  const href = node.getAttribute('href') ?? node.getAttribute('xlink:href');
  if (href && !href.startsWith('#')) {
    node.removeAttribute('href');
    node.removeAttribute('xlink:href');
  }

  for (const name of ['fill', 'stroke', 'filter', 'clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end']) {
    const value = node.getAttribute(name);
    if (value && /^url\(/i.test(value) && !/^url\(\s*['"]?#/i.test(value)) {
      node.removeAttribute(name);
    }
  }
});

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const svgRenderer = new Renderer();
svgRenderer.code = ({ text, lang }) => {
  const fullLanguage = (lang ?? '').trim();
  const language = fullLanguage.match(/^[^\s]+/)?.[0] ?? '';
  const normalizedLanguage = language.toLowerCase();

  if (normalizedLanguage === 'mindmap') {
    return [
      '<figure class="md-mindmap">',
      `<pre><code class="language-mindmap">${escapeHtml(text)}</code></pre>`,
      `<div class="md-mindmap-preview" role="img" aria-label="思维导图" data-mindmap="${escapeHtml(encodeURIComponent(text))}"></div>`,
      '</figure>',
    ].join('');
  }

  if (['math', 'latex', 'tex'].includes(normalizedLanguage)) {
    return [
      '<div class="md-math-block">',
      katex.renderToString(text, { displayMode: true, throwOnError: false }),
      '</div>',
    ].join('');
  }

  if (normalizedLanguage === 'mermaid') {
    return [
      '<figure class="md-mermaid-figure">',
      `<div class="md-mermaid" role="img" aria-label="Mermaid 图表" data-mermaid="${escapeHtml(encodeURIComponent(text))}"></div>`,
      '</figure>',
    ].join('');
  }

  if (normalizedLanguage === 'svg' || normalizedLanguage === 'image/svg+xml') {
    const isMindmap = /data-mindmap="/i.test(text);
    const sanitized = DOMPurify.sanitize(text, SVG_SANITIZE_CONFIG);
    const emptyLabel = escapeHtml(localize('SVG 内容无效或不包含可渲染图形'));
    if (isMindmap) {
      return [
        '<figure class="md-svg md-mindmap-svg">',
        `<div class="md-svg-preview" role="img" aria-label="思维导图" data-empty-label="${emptyLabel}">${sanitized}</div>`,
        '</figure>',
      ].join('');
    }
    return [
      '<figure class="md-svg">',
      `<pre><code class="language-svg">${escapeHtml(text)}</code></pre>`,
      `<div class="md-svg-preview" role="img" aria-label="SVG 预览" data-empty-label="${emptyLabel}">${sanitized}</div>`,
      '</figure>',
    ].join('');
  }

  const languageName = language ? escapeHtml(language) : '';
  // 与源码视图同口径：按围栏语言高亮关键字；未识别语言按纯文本输出
  if (normalizedLanguage && hljs.getLanguage(normalizedLanguage)) {
    const highlighted = hljs.highlight(text, { language: normalizedLanguage, ignoreIllegals: true }).value;
    return `<pre><code class="hljs language-${languageName}">${highlighted}</code></pre>`;
  }
  const languageClass = languageName ? ` class="language-${languageName}"` : '';
  return `<pre><code${languageClass}>${escapeHtml(text)}</code></pre>`;
};

svgRenderer.image = ({ href, title, text }) => {
  const { src, width } = parseImageSrc(href ?? '');
  const alt = escapeHtml(text ?? title ?? '');
  const label = `${width ? ` width="${width}"` : ''}${title ? ` title="${escapeHtml(title)}"` : ''}`;

  if (!useRealApi) {
    const assetId = src.match(/\/assets\/(?:public|private)\/[^/]+\/([0-9A-HJKMNP-TV-Z]{26})\//i)?.[1];
    if (assetId) {
      return `<img src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt="${alt}" data-asset-id="${escapeHtml(assetId)}" data-asset-src="${escapeHtml(src)}"${label} />`;
    }
  }

  return `<img src="${escapeHtml(src)}" alt="${alt}"${label} />`;
};

// 任务列表复选框统一带 md-task-checkbox 类，便于预览按渲染顺序定位对应任务行。
svgRenderer.checkbox = ({ checked }) =>
  `<input class="md-task-checkbox"${checked ? ' checked=""' : ''} disabled="" type="checkbox"> `;

// 有编辑权限的预览使用：去掉 disabled 允许点击勾选，其余渲染口径与 svgRenderer 一致。
const interactiveTaskRenderer = new Renderer();
Object.assign(interactiveTaskRenderer, svgRenderer);
interactiveTaskRenderer.checkbox = ({ checked }) =>
  `<input class="md-task-checkbox"${checked ? ' checked=""' : ''} type="checkbox"> `;

export function sanitizeSvg(source: string) {
  return DOMPurify.sanitize(source, SVG_SANITIZE_CONFIG);
}

/** 所见即所得里渲染单独的 iframe / video / audio 嵌入式 HTML 时使用。 */
export function sanitizeEmbedHtml(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: EMBED_TAGS,
    ALLOWED_ATTR: EMBED_ATTRS,
  });
}

/** 所见即所得里渲染内联 HTML 时使用：只放行常见排版标签与安全属性。 */
export function sanitizeInlineHtml(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'a', 'b', 'strong', 'i', 'em', 'u', 's', 'del', 'mark', 'sub', 'sup',
      'kbd', 'code', 'br', 'span', 'small', 'abbr', 'cite', 'q',
    ],
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel', 'class', 'style', 'aria-label', 'data-mark-color'],
  });
}

const FENCE_OPEN_RE = /^[ \t]*(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;
const THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}$/;

function leadingSpaces(line: string) {
  return /^ */.exec(line)?.[0].length ?? 0;
}

/**
 * 嵌套列表缩进归一化：GFM 要求子列表缩进到父项内容列（`1. ` 后需 3 个空格），
 * 但编辑器里 2 空格缩进更常见；渲染前把「比父项缩进更深但未到父项内容列」的列表项
 * 补齐到父项内容列，使预览 / 分屏 / 公开分享页与所见即所得的缩进层级一致。
 * 与父项同缩进的条目保持同级；围栏代码块内不处理。
 */
export function normalizeListIndent(source: string) {
  const lines = source.split('\n');
  const result: string[] = [];
  const stack: Array<{ indent: number; contentCol: number }> = [];
  let fence: { char: string; len: number } | null = null;
  for (const line of lines) {
    if (fence) {
      result.push(line);
      const close = FENCE_CLOSE_RE.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len) fence = null;
      continue;
    }
    const fenceOpen = FENCE_OPEN_RE.exec(line);
    if (fenceOpen) {
      fence = { char: fenceOpen[1][0], len: fenceOpen[1].length };
      const indent = leadingSpaces(line);
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      result.push(line);
      continue;
    }
    if (line.trim() === '') {
      result.push(line);
      continue;
    }
    const indent = leadingSpaces(line);
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    // 顶层缩进 ≥4 空格是缩进代码块，不改写其中的列表样式文本。
    if (THEMATIC_BREAK_RE.test(line) || (!stack.length && indent >= 4)) {
      result.push(line);
      continue;
    }
    const item = /^( *)(\d{1,9}[.)]|[-*+])(?:([ \t]+)(.*))?$/.exec(line);
    if (!item) {
      result.push(line);
      continue;
    }
    const markerLen = item[2].length;
    const gapRaw = item[3]?.length ?? 0;
    const gap = gapRaw >= 1 && gapRaw <= 4 ? gapRaw : 1;
    const parent = stack[stack.length - 1];
    const outIndent =
      parent && indent > parent.indent && indent < parent.contentCol ? parent.contentCol : indent;
    stack.push({ indent, contentCol: outIndent + markerLen + gap });
    result.push(outIndent === indent ? line : `${' '.repeat(outIndent)}${line.slice(indent)}`);
  }
  return result.join('\n');
}

export interface RenderMarkdownOptions {
  /** 任务列表复选框可点击：不输出 disabled，由调用方监听 change 并写回正文。 */
  interactiveTasks?: boolean;
}

export function renderMarkdown(source: string, options: RenderMarkdownOptions = {}) {
  const renderer = options.interactiveTasks ? interactiveTaskRenderer : svgRenderer;
  const raw = marked.parse(normalizeListIndent(source ?? ''), { async: false, renderer });
  return DOMPurify.sanitize(raw, MARKDOWN_SANITIZE_CONFIG);
}

export interface OutlineHeading {
  level: number;
  text: string;
  /** 标题起始行号（1-based），用于在编辑器中定位。 */
  line: number;
}

interface OutlineToken {
  type?: string;
  depth?: number;
  text?: string;
  raw?: string;
  label?: string;
  tokens?: unknown;
}

function decodeHtmlEntities(text: string): string {
  if (!text.includes('&')) return text;
  const decoder = document.createElement('textarea');
  decoder.innerHTML = text;
  return decoder.value;
}

/** 标题 token 内是否包含图片（含嵌套在链接、强调或内联 HTML 中的图片）。 */
function containsImageToken(tokens: unknown): boolean {
  if (!Array.isArray(tokens)) return false;
  for (const raw of tokens) {
    if (!raw || typeof raw !== 'object') continue;
    const token = raw as OutlineToken;
    if (token.type === 'image') return true;
    if (token.type === 'html' && /<img\b/i.test(token.text ?? token.raw ?? '')) return true;
    if (containsImageToken(token.tokens)) return true;
  }
  return false;
}

/** 提取标题 token 的行内纯文本：去掉强调 / 链接 / 双链等标记与图片，保留代码、公式与 Emoji 文本。 */
function plainInlineText(tokens: unknown): string {
  if (!Array.isArray(tokens)) return '';
  let result = '';
  for (const raw of tokens) {
    if (!raw || typeof raw !== 'object') continue;
    const token = raw as OutlineToken;
    if (token.type === 'inlineMath') {
      result += token.text ?? '';
      continue;
    }
    if (token.type === 'wikiLink') {
      result += token.label ?? token.text ?? '';
      continue;
    }
    if (token.type === 'image') {
      // 图片不进入大纲。
      continue;
    }
    if (token.type === 'html') {
      result += decodeHtmlEntities((token.text ?? token.raw ?? '').replace(/<[^>]*>/g, ''));
      continue;
    }
    if (token.type === 'br') {
      result += ' ';
      continue;
    }
    if (Array.isArray(token.tokens)) {
      result += plainInlineText(token.tokens);
      continue;
    }
    if (typeof token.text === 'string') {
      const text = decodeHtmlEntities(token.text);
      result += token.type === 'codespan' ? text : replaceEmojiShortcodes(text);
      continue;
    }
    if (typeof token.raw === 'string') result += decodeHtmlEntities(token.raw);
  }
  return result;
}

/**
 * 提取正文顶层标题供笔记大纲使用。
 * 与预览渲染共用 marked 词法分析，自动跳过代码块、块级公式与嵌套在引用 / 列表内的标题。
 */
export function extractOutlineHeadings(source: string): OutlineHeading[] {
  const normalized = (source ?? '').replace(/\r\n?/g, '\n');
  if (!normalized) return [];
  const tokens = marked.lexer(normalized) as unknown as OutlineToken[];
  const headings: OutlineHeading[] = [];
  let line = 1;
  for (const token of tokens) {
    if (token.type === 'heading') {
      const rawText = token.text ?? '';
      const text = plainInlineText(token.tokens)
        .replace(/\s+/g, ' ')
        .trim();
      // 仅含图片的标题（如图片行紧跟 --- 被解析为 Setext 标题）不生成大纲项。
      const hasImage =
        containsImageToken(token.tokens) || /!\[(?:\\.|[^\]\\])*\]\(|<img\b/i.test(rawText);
      if (text || !hasImage) {
        headings.push({
          level: Math.min(6, Math.max(1, token.depth ?? 1)),
          text: text || rawText.trim(),
          line,
        });
      }
    }
    const raw = token.raw ?? '';
    for (let index = 0; index < raw.length; index += 1) {
      if (raw.charCodeAt(index) === 10) line += 1;
    }
  }
  return headings;
}
