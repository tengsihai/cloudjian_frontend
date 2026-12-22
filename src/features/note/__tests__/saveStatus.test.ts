import { describe, expect, it } from 'vitest';
import { describeSaveStatus } from '../saveStatus';

const t = (text: string) => text;

describe('describeSaveStatus', () => {
  it('shows autosave progress while dirty or saving', () => {
    expect(
      describeSaveStatus({ saveErrorStatus: null, saving: false, dirty: true, isLocalNew: false, t }),
    ).toEqual({ text: '自动保存中…', className: 'saving' });
    expect(
      describeSaveStatus({ saveErrorStatus: null, saving: true, dirty: false, isLocalNew: false, t }),
    ).toEqual({ text: '自动保存中…', className: 'saving' });
  });

  it('shows saved states for synced and local notes', () => {
    expect(
      describeSaveStatus({ saveErrorStatus: null, saving: false, dirty: false, isLocalNew: false, t }),
    ).toEqual({ text: '已保存', className: 'saved' });
    expect(
      describeSaveStatus({ saveErrorStatus: null, saving: false, dirty: false, isLocalNew: true, t }),
    ).toEqual({ text: '已保存到本地', className: 'saved' });
  });

  it('shows paused instead of autosaving while 409 holds autosave', () => {
    expect(
      describeSaveStatus({ saveErrorStatus: 409, saving: false, dirty: true, isLocalNew: false, t }),
    ).toEqual({ text: '自动保存已暂停', className: 'error' });
  });

  it('shows generic save failure for other errors', () => {
    expect(
      describeSaveStatus({ saveErrorStatus: 500, saving: false, dirty: true, isLocalNew: false, t }),
    ).toEqual({ text: '保存失败', className: 'error' });
  });
});
