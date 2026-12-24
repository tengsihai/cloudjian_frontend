import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Tooltip } from '../Tooltip';

afterEach(cleanup);

function tooltip() {
  return document.querySelector('.app-tooltip');
}

describe('Tooltip', () => {
  it('toggles disabled without switching between controlled and uncontrolled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Demo() {
      const [disabled, setDisabled] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setDisabled((prev) => !prev)}>
            切换
          </button>
          <Tooltip title="提示" disabled={disabled}>
            <button type="button">触发</button>
          </Tooltip>
        </>
      );
    }

    render(<Demo />);
    const trigger = screen.getByRole('button', { name: '触发' });
    fireEvent.pointerMove(trigger, { pointerType: 'mouse' });
    await waitFor(() => expect(tooltip()).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '切换' }));
    await waitFor(() => expect(tooltip()).toBeNull());

    fireEvent.pointerMove(trigger, { pointerType: 'mouse' });
    expect(tooltip()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '切换' }));
    fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
    fireEvent.pointerMove(trigger, { pointerType: 'mouse' });
    await waitFor(() => expect(tooltip()).toBeTruthy());

    const logs = [...warn.mock.calls, ...error.mock.calls].map((args) => String(args[0]));
    expect(logs.some((text) => text.includes('changing from uncontrolled to controlled'))).toBe(false);
    expect(logs.some((text) => text.includes('changing from controlled to uncontrolled'))).toBe(false);
  });
});
