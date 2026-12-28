import { describe, expect, it } from 'vitest';
import { taskListLineIndices, toggleTaskListItem } from '../taskList';

describe('taskList', () => {
  it('lists task lines and toggles only the state marker', () => {
    const source = '- [ ] 待办\n- [x] 已完成';
    expect(taskListLineIndices(source)).toEqual([0, 1]);
    expect(toggleTaskListItem(source, 0, true)).toBe('- [x] 待办\n- [x] 已完成');
    expect(toggleTaskListItem(source, 1, false)).toBe('- [ ] 待办\n- [ ] 已完成');
  });

  it('handles ordered, nested, quoted and uppercase task items', () => {
    const source = '1. [ ] one\n2. [X] two\n   - [x] nested\n\n> - [ ] quoted';
    expect(taskListLineIndices(source)).toEqual([0, 1, 2, 4]);
    expect(toggleTaskListItem(source, 1, false)).toBe('1. [ ] one\n2. [ ] two\n   - [x] nested\n\n> - [ ] quoted');
    expect(toggleTaskListItem(source, 3, true)).toBe('1. [ ] one\n2. [X] two\n   - [x] nested\n\n> - [x] quoted');
  });

  it('skips fenced code blocks and top-level indented code', () => {
    const source = '```md\n- [ ] code\n```\n    - [ ] indented code\n- [ ] real';
    expect(taskListLineIndices(source)).toEqual([4]);
    expect(toggleTaskListItem(source, 0, true)).toBe(
      '```md\n- [ ] code\n```\n    - [ ] indented code\n- [x] real',
    );
  });

  it('ignores markers without following content and returns null for invalid indices', () => {
    const source = '- [ ] \n- [ ] real';
    expect(taskListLineIndices(source)).toEqual([1]);
    expect(toggleTaskListItem(source, 1, true)).toBeNull();
    expect(toggleTaskListItem('- [ ] real', 1, true)).toBeNull();
  });
});
