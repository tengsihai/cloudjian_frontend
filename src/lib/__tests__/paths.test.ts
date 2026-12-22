import { describe, expect, it } from 'vitest';
import { baseName, dirName, joinPath, sharedLocation } from '../paths';

describe('paths', () => {
  it('baseName / dirName handle slashes and empty paths', () => {
    expect(baseName('工作/项目/设计')).toBe('设计');
    expect(baseName('工作/项目/')).toBe('项目');
    expect(baseName('')).toBe('');
    expect(dirName('工作/项目/设计')).toBe('工作/项目');
    expect(dirName('根目录')).toBe('');
  });

  it('joinPath normalizes separators and ignores empty parts', () => {
    expect(joinPath('工作', null, '项目/', '/设计')).toBe('工作/项目/设计');
    expect(joinPath('', undefined, 'a')).toBe('a');
    expect(joinPath()).toBe('');
  });

  it('sharedLocation distinguishes root, child and note-level shares', () => {
    expect(sharedLocation('', '共享根')).toBe('共享根');
    expect(sharedLocation('子目录/笔记', '共享根')).toBe('共享根/子目录/笔记');
    expect(sharedLocation(null, '共享根')).toBe('共享笔记');
    expect(sharedLocation(null, null, '共享内容')).toBe('共享内容');
  });
});
