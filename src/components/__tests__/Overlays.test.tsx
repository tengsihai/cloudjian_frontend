import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Drawer, Modal } from '../Overlays';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../app/useI18n', () => ({
  useI18n: () => ({ t: (text: string) => text, lang: 'zh-CN' }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Overlays dialog accessibility', () => {
  it('opens Modal without the Radix missing-description warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <Modal open title="示例弹窗" onClose={vi.fn()}>
        <p>正文内容</p>
      </Modal>,
    );
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('示例弹窗')).toBeTruthy();
    expect(warn.mock.calls.some((args) => String(args[0]).includes('Missing `Description`'))).toBe(false);
  });

  it('opens Drawer without the Radix missing-description warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <Drawer open title="示例抽屉" onClose={vi.fn()}>
        <p>正文内容</p>
      </Drawer>,
    );
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('示例抽屉')).toBeTruthy();
    expect(warn.mock.calls.some((args) => String(args[0]).includes('Missing `Description`'))).toBe(false);
  });
});
