import { EMOJI_SHORTCODES } from './emojiShortcodes';

/** Emoji 短码 `:shortcode:`；两侧不紧邻 ASCII 字母 / 数字 / 下划线。不含 lookbehind，避免旧 Safari 解析报错。 */
const SHORTCODE_SOURCE = ':([A-Za-z0-9_+-]+):(?![A-Za-z0-9_])';

function isShortcodeBoundary(text: string, index: number): boolean {
  return index <= 0 || !/[A-Za-z0-9_]/.test(text[index - 1]);
}

export interface EmojiShortcodeMatch {
  start: number;
  end: number;
  emoji: string;
}

export function lookupEmojiShortcode(name: string): string | undefined {
  return EMOJI_SHORTCODES[name.toLowerCase()];
}

export function replaceEmojiShortcodes(text: string): string {
  if (!text.includes(':')) return text;
  return text.replace(
    new RegExp(SHORTCODE_SOURCE, 'g'),
    (match: string, name: string, offset: number, whole: string) => {
      if (!isShortcodeBoundary(whole, offset)) return match;
      return lookupEmojiShortcode(name) ?? match;
    },
  );
}

export function findEmojiShortcodes(text: string): EmojiShortcodeMatch[] {
  if (!text.includes(':')) return [];
  const matches: EmojiShortcodeMatch[] = [];
  const pattern = new RegExp(SHORTCODE_SOURCE, 'g');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (!isShortcodeBoundary(text, match.index)) continue;
    const emoji = lookupEmojiShortcode(match[1]);
    if (!emoji) continue;
    matches.push({ start: match.index, end: match.index + match[0].length, emoji });
  }
  return matches;
}
