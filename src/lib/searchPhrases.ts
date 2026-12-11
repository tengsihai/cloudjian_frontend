import type { UiLang } from './types';

/** CodeMirror 搜索面板的文案键；英文是库默认值，不需要覆盖。 */
const ZH: Record<string, string> = {
  Find: '查找',
  Replace: '替换为',
  next: '下一个',
  previous: '上一个',
  all: '全部',
  'match case': '区分大小写',
  regexp: '正则表达式',
  'by word': '全词匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
};

const JA: Record<string, string> = {
  Find: '検索',
  Replace: '置換後',
  next: '次へ',
  previous: '前へ',
  all: 'すべて',
  'match case': '大文字と小文字を区別',
  regexp: '正規表現',
  'by word': '単語単位',
  replace: '置換',
  'replace all': 'すべて置換',
  close: '閉じる',
};

/** 返回当前语言的 CodeMirror 搜索面板文案；英语返回 null，使用库默认值。 */
export function searchPhrases(lang: UiLang): Record<string, string> | null {
  if (lang === 'zh-CN') return ZH;
  if (lang === 'ja') return JA;
  return null;
}
