import type { UiLang } from './types';

/**
 * codemirror-markdown-tables 没有 i18n 配置，菜单文案是写死的英文。
 * 这里在渲染后按当前界面语言替换菜单项文字。
 */
const ZH: Record<string, string> = {
  'Sort by row (A-Z)': '按行升序',
  'Sort by row (Z-A)': '按行降序',
  'Sort by column (A-Z)': '按列升序',
  'Sort by column (Z-A)': '按列降序',
  'Align none': '取消对齐',
  'Align left': '左对齐',
  'Align center': '居中',
  'Align right': '右对齐',
  'Add row above': '在上方插入行',
  'Add row below': '在下方插入行',
  'Add column before': '在左侧插入列',
  'Add column after': '在右侧插入列',
  'Move row up': '上移行',
  'Move row down': '下移行',
  'Move column left': '左移列',
  'Move column right': '右移列',
  'Duplicate row': '复制行',
  'Duplicate column': '复制列',
  'Clear row': '清空行',
  'Clear column': '清空列',
  'Delete row': '删除行',
  'Delete column': '删除列',
};

const JA: Record<string, string> = {
  'Sort by row (A-Z)': '行で昇順',
  'Sort by row (Z-A)': '行で降順',
  'Sort by column (A-Z)': '列で昇順',
  'Sort by column (Z-A)': '列で降順',
  'Align none': '配置なし',
  'Align left': '左揃え',
  'Align center': '中央揃え',
  'Align right': '右揃え',
  'Add row above': '上に行を挿入',
  'Add row below': '下に行を挿入',
  'Add column before': '左に列を挿入',
  'Add column after': '右に列を挿入',
  'Move row up': '行を上へ',
  'Move row down': '行を下へ',
  'Move column left': '列を左へ',
  'Move column right': '列を右へ',
  'Duplicate row': '行を複製',
  'Duplicate column': '列を複製',
  'Clear row': '行をクリア',
  'Clear column': '列をクリア',
  'Delete row': '行を削除',
  'Delete column': '列を削除',
};

/** 返回替换后的文案；英语或未收录的文案返回 null。 */
export function localizeTableLabel(text: string, lang: UiLang): string | null {
  const key = text.trim();
  if (lang === 'zh-CN') return ZH[key] ?? null;
  if (lang === 'ja') return JA[key] ?? null;
  return null;
}
