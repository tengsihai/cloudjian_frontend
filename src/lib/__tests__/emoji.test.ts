import { describe, expect, it } from 'vitest';
import { findEmojiShortcodes, replaceEmojiShortcodes } from '../emoji';

describe('emoji shortcodes', () => {
  it('replaces standalone shortcodes and skips word-adjacent ones', () => {
    expect(replaceEmojiShortcodes(':smile: x:smile: :smile::heart:')).toBe('😄 x:smile: 😄❤️');
    expect(replaceEmojiShortcodes('::smile:')).toBe(':😄');
    expect(replaceEmojiShortcodes('no shortcodes')).toBe('no shortcodes');
  });

  it('finds standalone shortcodes with accurate offsets', () => {
    const text = ':smile: x:smile: :smile::heart:';
    expect(findEmojiShortcodes(text)).toEqual([
      { start: 0, end: 7, emoji: '😄' },
      { start: 17, end: 24, emoji: '😄' },
      { start: 24, end: 31, emoji: '❤️' },
    ]);
    expect(findEmojiShortcodes('x:smile: :nope:')).toEqual([]);
  });
});
