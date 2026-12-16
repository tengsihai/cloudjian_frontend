import { localize } from './i18n';

type MermaidApi = typeof import('mermaid').default;

let loader: Promise<MermaidApi> | null = null;
let configuredTheme = '';
let seq = 0;

async function getMermaid(theme: 'default' | 'dark'): Promise<MermaidApi> {
  if (!loader) {
    loader = import('mermaid').then((mod) => mod.default);
  }
  const mermaid = await loader;
  if (configuredTheme !== theme) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme,
      fontFamily: 'inherit',
      // Mermaid 解析失败时默认会把错误 SVG 追加到 document.body 底部且不清理，
      // 编辑图表源码期间会一直显示在笔记末尾；交给调用方渲染「图表渲染失败」。
      suppressErrorRendering: true,
    });
    configuredTheme = theme;
  }
  return mermaid;
}

/** 把容器里所有 .md-mermaid[data-mermaid] 占位节点渲染成 SVG。 */
export async function hydrateMermaid(root: HTMLElement | null, theme: 'light' | 'dark' = 'light') {
  if (!root) return;
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.md-mermaid[data-mermaid]'));
  if (!nodes.length) return;
  const mermaidTheme = theme === 'dark' ? 'dark' : 'default';
  let mermaid: MermaidApi;
  try {
    mermaid = await getMermaid(mermaidTheme);
  } catch {
    for (const node of nodes) {
      node.textContent = localize('图表渲染失败');
      node.classList.add('mermaid-error');
    }
    return;
  }

  for (const node of nodes) {
    const source = decodeURIComponent(node.dataset.mermaid ?? '');
    if (!source.trim()) continue;
    const marker = `${mermaidTheme}:${source}`;
    if (node.dataset.mermaidRendered === marker) continue;
    const renderId = `mermaid-${Date.now()}-${++seq}`;
    try {
      const { svg } = await mermaid.render(renderId, source);
      node.innerHTML = svg;
      node.dataset.mermaidRendered = marker;
      node.classList.remove('mermaid-error');
    } catch {
      // 兜底清理 Mermaid 的临时容器，避免异常 SVG 残留在页面末尾。
      document.getElementById(`d${renderId}`)?.remove();
      node.textContent = localize('图表渲染失败');
      node.classList.add('mermaid-error');
    }
  }
}
