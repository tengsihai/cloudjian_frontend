/**
 * Obsidian 风格提示块（callout）语法定义，供预览渲染与所见即所得共用。
 *
 *   > [!NOTE]
 *   > 补充背景、需要知道的信息
 *
 * 支持 NOTE / TIP / IMPORTANT / WARNING / CAUTION 五种类型，类型名不区分大小写；
 * 可选在类型标记后写自定义标题：> [!WARNING] 危险操作。
 */

export const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

type IconNode = ReadonlyArray<readonly [string, Record<string, string>]>;

export interface CalloutMeta {
  label: string;
  icon: IconNode;
}

export const CALLOUT_META: Record<CalloutType, CalloutMeta> = {
  note: {
    label: 'Note',
    icon: [
      ['circle', { cx: '12', cy: '12', r: '10' }],
      ['path', { d: 'M12 16v-4' }],
      ['path', { d: 'M12 8h.01' }],
    ],
  },
  tip: {
    label: 'Tip',
    icon: [
      [
        'path',
        {
          d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5',
        },
      ],
      ['path', { d: 'M9 18h6' }],
      ['path', { d: 'M10 22h4' }],
    ],
  },
  important: {
    label: 'Important',
    icon: [
      [
        'path',
        {
          d: 'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
        },
      ],
      ['path', { d: 'M12 15h.01' }],
      ['path', { d: 'M12 7v4' }],
    ],
  },
  warning: {
    label: 'Warning',
    icon: [
      [
        'path',
        {
          d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
        },
      ],
      ['path', { d: 'M12 9v4' }],
      ['path', { d: 'M12 17h.01' }],
    ],
  },
  caution: {
    label: 'Caution',
    icon: [
      ['path', { d: 'M12 16h.01' }],
      ['path', { d: 'M12 8v4' }],
      [
        'path',
        {
          d: 'M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z',
        },
      ],
    ],
  },
};

/** 匹配提示块首行 `> [!TYPE] 标题`，返回各段位置供编辑视图隐藏标记。 */
const CALLOUT_HEADER_RE =
  /^([ \t]{0,3}>\s?)(\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\])([ \t]*)(.*)$/i;

export interface ParsedCalloutHeader {
  type: CalloutType;
  title: string;
  /** 从行首到标题文本前的长度（含 `>`、类型标记与尾随空白）。 */
  prefixLength: number;
}

export function parseCalloutHeader(text: string): ParsedCalloutHeader | null {
  const match = CALLOUT_HEADER_RE.exec(text);
  if (!match) return null;
  return {
    type: match[3].toLowerCase() as CalloutType,
    title: match[5].trim(),
    prefixLength: match[1].length + match[2].length + match[4].length,
  };
}

/** 把图标节点序列化为内联 SVG 字符串（marked renderer 使用）。 */
export function calloutIconSvg(type: CalloutType, size = 16) {
  const children = CALLOUT_META[type].icon
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([key, value]) => `${key}="${value}"`)
        .join(' ');
      return `<${tag} ${attributes}/>`;
    })
    .join('');
  return `<svg class="md-callout-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
}
