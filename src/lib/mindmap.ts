/** 思维导图使用 Markmap 渲染；这里只负责大纲默认值与代码块封装。 */

export const DEFAULT_MINDMAP = `中心主题
  分支一
    子节点
  分支二
    子节点`;

export function mindmapBlock(outline: string) {
  return ['```mindmap', outline.trim(), '```'].join('\n');
}
