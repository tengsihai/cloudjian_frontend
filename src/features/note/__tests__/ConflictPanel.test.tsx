import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConflictPanel } from '../ConflictPanel';
import type { NoteDetail } from '../../../lib/types';

vi.mock('../../../app/useI18n', () => ({
  useI18n: () => ({ t: (text: string) => text, lang: 'zh-CN' }),
}));

const server: NoteDetail & { etag: string } = {
  note_id: 'n-1',
  title: '笔记',
  slug: 'note',
  category_path: '工作',
  relative_path: '工作',
  share_root_name: null,
  share_id: null,
  level: 'owner',
  tags: [],
  created_at: 1,
  updated_at: 2,
  version: 3,
  owner_name: 'zhang.wei',
  lang: 'zh-CN',
  content: 'a\nB\nc',
  etag: '"v3"',
};

afterEach(cleanup);

describe('ConflictPanel interaction', () => {
  it('applies the accepted server hunk to the merged result', () => {
    const onApply = vi.fn();
    render(
      <ConflictPanel
        open
        server={server}
        mine={{ title: '笔记', content: 'a\nb\nc' }}
        busy={false}
        onApply={onApply}
        onOverwrite={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    const textarea = screen.getByLabelText('合并结果（可编辑）') as HTMLTextAreaElement;
    expect(textarea.value).toBe('a\nb\nc');

    fireEvent.click(screen.getByRole('button', { name: '采用服务端' }));
    expect(textarea.value).toBe('a\nB\nc');

    const apply = screen.getByRole('button', { name: '应用合并结果' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(onApply).toHaveBeenCalledWith('a\nB\nc');
  });

  it('keeps apply disabled until all hunks are decided', () => {
    render(
      <ConflictPanel
        open
        server={server}
        mine={{ title: '笔记', content: 'a\nb\nc' }}
        busy={false}
        onApply={vi.fn()}
        onOverwrite={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    expect(
      (screen.getByRole('button', { name: '应用合并结果' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '全部保留我的' }));
    expect(
      (screen.getByRole('button', { name: '应用合并结果' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

describe('ConflictPanel modal isolation', () => {
  it('keeps merge decisions and manual edits when the background mine content changes', () => {
    const onApply = vi.fn();
    const { rerender } = render(
      <ConflictPanel
        open
        server={server}
        mine={{ title: '笔记', content: 'a\nb\nc' }}
        busy={false}
        onApply={onApply}
        onOverwrite={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '采用服务端' }));
    const textarea = screen.getByLabelText('合并结果（可编辑）') as HTMLTextAreaElement;
    expect(textarea.value).toBe('a\nB\nc');

    rerender(
      <ConflictPanel
        open
        server={server}
        mine={{ title: '笔记', content: 'a\nb\nc\n后台输入' }}
        busy={false}
        onApply={onApply}
        onOverwrite={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    expect(textarea.value).toBe('a\nB\nc');
    expect(
      (screen.getByRole('button', { name: '应用合并结果' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('wraps keyboard focus inside the dialog', () => {
    render(
      <ConflictPanel
        open
        server={server}
        mine={{ title: '笔记', content: 'a\nb\nc' }}
        busy={false}
        onApply={vi.fn()}
        onOverwrite={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    const apply = screen.getByRole('button', { name: '应用合并结果' }) as HTMLButtonElement;
    apply.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '全部采用服务端' }));
  });
});
