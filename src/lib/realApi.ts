import { fetchWithTimeout, request, UPLOAD_TIMEOUT_MS } from './http';
import { localizeVars } from './i18n';
import type {
  AdminUser,
  ApiKeyCreateInput,
  ApiKeyCreated,
  ApiKeyItem,
  ApiKeyListResult,
  ApiKeyUpdateInput,
  ApiOptions,
  AssetItem,
  DirItem,
  FileItem,
  GraphData,
  Job,
  NoteDetail,
  NotePage,
  NoteSummary,
  Profile,
  ProfileDetail,
  PublicNote,
  SearchHit,
  ShareCandidate,
  ShareDuration,
  ShareItem,
  TrashPage,
  VersionDetail,
  VersionItem,
} from './types';

interface PresignResult {
  upload_url: string;
  method: 'POST';
  fields: Record<string, string>;
  key: string;
  asset_id: string;
  expires_in: number;
}

const pendingUploads = new Map<string, PresignResult>();

function asSummary(detail: NoteDetail): NoteSummary {
  return {
    note_id: detail.note_id,
    title: detail.title,
    slug: detail.slug,
    category_path: detail.category_path,
    relative_path: detail.relative_path,
    share_root_name: detail.share_root_name,
    share_id: detail.share_id,
    level: detail.level,
    tags: detail.tags,
    updated_at: detail.updated_at,
    version: detail.version,
    share_link: detail.share_link ?? null,
    own_share: detail.own_share,
  };
}

async function findAdminUser(userUuid: string, username?: string): Promise<AdminUser | null> {
  // 按页查找，避免用户总数超过单页 100 时漏掉目标；最多翻 20 页防止异常数据死循环。
  for (let pageNo = 1; pageNo <= 20; pageNo += 1) {
    const page = await request<{ items: AdminUser[]; total?: number }>('GET', '/admin/users', {
      query: { page: pageNo, page_size: 100, ...(username ? { q: username } : {}) },
    });
    const found = page.data.items.find((user) => user.user_uuid === userUuid);
    if (found) return found;
    const total = page.data.total ?? 0;
    if (page.data.items.length < 100 || pageNo * 100 >= total) break;
  }
  return null;
}

export const realApi = {
  async getProfile(): Promise<ProfileDetail> {
    const res = await request<Profile>('GET', '/profile');
    return { ...res.data, etag: res.etag };
  },

  async updateProfile(patch: Partial<Profile>, etag: string | null = null): Promise<ProfileDetail> {
    const res = await request<Profile>('PUT', '/profile', {
      headers: etag ? { 'If-Match': etag } : undefined,
      body: patch,
    });
    return { ...res.data, etag: res.etag };
  },

  async getDirs(
    params: {
      scope?: 'mine' | 'shared';
      share_id?: string;
      path?: string;
      depth?: number;
      sort?: 'name' | 'created' | 'updated';
      sort_dir?: 'asc' | 'desc';
    },
    options?: ApiOptions,
  ): Promise<{ items: DirItem[] }> {
    const res = await request<{ items: DirItem[] }>('GET', '/dirs', {
      signal: options?.signal,
      query: {
        scope: params.scope ?? 'mine',
        share_id: params.share_id,
        path: params.path,
        depth: params.depth,
        sort: params.sort,
        sort_dir: params.sort_dir,
      },
    });
    return { items: res.data.items };
  },

  async createDir(input: { path: string; name: string }): Promise<{ path: string }> {
    const res = await request<{ path: string }>('POST', '/dirs', {
      body: { path: input.path, name: input.name },
    });
    return res.data;
  },

  async moveDir(input: {
    source_path: string;
    target_path: string;
    mode: 'move' | 'rename';
  }): Promise<{ job_id: string }> {
    const res = await request<{ job_id: string }>('POST', '/dirs/move', {
      body: { source_path: input.source_path, target_path: input.target_path, mode: input.mode },
    });
    return res.data;
  },

  async deleteDir(input: { path: string }): Promise<{ job_id: string }> {
    const res = await request<{ job_id: string }>('DELETE', '/dirs', {
      body: { path: input.path },
    });
    return res.data;
  },

  async updateDir(input: {
    path: string;
    icon?: string | null;
    description?: string | null;
  }): Promise<{ path: string; icon: string | null; description: string | null; created_at: number }> {
    const body: Record<string, unknown> = { path: input.path };
    if ('icon' in input) body.icon = input.icon ?? null;
    if ('description' in input) body.description = input.description ?? null;
    const res = await request<{
      path: string;
      icon: string | null;
      description: string | null;
      created_at: number;
    }>('PATCH', '/dirs', { body });
    return res.data;
  },

  async getNotes(
    params: {
      category_path?: string;
      scope?: 'mine' | 'shared';
      all?: boolean;
      include?: 'snippet';
      sort?: 'updated' | 'created' | 'title';
      sort_dir?: 'asc' | 'desc';
      locale?: 'zh-CN' | 'en' | 'ja';
      tag?: string;
      page?: number;
      page_size?: number;
    },
    options?: ApiOptions,
  ): Promise<NotePage> {
    const res = await request<{ items: NoteSummary[]; page: number; page_size: number; has_more: boolean }>(
      'GET',
      '/notes',
      {
        signal: options?.signal,
        query: {
          scope: params.scope,
          category_path: params.all || params.scope === 'shared' ? undefined : (params.category_path ?? ''),
          all: params.all ? 'true' : undefined,
          include: params.include,
          sort: params.sort,
          sort_dir: params.sort_dir,
          locale: params.locale,
          tag: params.tag,
          page: params.page,
          page_size: params.page_size,
        },
      },
    );
    return {
      ...res.data,
      items: res.data.items.map((item) => {
        const level = item.level ?? 'owner';
        return {
          ...item,
          // 只有自己的笔记才回退到 category_path；note 级共享的 relative_path=null 必须保留。
          relative_path:
            level === 'owner' ? (item.relative_path ?? item.category_path) : (item.relative_path ?? null),
          share_root_name: item.share_root_name ?? null,
          share_id: item.share_id ?? null,
          level,
          owner_name: item.owner_name ?? null,
        };
      }),
    };
  },

  async getNote(noteId: string, options?: ApiOptions): Promise<NoteDetail & { etag: string }> {
    const res = await request<NoteDetail>('GET', `/notes/${encodeURIComponent(noteId)}`, {
      signal: options?.signal,
      query: { include: 'content' },
    });
    return { ...res.data, etag: res.etag ?? '' };
  },

  async createNote(input: {
    title?: string;
    category_path: string;
    share_id?: string | null;
    content?: string;
    tags?: string[];
  }): Promise<NoteSummary & { share_id: string | null; detail: NoteDetail & { etag: string } }> {
    const created = await request<{ note_id: string; share_id: string | null }>('POST', '/notes', {
      body: {
        title: input.title,
        category_path: input.category_path,
        share_id: input.share_id ?? null,
        content: input.content ?? '',
        tags: input.tags ?? [],
      },
    });
    const detail = await this.getNote(created.data.note_id);
    return { ...asSummary(detail), share_id: created.data.share_id, detail };
  },

  async saveNote(
    noteId: string,
    input: { title?: string; content: string; tags?: string[]; etag: string },
  ): Promise<{ etag: string; version: number; updated_at: number }> {
    const res = await request<{ note_id: string; version: number; updated_at: number }>(
      'PUT',
      `/notes/${encodeURIComponent(noteId)}`,
      {
        headers: { 'If-Match': input.etag },
        body: { title: input.title, content: input.content, tags: input.tags },
      },
    );
    return { etag: res.etag ?? '', version: res.data.version, updated_at: res.data.updated_at };
  },

  async deleteNote(noteId: string): Promise<void> {
    await request<null>('DELETE', `/notes/${encodeURIComponent(noteId)}`);
  },

  /** 移动/复制到其他笔记本；真实接口需后端提供对应路由。 */
  async moveNote(input: { note_id: string; category_path: string }): Promise<NoteSummary> {
    await request<{ note_id: string }>('POST', `/notes/${encodeURIComponent(input.note_id)}/move`, {
      body: { category_path: input.category_path },
    });
    return asSummary(await this.getNote(input.note_id));
  },

  async copyNote(input: { note_id: string; category_path: string }): Promise<NoteSummary> {
    const res = await request<{ note_id: string }>('POST', `/notes/${encodeURIComponent(input.note_id)}/copy`, {
      body: { category_path: input.category_path },
    });
    return asSummary(await this.getNote(res.data.note_id));
  },

  async createExport(input: {
    note_id?: string;
    note_ids?: string[];
    category_path?: string;
    recursive?: boolean;
    format?: 'md' | 'pdf';
  }): Promise<{ job_id?: string; download_url?: string; expires_at?: number }> {
    const res = await request<{ job_id?: string; download_url?: string; expires_at?: number }>(
      'POST',
      '/exports',
      { body: input },
    );
    return res.data;
  },

  async getExport(jobId: string): Promise<{ download_url?: string; expires_at?: number; status?: string }> {
    const res = await request<{ download_url?: string; expires_at?: number; status?: string }>(
      'GET',
      `/exports/${encodeURIComponent(jobId)}`,
    );
    return res.data;
  },

  async getAccessLogs(options?: ApiOptions): Promise<{
    current: { ip: string; location: string };
    items: Array<{ log_id: string; app: string; accessed_at: number; ip: string; location: string }>;
  }> {
    const res = await request<{
      current: { ip: string; location: string };
      items: Array<{ log_id: string; app: string; accessed_at: number; ip: string; location: string }>;
    }>('GET', '/profile/access-logs', { signal: options?.signal });
    return res.data;
  },

  async listApiKeys(options?: ApiOptions): Promise<ApiKeyListResult> {
    const res = await request<ApiKeyListResult>('GET', '/profile/api-keys', {
      signal: options?.signal,
    });
    return res.data;
  },

  async createApiKey(input: ApiKeyCreateInput): Promise<ApiKeyCreated> {
    const res = await request<ApiKeyCreated>('POST', '/profile/api-keys', { body: input });
    return res.data;
  },

  async updateApiKey(keyId: string, patch: ApiKeyUpdateInput): Promise<ApiKeyItem> {
    const res = await request<ApiKeyItem>(
      'PATCH',
      `/profile/api-keys/${encodeURIComponent(keyId)}`,
      { body: patch },
    );
    return res.data;
  },

  async deleteApiKey(keyId: string): Promise<{ key_id: string; revoked: boolean }> {
    const res = await request<{ key_id: string; revoked: boolean }>(
      'DELETE',
      `/profile/api-keys/${encodeURIComponent(keyId)}`,
    );
    return res.data;
  },

  async setShareLink(
    noteId: string,
    duration: ShareDuration,
  ): Promise<{ token: string; expires_at: number | null }> {
    const res = await request<{ token: string; expires_at: number | null }>(
      'POST',
      `/notes/${encodeURIComponent(noteId)}/public-link`,
      { body: { expires_in: duration } },
    );
    return res.data;
  },

  async revokeShareLink(noteId: string): Promise<void> {
    await request<null>('POST', `/notes/${encodeURIComponent(noteId)}/public-link`, {
      body: { revoke: true },
    });
  },

  async getShares(
    params: {
      scope?: 'incoming' | 'outgoing';
      target_type?: 'note' | 'dir';
      target_note_id?: string;
      target_dir?: string;
      page?: number;
      page_size?: number;
    },
    options?: ApiOptions,
  ): Promise<{ items: ShareItem[]; page: number; page_size: number; has_more: boolean }> {
    const res = await request<{
      items: ShareItem[];
      page: number;
      page_size: number;
      has_more: boolean;
    }>('GET', '/shares', {
      signal: options?.signal,
      query: {
        scope: params.scope ?? 'incoming',
        target_type: params.target_type,
        target_note_id: params.target_note_id,
        target_dir: params.target_dir,
        page: params.page,
        page_size: params.page_size,
      },
    });
    return res.data;
  },

  async getShareCandidates(
    q: string,
    options?: ApiOptions,
  ): Promise<{ items: ShareCandidate[]; page: number; page_size: number; has_more: boolean }> {
    const res = await request<{
      items: ShareCandidate[];
      page: number;
      page_size: number;
      has_more: boolean;
    }>('GET', '/share-candidates', { signal: options?.signal, query: { q, page: 1, page_size: 50 } });
    return res.data;
  },

  async createShare(input: {
    target_type: 'note' | 'dir';
    target_note_id?: string;
    target_dir?: string;
    grantee: string;
    level: 'read' | 'edit';
  }): Promise<{ share_id: string }> {
    const res = await request<{ share_id: string }>('POST', '/shares', { body: input });
    return res.data;
  },

  async revokeShare(shareId: string): Promise<void> {
    await request<null>('DELETE', `/shares/${encodeURIComponent(shareId)}`);
  },

  async search(
    q: string,
    page = 1,
    options?: ApiOptions,
  ): Promise<{ items: SearchHit[]; has_more: boolean; total_hint: number }> {
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const res = await request<{
      items: SearchHit[];
      has_more: boolean;
      total_hint?: number;
    }>('GET', '/search', { signal: options?.signal, query: { q, page: safePage, page_size: 20 } });
    return {
      items: res.data.items,
      has_more: res.data.has_more,
      total_hint: res.data.total_hint ?? res.data.items.length,
    };
  },

  async getVersions(noteId: string, options?: ApiOptions): Promise<{ items: VersionItem[] }> {
    const res = await request<{ items: VersionItem[] }>(
      'GET',
      `/notes/${encodeURIComponent(noteId)}/versions`,
      { signal: options?.signal, query: { page: 1, page_size: 50 } },
    );
    return {
      items: res.data.items.map((item) => ({ ...item, created_at: item.created_at ?? item.ts })),
    };
  },

  async getVersion(noteId: string, ts: number, options?: ApiOptions): Promise<VersionDetail> {
    const res = await request<{ ts: number; content: string }>(
      'GET',
      `/notes/${encodeURIComponent(noteId)}/versions/${ts}`,
      { signal: options?.signal },
    );
    return {
      ts: res.data.ts,
      content: res.data.content,
      size: new TextEncoder().encode(res.data.content).length,
    };
  },

  async rollbackVersion(noteId: string, ts: number): Promise<{ version: number; etag: string }> {
    const note = await this.getNote(noteId);
    const res = await request<{ note_id: string; version: number; restored_from: number }>(
      'POST',
      `/notes/${encodeURIComponent(noteId)}/versions/${ts}/restore`,
      { body: { base_version: note.version } },
    );
    return { version: res.data.version, etag: res.etag ?? '' };
  },

  async deleteVersion(noteId: string, ts: number): Promise<void> {
    await request<null>('DELETE', `/notes/${encodeURIComponent(noteId)}/versions/${ts}`);
  },

  /**
   * 回收站列表。`depth` 上限 3（后端功能设计 06 §7 为避免一次拉全树）；
   * `depth=0` 只回 total，供左树计数。原先传 8 会被后端 400 `TRASH_PARAM_INVALID`，
   * 回收站因此一条都不显示。
   */
  async getTrash(
    params: { path?: string; depth?: number } = {},
    options?: ApiOptions,
  ): Promise<TrashPage> {
    const res = await request<Partial<TrashPage>>('GET', '/trash', {
      signal: options?.signal,
      query: { path: params.path, depth: params.depth ?? 3 },
    });
    return { items: res.data.items ?? [], total: res.data.total ?? 0 };
  },

  async restoreTrash(input: { note_id?: string; path?: string }): Promise<{ job_id: string }> {
    const res = await request<{ job_id: string }>('POST', '/dirs/restore', {
      body: input.note_id
        ? { scope: 'note', note_id: input.note_id }
        : { scope: 'dir', category_path: input.path ?? '' },
    });
    return res.data;
  },

  async purgeTrash(input: {
    scope: 'note' | 'dir';
    note_id?: string;
    path?: string;
  }): Promise<{ job_id: string }> {
    const body: Record<string, unknown> = { scope: input.scope };
    if (input.scope === 'note') body.note_ids = input.note_id ? [input.note_id] : [];
    if (input.scope === 'dir') body.category_path = input.path ?? '';
    const res = await request<{ job_id: string }>('POST', '/trash/purge', { body });
    return res.data;
  },

  async getAdminUsers(
    params: {
      q?: string;
      status?: string;
      page?: number;
      page_size?: number;
    },
    options?: ApiOptions,
  ): Promise<{ items: AdminUser[]; page: number; page_size: number; has_more: boolean }> {
    const res = await request<{
      items: AdminUser[];
      page: number;
      page_size: number;
      has_more: boolean;
    }>('GET', '/admin/users', {
      signal: options?.signal,
      query: { q: params.q, status: params.status, page: params.page, page_size: params.page_size },
    });
    return {
      ...res.data,
      items: res.data.items.map((user) => ({ ...user, email: user.email ?? null })),
    };
  },

  async createUser(input: {
    username: string;
    initial_password: string;
    email?: string;
    role: 'admin' | 'user';
  }): Promise<AdminUser> {
    const res = await request<{ user_uuid: string; status: AdminUser['status'] }>(
      'POST',
      '/admin/users',
      { body: input },
    );
    return {
      user_uuid: res.data.user_uuid,
      username: input.username,
      email: input.email ?? null,
      role: input.role,
      status: res.data.status,
      created_at: Date.now(),
      last_login_at: null,
      last_login_ip: null,
    };
  },

  async updateUser(
    userUuid: string,
    patch: { status?: 'active' | 'disabled'; role?: 'admin' | 'user' },
    username?: string,
  ): Promise<AdminUser> {
    const res = await request<{ user_uuid: string; status: AdminUser['status']; role: AdminUser['role'] }>(
      'PATCH',
      `/admin/users/${encodeURIComponent(userUuid)}`,
      { body: patch },
    );
    const existing = await findAdminUser(userUuid, username);
    return {
      user_uuid: res.data.user_uuid,
      username: existing?.username ?? '',
      email: existing?.email ?? null,
      role: res.data.role,
      status: res.data.status,
      created_at: existing?.created_at ?? 0,
      last_login_at: existing?.last_login_at ?? null,
      last_login_ip: existing?.last_login_ip ?? null,
    };
  },

  async deleteUser(userUuid: string, username?: string): Promise<{ job_id: string }> {
    const target = username ?? (await findAdminUser(userUuid))?.username;
    if (!target) throw new Error('用户不存在');
    const res = await request<{ job_id: string; user_uuid: string }>(
      'DELETE',
      `/admin/users/${encodeURIComponent(userUuid)}`,
      { body: { confirm: target } },
    );
    return { job_id: res.data.job_id };
  },

  async resetPassword(userUuid: string, password?: string): Promise<{ new_password: string | null }> {
    const res = await request<{ user_uuid: string; new_password: string | null }>(
      'POST',
      `/admin/users/${encodeURIComponent(userUuid)}/reset`,
      { body: password ? { new_password: password } : {} },
    );
    return { new_password: res.data.new_password };
  },

  async changePassword(previous: string, proposed: string): Promise<void> {
    await request<{ password_changed_at: number }>('POST', '/profile/password', {
      body: { previous_password: previous, proposed_password: proposed },
    });
  },

  async presignAsset(
    input: {
      note_id: string;
      filename: string;
      content_type: string;
      size: number;
    },
    options?: ApiOptions,
  ): Promise<PresignResult> {
    const res = await request<PresignResult>('POST', '/assets/presign', {
      signal: options?.signal,
      body: input,
    });
    pendingUploads.set(res.data.asset_id, res.data);
    return res.data;
  },

  async uploadMockAsset(
    assetId: string,
    file: Blob,
    options?: ApiOptions,
  ): Promise<{ preview_url: string; etag: string }> {
    const presign = pendingUploads.get(assetId);
    if (!presign) throw new Error('上传地址已失效，请重试');
    const form = new FormData();
    Object.entries(presign.fields).forEach(([key, value]) => form.append(key, value));
    form.append('file', file);
    try {
      const res = await fetchWithTimeout(
        presign.upload_url,
        {
          method: presign.method,
          body: form,
          signal: options?.signal,
        },
        UPLOAD_TIMEOUT_MS,
        '上传超时，请稍后重试',
      );
      if (!res.ok) throw new Error(localizeVars('图片上传失败（{status}）', { status: res.status }));
      return {
        // 真实模式正文与缓存都使用 register 返回的 CDN 地址，这里不创建无人回收的 blob URL。
        preview_url: '',
        etag: (res.headers.get('etag') ?? '').replace(/"/g, ''),
      };
    } finally {
      // 上传失败 / 取消后不残留 presign 记录；register 成功时再次删除是幂等的。
      pendingUploads.delete(assetId);
    }
  },

  async registerAsset(
    input: {
      note_id: string;
      asset_id: string;
      key: string;
      etag: string;
      size: number;
      content_type: string;
      preview_url: string;
    },
    options?: ApiOptions,
  ): Promise<{ asset_id: string; url: string; preview_url: string }> {
    const res = await request<{
      asset_id: string;
      url: string;
      preview_url: string;
    }>('POST', '/assets/register', {
      signal: options?.signal,
      body: {
        note_id: input.note_id,
        asset_id: input.asset_id,
        key: input.key,
        etag: input.etag,
        size: input.size,
        content_type: input.content_type,
      },
    });
    pendingUploads.delete(input.asset_id);
    return res.data;
  },

  async getAssetUrl(
    assetId: string,
    noteId: string,
  ): Promise<{ url: string | null; expires_at: number | null }> {
    const res = await request<{ url: string; expires_at: number }>(
      'GET',
      `/assets/${encodeURIComponent(assetId)}/url`,
      { query: { note_id: noteId } },
    );
    return { url: res.data.url, expires_at: res.data.expires_at };
  },

  async listAssets(
    params: {
      note_id?: string;
      page?: number;
      page_size?: number;
    },
    options?: ApiOptions,
  ): Promise<{ items: AssetItem[]; page: number; page_size: number; has_more: boolean }> {
    const res = await request<{
      items: AssetItem[];
      page: number;
      page_size: number;
      has_more: boolean;
    }>('GET', '/assets', {
      signal: options?.signal,
      query: { note_id: params.note_id, page: params.page, page_size: params.page_size },
    });
    return res.data;
  },

  async deleteAsset(assetId: string): Promise<void> {
    await request<null>('DELETE', `/assets/${encodeURIComponent(assetId)}`);
  },

  async presignFile(
    input: {
      filename: string;
      size: number;
      content_type: string;
    },
    options?: ApiOptions,
  ): Promise<{
    file_id: string;
    key: string;
    upload_url: string;
    method: 'POST';
    fields: Record<string, string>;
    expires_in: number;
    expires_at: number;
  }> {
    const res = await request<{
      file_id: string;
      key: string;
      upload_url: string;
      method: 'POST';
      fields: Record<string, string>;
      expires_in: number;
      expires_at: number;
    }>('POST', '/files/presign', {
      signal: options?.signal,
      body: { filename: input.filename, size: input.size, content_type: input.content_type },
    });
    return res.data;
  },

  async registerFile(
    input: {
      file_id: string;
      key: string;
      filename: string;
      size: number;
      content_type: string;
    },
    options?: ApiOptions,
  ): Promise<FileItem> {
    const res = await request<FileItem>('POST', '/files/register', {
      signal: options?.signal,
      body: {
        file_id: input.file_id,
        key: input.key,
        filename: input.filename,
        size: input.size,
        content_type: input.content_type,
      },
    });
    return res.data;
  },

  async listFiles(options?: ApiOptions): Promise<{ items: FileItem[] }> {
    const items: FileItem[] = [];
    for (let page = 1; ; page += 1) {
      const res = await request<{
        items: FileItem[];
        page: number;
        page_size: number;
        has_more: boolean;
      }>('GET', '/files', {
        signal: options?.signal,
        query: { page, page_size: 100 },
      });
      items.push(...res.data.items);
      if (!res.data.has_more || res.data.items.length === 0) break;
    }
    return { items };
  },

  async deleteFile(fileId: string): Promise<void> {
    await request<null>('DELETE', `/files/${encodeURIComponent(fileId)}`);
  },

  async getFileUrl(fileId: string, options?: { inline?: boolean }): Promise<{
    file_id: string;
    filename: string;
    size: number;
    content_type: string;
    url: string;
    expires_at: number;
  }> {
    const res = await request<{
      file_id: string;
      filename: string;
      size: number;
      content_type: string;
      url: string;
      expires_at: number;
    }>('GET', `/files/${encodeURIComponent(fileId)}/url`, {
      query: options?.inline ? { inline: '1' } : undefined,
    });
    return res.data;
  },

  async rebuildIndex(input: { user_uuid?: string } = {}): Promise<{ job_id: string }> {
    const res = await request<{ job_id: string }>('POST', '/admin/index-rebuild', {
      body: input.user_uuid ? { user_uuid: input.user_uuid } : {},
    });
    return res.data;
  },

  async getJob(jobId: string): Promise<Job> {
    const res = await request<Job>('GET', `/jobs/${encodeURIComponent(jobId)}`);
    return res.data;
  },

  async getGraph(options?: ApiOptions): Promise<GraphData> {
    const res = await request<GraphData>('GET', '/graph', { signal: options?.signal });
    return res.data;
  },

  async getPublicNote(token: string, options?: ApiOptions): Promise<PublicNote> {
    const res = await request<PublicNote>('GET', `/public/notes/${encodeURIComponent(token)}`, {
      signal: options?.signal,
      anonymous: true,
    });
    return res.data;
  },
};
