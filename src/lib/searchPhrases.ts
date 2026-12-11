import type { UiLang } from './types';

/** CodeMirror 搜索面板的文案键；英文是库默认值，不需要覆盖。 */
const ZH: Record<string, string> = {
  Find: '查找',
  next: '下一个',
  previous: '上一个',
  close: '关闭',
};

const JA: Record<string, string> = {
  Find: '検索',
  next: '次へ',
  previous: '前へ',
  close: '閉じる',
};

/** 返回当前语言的 CodeMirror 搜索面板文案；英语返回 null，使用库默认值。 */
export function searchPhrases(lang: UiLang): Record<string, string> | null {
  if (lang === 'zh-CN') return ZH;
  if (lang === 'ja') return JA;
  return null;
}
