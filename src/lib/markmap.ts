import { Transformer } from 'markmap-lib';
import { Markmap } from 'markmap-view';

const transformer = new Transformer();

function indentOf(line: string) {
  return line.replace(/\t/g, '  ').length - line.replace(/\t/g, '  ').trimStart().length;
}

/** 把现有缩进大纲转成 Markmap 能识别的 Markdown 树。 */
export function outlineToMarkdown(outline: string): string {
  const lines = (outline ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.trim());
  if (!lines.length) return '# 中心主题';
  const root = lines[0].replace(/\s*\{shape:(rounded|rect|pill)\}\s*$/, '').trim();
  const rest = lines.slice(1).map((line) => {
    const text = line.replace(/\s*\{shape:(rounded|rect|pill)\}\s*$/, '').trim();
    const depth = Math.max(0, Math.floor(indentOf(line) / 2) - 1);
    return `${'  '.repeat(depth)}- ${text}`;
  });
  return [`# ${root}`, ...rest].join('\n');
}

export function markmapData(outline: string) {
  return transformer.transform(outlineToMarkdown(outline)).root;
}

export function createMarkmap(svg: SVGSVGElement, outline: string) {
  return Markmap.create(
    svg,
    { autoFit: true, duration: 180, initialExpandLevel: -1, embedGlobalCSS: true },
    markmapData(outline),
  );
}

/** 把渲染结果里的占位 div 逐个挂载成 Markmap。 */
export function mountMindmaps(container: HTMLElement) {
  container.querySelectorAll<HTMLElement>('[data-mindmap]:not([data-mindmap-ready])').forEach((node) => {
    const outline = decodeURIComponent(node.dataset.mindmap ?? '');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'md-mindmap-svg');
    svg.setAttribute('role', 'img');
    node.replaceChildren(svg);
    try {
      const map = createMarkmap(svg, outline);
      node.dataset.mindmapReady = '1';
      void map.fit();
    } catch {
      node.removeAttribute('data-mindmap');
    }
  });
}
