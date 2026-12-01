/**
 * 公开状态图标：参考 Lark `icon-public` / 字节 IconPark earth（Apache-2.0）的地球线稿，
 * 48 网格、currentColor 描边，渲染时随字号缩放。
 */
export function PublicIcon({ label = '公开' }: { label?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={label}
      focusable="false"
    >
      <circle cx="24" cy="24" r="20" />
      <path d="M4 24h40" />
      <ellipse cx="24" cy="24" rx="8" ry="20" />
      <path d="M9.86 10.14C13.48 13.76 18.48 16 24 16s10.52-2.24 14.14-5.86" />
      <path d="M38.14 37.86C34.52 34.24 29.52 32 24 32s-10.52 2.24-14.14 5.86" />
    </svg>
  );
}
