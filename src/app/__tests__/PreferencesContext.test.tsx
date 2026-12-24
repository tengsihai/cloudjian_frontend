import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PreferencesProvider, usePreferences } from '../PreferencesContext';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/errors';
import type { Profile } from '../../lib/types';

vi.mock('../AuthContext', () => ({
  useAuth: () => ({
    session: { user: { user_uuid: 'u1', username: 'tester', role: 'user' } },
  }),
}));

vi.mock('../../lib/api', () => ({
  api: { getProfile: vi.fn(), updateProfile: vi.fn() },
}));

const BASE_PROFILE: Profile = {
  ui_lang: 'zh-CN',
  nickname: null,
  avatar: null,
  tz: 'Asia/Shanghai',
  theme: 'system',
  editor_mode: 'wysiwyg',
  list_sort: 'updated',
  page_size: 20,
};

let serverProfile: Profile;
let serverVersion: number;
let saveCalls: Array<{ patch: Partial<Profile>; etag: string | null }>;

beforeEach(() => {
  serverProfile = { ...BASE_PROFILE };
  serverVersion = 1;
  saveCalls = [];
  vi.mocked(api.getProfile).mockImplementation(async () => ({
    ...serverProfile,
    etag: `v${serverVersion}`,
  }));
  vi.mocked(api.updateProfile).mockImplementation(async (patch, etag = null) => {
    saveCalls.push({ patch, etag });
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (etag && etag !== `v${serverVersion}`) {
      throw new ApiError(412, '设置已被修改，请刷新', 'PROFILE_CONFLICT');
    }
    serverVersion += 1;
    serverProfile = { ...serverProfile, ...patch };
    return { ...serverProfile, etag: `v${serverVersion}` };
  });
});

function wrapper({ children }: { children: ReactNode }) {
  return <PreferencesProvider>{children}</PreferencesProvider>;
}

describe('PreferencesContext profile saves', () => {
  it('serializes concurrent saveProfile calls so the second reuses the latest ETag', async () => {
    const { result } = renderHook(() => usePreferences(), { wrapper });
    await waitFor(() => expect(result.current.loaded).toBe(true));

    let first!: ReturnType<typeof result.current.saveProfile>;
    let second!: ReturnType<typeof result.current.saveProfile>;
    act(() => {
      first = result.current.saveProfile({ ui_lang: 'en' });
      second = result.current.saveProfile({ theme: 'dark' });
    });
    await Promise.all([first, second]);
    await waitFor(() => expect(result.current.profile.theme).toBe('dark'));

    expect(saveCalls).toHaveLength(2);
    expect(saveCalls[0].etag).toBe('v1');
    expect(saveCalls[1].etag).toBe('v2');
    expect(result.current.profile.ui_lang).toBe('en');
    expect(result.current.profile.theme).toBe('dark');
  });

  it('still surfaces 412 when the profile was changed elsewhere', async () => {
    const { result } = renderHook(() => usePreferences(), { wrapper });
    await waitFor(() => expect(result.current.loaded).toBe(true));

    serverVersion = 2;
    await expect(result.current.saveProfile({ theme: 'dark' })).rejects.toMatchObject({ status: 412 });
  });
});
