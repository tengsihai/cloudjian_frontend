import { ApiError } from './errors';
import { regionOfIp } from './ipLocation';
import { parseWikiLinks } from './wikiLinks';
import { fileIdsInContent } from './embeds';
import { storageRead, storageSet } from './storage';
import type {
  AccessLogItem,
  ApiKeyCreateInput,
  ApiKeyCreated,
  ApiKeyExpiresIn,
  ApiKeyItem,
  ApiKeyListResult,
  ApiKeyScope,
  ApiKeyUpdateInput,
  ApiOptions,
  AssetItem,
  AdminUser,
  DirItem,
  FileItem,
  GraphData,
  Job,
  Level,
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
  ShareLink,
  TrashItem,
  TrashPage,
  VersionDetail,
  VersionItem,
} from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 顶层不执行 Date.now() / new Map() / join 等副作用，生产构建才能整块剔除 mock 模块。
let seedNow: number | null = null;
function seedT() {
  return (seedNow ??= Date.now());
}
function dbKey() {
  return ['cloudjian', 'mock', 'v1'].join('.');
}
/** mock 模式下的占位 PDF，用于走通任务中心与自动下载。 */
const MOCK_PDF_URL =
  'data:application/pdf;base64,JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCAzMDAgMjAwXS9Db250ZW50cyA0IDAgUi9SZXNvdXJjZXM8PC9Gb250PDwvRjEgNSAwIFI+Pj4+Pj4KZW5kb2JqCjQgMCBvYmoKPDwvTGVuZ3RoIDQ5Pj5zdHJlYW0KQlQgL0YxIDE0IFRmIDQwIDEwMCBUZCAoQ2xvdWRKaWFuIFBERiBtb2NrKSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwvVHlwZS9Gb250L1N1YnR5cGUvVHlwZTEvQmFzZUZvbnQvSGVsdmV0aWNhPj4KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU0IDAwMDAwIG4gCjAwMDAwMDAxMDUgMDAwMDAgbiAKMDAwMDAwMDIxNyAwMDAwMCBuIAowMDAwMDAwMzEzIDAwMDAwIG4gCnRyYWlsZXIKPDwvU2l6ZSA2L1Jvb3QgMSAwIFI+PgpzdGFydHhyZWYKMzc2CiUlRU9GCg==';

interface MockNote {
  note_id: string;
  slug: string;
  title: string;
  category_path: string;
  tags: string[];
  lang: string;
  public_token: string | null;
  /** null 表示链接永不过期；无链接时忽略。 */
  public_expires_at: number | null;
  created_at: number;
  updated_at: number;
  version: number;
  content: string;
  owner_uuid: string;
  owner_name: string;
  etag: string;
}

interface TrashedDir {
  path: string;
  name: string;
  deleted_at: number;
}

interface MockDb {
  me: { user_uuid: string; username: string; role: 'admin' | 'user' };
  profile: Profile;
  /** 偏好版本号，mock 用它生成与后端一致的 ETag，并校验 If-Match。 */
  profileVersion?: number;
  users: AdminUser[];
  notes: MockNote[];
  assets: Record<string, MockAsset>;
  trashedNotes: MockNote[];
  trashedDirs: TrashedDir[];
  /** 显式创建的空笔记本（真实后端靠 .dir_meta.json 存在，mock 用这份列表兜住）。 */
  dirs: string[];
  /** 笔记本图标（path → emoji）。 */
  dirIcons?: Record<string, string>;
  /** 笔记本描述（path → description）。 */
  dirDescriptions?: Record<string, string>;
  shares: ShareItem[];
  versions: Record<string, VersionDetail[]>;
  jobs: Job[];
  /** 笔记访问记录（安全设置页展示）。 */
  accessLogs: AccessLogItem[];
  /** MCP API Key（个人设置展示；mock 不保存明文）。 */
  apiKeys?: ApiKeyItem[];
}

interface MockAsset {
  asset_id: string;
  owner_uuid: string;
  note_id: string;
  filename: string;
  content_type: string;
  size: number;
  preview_url: string;
  created_at: number;
  ref_count: number;
  public_ref_count: number;
  url: string | null;
}

const me = { user_uuid: 'u-me', username: 'zhang.wei', role: 'admin' as const };

interface MockFileEntry {
  item: FileItem;
  url: string;
}

let mockFileStore: Map<string, MockFileEntry> | null = null;
function mockFiles() {
  return (mockFileStore ??= new Map());
}
let mockFileSeq = 0;

function etagOf(version: number) {
  return `"v${version}"`;
}

function defaultAccessLogs(): AccessLogItem[] {
  const now = Date.now();
  return [
    { log_id: 'al-1', app: '云笺 Web', accessed_at: now - HOUR, ip: '203.0.113.10', location: '日本 · 东京' },
    { log_id: 'al-2', app: '云笺 iOS', accessed_at: now - DAY, ip: '198.51.100.24', location: '中国 · 上海' },
    { log_id: 'al-3', app: '云笺 Web', accessed_at: now - 2 * DAY, ip: '192.0.2.33', location: '中国 · 北京' },
    { log_id: 'al-4', app: '云笺 桌面端', accessed_at: now - 4 * DAY, ip: '203.0.113.10', location: '日本 · 东京' },
    { log_id: 'al-5', app: '云笺 Android', accessed_at: now - 9 * DAY, ip: '100.64.12.8', location: '中国 · 深圳' },
  ];
}

function note(
  input: Omit<MockNote, 'etag' | 'public_expires_at'> & {
    etag?: string;
    public_expires_at?: number | null;
  },
): MockNote {
  return {
    public_expires_at: null,
    ...input,
    etag: input.etag ?? etagOf(input.version),
  };
}

function seed(): MockDb {
  const notes: MockNote[] = [
    note({
      note_id: 'n-1',
      slug: '2026-Q4-华东区客户拜访纪要',
      title: '2026 Q4 华东区客户拜访纪要（第三轮）与后续跟进计划',
      category_path: '工作/2026/Q4/客户项目',
      tags: ['客户拜访', 'Q4', '纪要'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 9 * DAY,
      updated_at: seedT() - 2 * HOUR,
      version: 12,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content:
        '# 2026 Q4 华东区客户拜访纪要\n\n## 结论\n\n- 先做最小闭环，再补自动化。\n- 客户最关心的是权限边界与审计记录。\n\n## 跟进\n\n1. 本周五前给出共享笔记本的只读方案。\n2. 下周补一版导出样例。\n\n> 参会人：张伟、李娜、王博\n\n相关：[[Security Review Follow-ups]]',
    }),
    note({
      note_id: 'n-2',
      slug: '技术调研-S3-预签名-URL',
      title: '技术调研：S3 预签名 URL 与私有图迁移方案',
      category_path: '工作/技术调研',
      tags: ['架构', 'S3'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 12 * DAY,
      updated_at: seedT() - DAY,
      version: 5,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content:
        '# S3 预签名 URL\n\n- 上传走 `PUT` 预签名，不经过 Lambda。\n- 私有图读取走 5 分钟签名地址。\n- 公开图走 CDN，路径固定。\n\n## 待确认\n\n- 批量换签的上限。',
    }),
    note({
      note_id: 'n-3',
      slug: '周会纪要-11-月第-4-周',
      title: '周会纪要 · 11 月第 4 周',
      category_path: '工作',
      tags: ['周会'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 4 * DAY,
      updated_at: seedT() - 2 * DAY,
      version: 3,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content: '# 周会纪要\n\n- 本周完成登录与笔记主流程。\n- 下周进入共享与回收站。',
    }),
    note({
      note_id: 'n-4',
      slug: '读书笔记-卡片笔记写作法',
      title: '读书笔记 ·《卡片笔记写作法》',
      category_path: '个人笔记',
      tags: ['阅读'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 20 * DAY,
      updated_at: seedT() - 8 * DAY,
      version: 2,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content: '# 卡片笔记写作法\n\n把想法写成独立的卡片，再让卡片之间发生连接。',
    }),
    note({
      note_id: 'n-5',
      slug: '产品需求-版本历史',
      title: '产品需求：版本历史、并排对比与回滚规则',
      category_path: '工作/产品',
      tags: ['PRD', '版本'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 15 * DAY,
      updated_at: seedT() - 6 * DAY,
      version: 7,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content:
        '# 版本历史\n\n- 每次保存产生一个历史版本。\n- 对比固定并排双栏。\n- 回滚前自动保存当前内容。',
    }),
    note({
      note_id: 'n-6',
      slug: '出差报销与发票清单',
      title: '出差报销与发票清单（10 月）',
      category_path: '个人笔记',
      tags: ['行政'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 30 * DAY,
      updated_at: seedT() - 10 * DAY,
      version: 1,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content: '# 报销清单\n\n- 高铁票 2 张\n- 酒店 3 晚',
    }),
    note({
      note_id: 'n-7',
      slug: 'Security-Review-Follow-ups',
      title: 'Security Review Follow-ups',
      category_path: '工作/2026/Q4/客户项目',
      tags: ['security'],
      lang: 'en',
      public_token: null,
      created_at: seedT() - 7 * DAY,
      updated_at: seedT() - 3 * DAY,
      version: 4,
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      content:
        '# Security review\n\n- Confirm token audience.\n- Add audit log fields.\n\n相关：[[2026 Q4 华东区客户拜访纪要（第三轮）与后续跟进计划]]',
    }),
    note({
      note_id: 'n-s1',
      slug: '合作方安全评审记录',
      title: '合作方安全评审记录',
      category_path: '协作/评审',
      tags: ['安全', '评审'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 6 * DAY,
      updated_at: seedT() - 5 * HOUR,
      version: 3,
      owner_uuid: 'u-li',
      owner_name: 'li.na',
      content: '# 安全评审记录\n\n- 只读共享给项目成员。\n- 敏感字段不进入导出。',
    }),
    note({
      note_id: 'n-s2',
      slug: '项目A-对接清单',
      title: '项目A 对接清单',
      category_path: '协作/项目A',
      tags: ['项目A'],
      lang: 'zh-CN',
      public_token: null,
      created_at: seedT() - 5 * DAY,
      updated_at: seedT() - 4 * HOUR,
      version: 2,
      owner_uuid: 'u-li',
      owner_name: 'li.na',
      content: '# 项目A 对接清单\n\n- [x] 确认接口人\n- [ ] 确认验收标准\n- [ ] 排期',
    }),
    note({
      note_id: 'n-p1',
      slug: '公开示例-如何做周复盘',
      title: '公开示例：如何做周复盘',
      category_path: '公开/方法',
      tags: ['复盘', '公开'],
      lang: 'zh-CN',
      public_token: ['pub', 'demo', '2026'].join('_'),
      created_at: seedT() - 11 * DAY,
      updated_at: seedT() - 9 * DAY,
      version: 2,
      owner_uuid: 'u-li',
      owner_name: 'li.na',
      content:
        '# 如何做周复盘\n\n1. 这周做成了什么？\n2. 哪里卡住了？\n3. 下周最重要的一件事是什么？',
    }),
  ];

  const shares: ShareItem[] = [
    {
      share_id: 's-1',
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      grantee_uuid: 'u-wang',
      grantee_name: 'wang.bo',
      target_type: 'note',
      target_note_id: 'n-1',
      target_dir: null,
      level: 'edit',
      created_at: seedT() - 2 * DAY,
    },
    {
      share_id: 's-2',
      owner_uuid: 'u-li',
      owner_name: 'li.na',
      grantee_uuid: me.user_uuid,
      grantee_name: me.username,
      target_type: 'dir',
      target_note_id: null,
      target_dir: '协作/项目A',
      level: 'edit',
      created_at: seedT() - 3 * DAY,
    },
    {
      share_id: 's-3',
      owner_uuid: 'u-li',
      owner_name: 'li.na',
      grantee_uuid: me.user_uuid,
      grantee_name: me.username,
      target_type: 'note',
      target_note_id: 'n-s1',
      target_dir: null,
      level: 'read',
      created_at: seedT() - 4 * DAY,
    },
    {
      share_id: 's-4',
      owner_uuid: me.user_uuid,
      owner_name: me.username,
      grantee_uuid: 'u-li',
      grantee_name: 'li.na',
      target_type: 'dir',
      target_note_id: null,
      target_dir: '工作/技术调研',
      level: 'read',
      created_at: seedT() - 1 * DAY,
    },
  ];

  const versions: Record<string, VersionDetail[]> = {
    'n-1': [
      {
        ts: seedT() - 2 * HOUR,
        version: 12,
        size: 460,
        author: 'zhang.wei',
        content:
          '# 2026 Q4 华东区客户拜访纪要\n\n## 结论\n\n- 先做最小闭环，再补自动化。\n- 客户最关心的是权限边界与审计记录。',
      },
      {
        ts: seedT() - 3 * DAY,
        version: 11,
        size: 380,
        author: 'zhang.wei',
        content: '# 2026 Q4 华东区客户拜访纪要\n\n- 初次拜访完成。\n- 待补权限方案。',
      },
    ],
    'n-2': [
      {
        ts: seedT() - DAY,
        version: 5,
        size: 320,
        author: 'zhang.wei',
        content: '# S3 预签名 URL\n\n- 上传走 PUT 预签名。\n- 私有图 5 分钟签名。',
      },
    ],
    'n-s2': [
      {
        ts: seedT() - 4 * HOUR,
        version: 2,
        size: 220,
        author: 'li.na',
        content: '# 项目A 对接清单\n\n- [x] 确认接口人\n- [ ] 确认验收标准',
      },
    ],
  };

  return {
    me,
    profile: {
      ui_lang: 'zh-CN',
      nickname: '张伟',
      tz: 'Asia/Shanghai',
      theme: 'system',
      editor_mode: 'wysiwyg',
      list_sort: 'updated',
      page_size: 20,
      avatar: null,
    },
    profileVersion: 1,
    users: [
      {
        user_uuid: me.user_uuid,
        username: me.username,
        email: 'zhang.wei@example.com',
        role: 'admin',
        status: 'active',
        created_at: seedT() - 120 * DAY,
        last_login_at: seedT() - HOUR,
        last_login_ip: '203.0.113.10',
        last_login_region: '日本 · 东京',
      },
      {
        user_uuid: 'u-li',
        username: 'li.na',
        email: 'li.na@example.com',
        role: 'user',
        status: 'active',
        created_at: seedT() - 90 * DAY,
        last_login_at: seedT() - 3 * HOUR,
        last_login_ip: '198.51.100.24',
        last_login_region: '中国 · 上海',
      },
      {
        user_uuid: 'u-wang',
        username: 'wang.bo',
        email: 'wang.bo@example.com',
        role: 'user',
        status: 'active',
        created_at: seedT() - 60 * DAY,
        last_login_at: seedT() - DAY,
        last_login_ip: '192.0.2.33',
        last_login_region: '中国 · 北京',
      },
      {
        user_uuid: 'u-chen',
        username: 'chen.yu',
        email: 'chen.yu@example.com',
        role: 'user',
        status: 'disabled',
        created_at: seedT() - 45 * DAY,
        last_login_at: seedT() - 20 * DAY,
        last_login_ip: '198.51.100.77',
        last_login_region: '中国 · 上海',
      },
      {
        user_uuid: 'u-zhao',
        username: 'zhao.min',
        email: 'zhao.min@example.com',
        role: 'user',
        status: 'deleting',
        created_at: seedT() - 30 * DAY,
        last_login_at: seedT() - 6 * DAY,
        last_login_ip: '203.0.113.88',
        last_login_region: '日本 · 东京',
        progress: { done: 3, total: 8 },
      },
    ],
    notes,
    trashedNotes: [
      note({
        note_id: 'n-t1',
        slug: '旧版发布检查清单',
        title: '旧版发布检查清单',
        category_path: '工作/旧项目',
        tags: ['发布'],
        lang: 'zh-CN',
        public_token: null,
        created_at: seedT() - 40 * DAY,
        updated_at: seedT() - 20 * DAY,
        version: 2,
        owner_uuid: me.user_uuid,
        owner_name: me.username,
        content: '# 旧版发布检查清单\n\n- [x] 回归\n- [ ] 灰度',
      }),
    ],
    trashedDirs: [{ path: '工作/旧项目/归档', name: '归档', deleted_at: seedT() - 5 * DAY }],
    dirs: [],
    shares,
    versions,
    jobs: [],
    accessLogs: defaultAccessLogs(),
    assets: {},
  };
}

let memoryDb: MockDb | null = null;
let memoryOnlyDb = false;

function hydrateDb(db: MockDb): MockDb {
  db.assets ??= {};
  db.dirs ??= [];
  db.dirIcons ??= {};
  for (const note of db.notes ?? []) {
    note.public_expires_at ??= null;
  }
  if (!db.accessLogs?.length) db.accessLogs = defaultAccessLogs();
  db.apiKeys ??= [];
  db.profile.nickname ??= null;
  db.profileVersion ??= 1;
  for (const asset of Object.values(db.assets ?? {})) {
    if (asset.preview_url.startsWith('data:')) {
      objectUrls().set(asset.asset_id, asset.preview_url);
    }
  }
  return db;
}

function freshDb(): MockDb {
  return hydrateDb(seed());
}

function loadDb(): MockDb {
  if (!memoryOnlyDb) {
    const read = storageRead(dbKey());
    if (read.ok) {
      if (read.value) {
        try {
          const db = JSON.parse(read.value) as MockDb;
          memoryDb = hydrateDb(db);
          return memoryDb;
        } catch {
          // ignore corrupt local mock state
        }
      }
      const db = freshDb();
      memoryDb = db;
      saveDb(db);
      return db;
    }
    // 本地存储不可用：回退到内存库，保证 mock 模式仍可操作。
    memoryOnlyDb = true;
  }
  if (!memoryDb) memoryDb = freshDb();
  return memoryDb;
}

function saveDb(db: MockDb) {
  memoryDb = db;
  if (memoryOnlyDb) return;
  if (!storageSet(dbKey(), JSON.stringify(db))) memoryOnlyDb = true;
}

function delay(ms = 160) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function mockUlid() {
  let out = '';
  for (let i = 0; i < 26; i += 1) {
    out += ULID_ALPHABET[Math.floor(Math.random() * ULID_ALPHABET.length)];
  }
  return out;
}

const API_KEY_EXPIRY_DAYS: Record<Exclude<ApiKeyExpiresIn, 'never'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '180d': 180,
  '365d': 365,
};

function mockApiKeyId() {
  let out = '';
  for (let i = 0; i < 16; i += 1) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

function mockApiKeySecret() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < 32; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

function validateMockApiKeyName(value: unknown): string {
  if (typeof value !== 'string') throw new ApiError(400, 'API Key 设置不合法', 'API_KEY_FIELD_INVALID');
  const name = value.trim();
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 64 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new ApiError(400, 'API Key 设置不合法', 'API_KEY_FIELD_INVALID');
  }
  return name;
}

function validateMockApiKeyScopes(value: unknown): ApiKeyScope[] {
  if (Array.isArray(value) && value.length === 1 && value[0] === 'read') return ['read'];
  if (Array.isArray(value) && value.length === 2 && value[0] === 'read' && value[1] === 'write') {
    return ['read', 'write'];
  }
  throw new ApiError(400, 'API Key 设置不合法', 'API_KEY_FIELD_INVALID');
}

function validateMockApiKeyExpiresIn(value: unknown): ApiKeyExpiresIn {
  if (value === 'never' || (typeof value === 'string' && value in API_KEY_EXPIRY_DAYS)) {
    return value as ApiKeyExpiresIn;
  }
  throw new ApiError(400, 'API Key 设置不合法', 'API_KEY_FIELD_INVALID');
}

function mockApiKeyExpiresAt(expiresIn: ApiKeyExpiresIn, now: number, current: number | null): number | null {
  if (expiresIn === 'never') return null;
  const base = current !== null && current > now ? current : now;
  return base + API_KEY_EXPIRY_DAYS[expiresIn] * DAY;
}

const MOCK_CDN_BASE = 'https://cdn.cloudjian.mock';

function mockAssetUrl(asset: Pick<MockAsset, 'owner_uuid' | 'note_id' | 'asset_id' | 'filename'>) {
  const filename = encodeURIComponent(asset.filename || 'image');
  return `${MOCK_CDN_BASE}/users/${asset.owner_uuid}/assets/public/${asset.note_id}/${asset.asset_id}/${filename}`;
}

const ASSET_CDN_ID_PATTERN = /\/assets\/(?:public|private)\/[^/\s"')]+\/([0-9A-HJKMNP-TV-Z]{26})\//gi;
const ASSET_CDN_URL_PATTERN =
  /https?:\/\/[^\s"'()#<>]+\/assets\/(?:public|private)\/[^\s"'()#<>/]+\/([0-9A-HJKMNP-TV-Z]{26})\/[^\s"'()#<>]*/gi;

function assetIdsInContent(content: string) {
  const ids = new Set<string>();
  for (const match of content.matchAll(ASSET_CDN_ID_PATTERN)) {
    ids.add(match[1].toUpperCase());
  }
  return Array.from(ids);
}

let objectUrlStore: Map<string, string> | null = null;
function objectUrls() {
  return (objectUrlStore ??= new Map());
}

function assetUrl(asset: MockAsset) {
  return objectUrls().get(asset.asset_id) ?? (asset.preview_url || null);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

function updateAssetRefs(db: MockDb) {
  const usage = new Map<string, { note_ids: Set<string>; public_note_ids: Set<string> }>();

  for (const item of db.notes) {
    for (const assetId of assetIdsInContent(item.content)) {
      const entry = usage.get(assetId) ?? { note_ids: new Set<string>(), public_note_ids: new Set<string>() };
      entry.note_ids.add(item.note_id);
      // 图片一律存公开区，所有引用都算公开引用。
      entry.public_note_ids.add(item.note_id);
      usage.set(assetId, entry);
    }
  }

  for (const asset of Object.values(db.assets)) {
    const refs = usage.get(asset.asset_id);
    asset.ref_count = refs?.note_ids.size ?? 0;
    asset.public_ref_count = refs?.public_note_ids.size ?? 0;
  }
}

function resolveAssetUrls(db: MockDb, content: string) {
  return content.replace(ASSET_CDN_URL_PATTERN, (match, assetId: string) => {
    const asset = db.assets[assetId.toUpperCase()];
    return asset ? assetUrl(asset) ?? match : match;
  });
}

/** 公开笔记里嵌入的本地音视频附件替换为 mock 对象 URL，模拟服务端内联解析。 */
function resolveMockMediaFileSrcs(content: string) {
  return content.replace(
    /(<(?:video|audio|source)\b[^>]*?\bsrc\s*=\s*["'])\/files\/([^"']+)(["'])/gi,
    (match, before: string, fileId: string, after: string) => {
      const entry = mockFiles().get(fileId);
      const contentType = entry?.item.content_type.toLowerCase() ?? '';
      const isMedia = contentType.startsWith('video/') || contentType.startsWith('audio/');
      return entry?.url && isMedia ? `${before}${entry.url}${after}` : match;
    },
  );
}

function basename(path: string) {
  return path.split('/').filter(Boolean).pop() ?? path;
}

function dirname(path: string) {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

function under(path: string, root: string) {
  return path === root || path.startsWith(`${root}/`);
}

function relativeTo(path: string, root: string) {
  if (!root) return path;
  if (path === root) return '';
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : null;
}

function slugify(title: string) {
  return (
    title
      .trim()
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, '-')
      .slice(0, 64) || '未命名笔记'
  );
}

function activeShareLink(item: MockNote): ShareLink | null {
  if (!item.public_token) return null;
  if (item.public_expires_at != null && item.public_expires_at <= Date.now()) return null;
  return { token: item.public_token, expires_at: item.public_expires_at };
}

function toSummary(db: MockDb, item: MockNote, share?: ShareItem | null): NoteSummary {
  const level: Level = item.owner_uuid === db.me.user_uuid ? 'owner' : share?.level ?? 'read';
  const relativePath =
    level === 'owner'
      ? item.category_path
      : share?.target_type === 'dir'
        ? relativeTo(item.category_path, share.target_dir ?? '')
        : null;
  return {
    note_id: item.note_id,
    title: item.title,
    slug: item.slug,
    category_path: item.category_path,
    relative_path: relativePath,
    share_root_name:
      level === 'owner' || share?.target_type !== 'dir' || !share.target_dir
        ? null
        : basename(share.target_dir),
    share_id: share?.share_id ?? null,
    level,
    owner_name: level === 'owner' ? null : item.owner_name,
    tags: item.tags,
    created_at: item.created_at,
    updated_at: item.updated_at,
    version: item.version,
    share_link: level === 'owner' ? activeShareLink(item) : null,
    own_share: db.shares.some((entry) => entry.owner_uuid === db.me.user_uuid && entry.target_note_id === item.note_id),
  };
}

function toDetail(db: MockDb, item: MockNote, share?: ShareItem | null): NoteDetail {
  return {
    ...toSummary(db, item, share),
    owner_name: item.owner_uuid === db.me.user_uuid ? null : item.owner_name,
    updated_by: item.owner_uuid,
    updated_by_name: item.owner_name,
    contributors: [{ user_uuid: item.owner_uuid, username: item.owner_name }],
    lang: item.lang,
    created_at: item.created_at,
    content: item.content,
  };
}

function accessFor(db: MockDb, noteId: string): { item: MockNote; share: ShareItem | null } {
  const item = db.notes.find((entry) => entry.note_id === noteId);
  if (!item) {
    throw new ApiError(404, '笔记不存在或已删除', 'NOTE_NOT_FOUND');
  }
  if (item.owner_uuid === db.me.user_uuid) {
    return { item, share: null };
  }
  const candidates = db.shares
    .filter(
      (share) =>
        share.grantee_uuid === db.me.user_uuid &&
        share.owner_uuid === item.owner_uuid &&
        (share.target_note_id === noteId ||
          (share.target_type === 'dir' && !!share.target_dir && under(item.category_path, share.target_dir))),
    )
    .sort((a, b) => (a.level === 'edit' ? -1 : 1) - (b.level === 'edit' ? -1 : 1));
  const share = candidates[0] ?? null;
  if (!share) {
    throw new ApiError(403, '没有该笔记的访问权限', 'SHARE_FORBIDDEN');
  }
  return { item, share };
}

function requireEdit(db: MockDb, noteId: string) {
  const { item, share } = accessFor(db, noteId);
  const level = item.owner_uuid === db.me.user_uuid ? 'owner' : share?.level;
  if (level !== 'owner' && level !== 'edit') {
    throw new ApiError(403, '没有该笔记的写权限', 'NOTE_FORBIDDEN');
  }
  return { item, share };
}

function incomingShares(db: MockDb) {
  return db.shares.filter((share) => share.grantee_uuid === db.me.user_uuid);
}

function outgoingShares(db: MockDb) {
  return db.shares.filter((share) => share.owner_uuid === db.me.user_uuid);
}

function dirPaths(notes: MockNote[]) {
  const set = new Set<string>();
  for (const item of notes) {
    const parts = item.category_path.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i += 1) {
      set.add(parts.slice(0, i).join('/'));
    }
  }
  return set;
}

/** 自己的笔记本集合：笔记路径推导 + 显式创建的空笔记本。 */
function ownDirPaths(db: MockDb): Set<string> {
  const own = db.notes.filter((item) => item.owner_uuid === db.me.user_uuid);
  const set = dirPaths(own);
  for (const dir of db.dirs ?? []) {
    const parts = dir.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i += 1) {
      set.add(parts.slice(0, i).join('/'));
    }
  }
  return set;
}

function sharedItems(db: MockDb, share: ShareItem, path: string, depth: number): DirItem[] {
  if (share.target_type === 'note') {
    return [];
  }
  const root = share.target_dir ?? '';
  const ownerNotes = db.notes.filter((item) => item.owner_uuid === share.owner_uuid && under(item.category_path, root));
  const allDirs = dirPaths(ownerNotes);
  const directDirs = [...allDirs].filter((dir) => dir !== path && dirname(dir) === path && under(dir, root));
  const directNotes = ownerNotes.filter((item) => item.category_path === path);
  const items: DirItem[] = [];

  for (const dir of directDirs) {
    const rel = relativeTo(dir, root);
    if (rel === null) continue;
    items.push({
      path: dir,
      relative_path: rel,
      share_root_name: basename(root),
      share_id: share.share_id,
      owner_name: share.owner_name,
      level: share.level,
      name: basename(dir),
      type: 'dir',
      note_id: null,
      updated_at: share.created_at,
      has_children: [...allDirs].some((candidate) => candidate.startsWith(`${dir}/`)) ||
        ownerNotes.some((item) => item.category_path.startsWith(`${dir}/`)),
    });
  }

  for (const item of directNotes) {
    const relDir = relativeTo(item.category_path, root) ?? '';
    const rel = relDir ? `${relDir}/${item.slug}.md` : `${item.slug}.md`;
    items.push({
      path: `${item.category_path}/${item.slug}.md`,
      relative_path: rel,
      share_root_name: basename(root),
      share_id: share.share_id,
      owner_name: share.owner_name,
      level: share.level,
      name: `${item.slug}.md`,
      title: item.title,
      type: 'note',
      note_id: item.note_id,
      updated_at: item.updated_at,
      has_children: false,
    });
  }

  return items
    .filter((item) => {
      const rel = relativeTo(item.path, path);
      return rel !== null && rel !== '' && rel.split('/').length <= depth;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

const VERSION_MERGE_WINDOW_MS = 10 * 60 * 1000;
const MAX_MOCK_VERSIONS = 50;

/** 与后端 save_version_snapshot 一致：10 分钟窗口内覆盖最新版本，新增时保留最近 50 条。 */
function pushMockVersion(db: MockDb, item: MockNote, now: number) {
  const list = db.versions[item.note_id] ?? [];
  const snapshot = {
    version: item.version,
    size: new Blob([item.content]).size,
    author: item.owner_name,
    content: item.content,
  };
  const latest = list[0];
  if (latest && now - latest.ts < VERSION_MERGE_WINDOW_MS) {
    db.versions[item.note_id] = [{ ...snapshot, ts: latest.ts }, ...list.slice(1)];
    return;
  }
  const ts = latest ? Math.max(now, latest.ts + 1) : now;
  db.versions[item.note_id] = [{ ...snapshot, ts }, ...list].slice(0, MAX_MOCK_VERSIONS);
}

export const mockApi = {
  async getProfile(): Promise<ProfileDetail> {
    await delay();
    const db = loadDb();
    return { ...db.profile, etag: String(db.profileVersion ?? 1) };
  },

  async updateProfile(patch: Partial<Profile>, etag: string | null = null): Promise<ProfileDetail> {
    await delay();
    const db = loadDb();
    const currentEtag = String(db.profileVersion ?? 1);
    if (etag && etag !== currentEtag) {
      throw new ApiError(412, '设置已被修改，请刷新', 'PROFILE_CONFLICT');
    }
    db.profile = { ...db.profile, ...patch };
    if (patch.nickname !== undefined) {
      db.profile.nickname = patch.nickname?.trim() ? patch.nickname.trim() : null;
    }
    db.profileVersion = (db.profileVersion ?? 1) + 1;
    saveDb(db);
    return { ...db.profile, etag: String(db.profileVersion) };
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
    _options?: ApiOptions,
  ): Promise<{ items: DirItem[] }> {
    await delay();
    const db = loadDb();
    const scope = params.scope ?? 'mine';
    const path = params.path ?? '';
    const depth = params.depth ?? 1;
    const sort = params.sort ?? 'name';
    const direction = params.sort_dir === 'desc' ? -1 : 1;
    const collator = new Intl.Collator(db.profile.ui_lang);
    const itemTime = (item: DirItem, key: 'created' | 'updated') =>
      key === 'created' ? item.created_at ?? item.updated_at : item.updated_at;
    const compare = (a: DirItem, b: DirItem) => {
      const value =
        sort === 'name'
          ? collator.compare(a.title?.trim() || a.name, b.title?.trim() || b.name)
          : itemTime(a, sort) - itemTime(b, sort);
      return value * direction;
    };

    if (scope === 'mine') {
      const own = db.notes.filter((item) => item.owner_uuid === db.me.user_uuid);
      const allDirs = ownDirPaths(db);
      const directDirs = [...allDirs].filter((dir) => dir !== path && dirname(dir) === path);
      const directNotes = own.filter((item) => item.category_path === path);
      const items: DirItem[] = [];
      for (const dir of directDirs) {
        const dirNotes = own.filter((item) => under(item.category_path, dir));
        items.push({
          path: dir,
          created_at: Math.min(...dirNotes.map((item) => item.created_at), seedT()),
          relative_path: dir,
          share_root_name: null,
          share_id: null,
          owner_name: null,
          level: 'owner',
          name: basename(dir),
          icon: db.dirIcons?.[dir] ?? null,
          type: 'dir',
          note_id: null,
          updated_at: dirNotes.reduce((latest, item) => Math.max(latest, item.updated_at), seedT()),
          has_children:
            [...allDirs].some((candidate) => candidate.startsWith(`${dir}/`)) ||
            own.some((item) => item.category_path.startsWith(`${dir}/`)),
        });
      }
      for (const item of directNotes) {
        items.push({
          path: `${item.category_path}/${item.slug}.md`,
          relative_path: `${item.category_path}/${item.slug}.md`,
          share_root_name: null,
          share_id: null,
          owner_name: null,
          level: 'owner',
          name: `${item.slug}.md`,
          title: item.title,
          type: 'note',
          note_id: item.note_id,
          created_at: item.created_at,
          updated_at: item.updated_at,
          has_children: false,
        });
      }
      return {
        items: items
          .filter((item) => {
            const rel = relativeTo(item.path, path);
            return rel !== null && rel !== '' && rel.split('/').length <= depth;
          })
          .sort(compare),
      };
    }

    const shares = incomingShares(db);
    if (!path) {
      const roots: DirItem[] = [];
      for (const share of shares) {
        if (share.target_type === 'dir' && share.target_dir) {
          roots.push({
            path: share.target_dir,
            relative_path: '',
            share_root_name: basename(share.target_dir),
            share_id: share.share_id,
            owner_name: share.owner_name,
            level: share.level,
            name: basename(share.target_dir),
            type: 'dir',
            note_id: null,
            updated_at: share.created_at,
            has_children: db.notes.some(
              (item) => item.owner_uuid === share.owner_uuid && item.category_path.startsWith(`${share.target_dir}/`),
            ),
          });
        } else if (share.target_type === 'note' && share.target_note_id) {
          const item = db.notes.find((entry) => entry.note_id === share.target_note_id);
          if (!item) continue;
          roots.push({
            path: `${item.category_path}/${item.slug}.md`,
            relative_path: null,
            share_root_name: null,
            share_id: share.share_id,
            owner_name: share.owner_name,
            level: share.level,
            name: `${item.slug}.md`,
            title: item.title,
            type: 'note',
            note_id: item.note_id,
            updated_at: item.updated_at,
            has_children: false,
          });
        }
      }
      return { items: roots.sort(compare) };
    }

    const share = shares.find((entry) => entry.share_id === params.share_id);
    if (!share) {
      throw new ApiError(403, '没有该共享的访问权限', 'SHARE_FORBIDDEN');
    }
    if (!under(path, share.target_dir ?? '')) {
      throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');
    }
    return { items: sharedItems(db, share, path, depth).sort(compare) };
  },

  async getNotes(
    params: {
      category_path?: string;
      scope?: 'mine' | 'shared';
      /** 当前用户的全部笔记（忽略 category_path） */
      all?: boolean;
      include?: 'snippet';
      sort?: 'updated' | 'created' | 'title';
      sort_dir?: 'asc' | 'desc';
      locale?: 'zh-CN' | 'en' | 'ja';
      tag?: string;
      page?: number;
      page_size?: number;
    },
    _options?: ApiOptions,
  ): Promise<NotePage> {
    await delay();
    const db = loadDb();
    const category = params.category_path ?? '';
    const sort = params.sort ?? db.profile.list_sort;
    const direction =
      params.sort_dir === 'asc'
        ? 1
        : params.sort_dir === 'desc'
          ? -1
          : sort === 'title'
            ? 1
            : -1;
    const page = params.page ?? 1;
    const pageSize = params.page_size ?? db.profile.page_size;
    const entries: Array<{ item: MockNote; share: ShareItem | null }> = [];
    if (params.scope === 'shared') {
      const byId = new Map<string, { item: MockNote; share: ShareItem }>();
      for (const share of db.shares) {
        if (share.grantee_uuid !== db.me.user_uuid) continue;
        const matched =
          share.target_type === 'note'
            ? db.notes.filter((item) => item.note_id === share.target_note_id)
            : db.notes.filter((item) => under(item.category_path, share.target_dir ?? ''));
        for (const item of matched) {
          if (params.tag && !item.tags.includes(params.tag)) continue;
          const existing = byId.get(item.note_id);
          if (existing && (existing.share.level === 'edit' || share.level !== 'edit')) continue;
          byId.set(item.note_id, { item, share });
        }
      }
      entries.push(...byId.values());
    } else {
      for (const item of db.notes) {
        if (item.owner_uuid !== db.me.user_uuid) continue;
        if (!params.all && item.category_path !== category) continue;
        if (params.tag && !item.tags.includes(params.tag)) continue;
        entries.push({ item, share: null });
      }
    }
    const collator = new Intl.Collator(params.locale ?? db.profile.ui_lang);
    entries.sort((a, b) => {
      const value =
        sort === 'title'
          ? collator.compare(a.item.title, b.item.title)
          : sort === 'created'
            ? a.item.created_at - b.item.created_at
            : a.item.updated_at - b.item.updated_at;
      return value * direction;
    });
    const start = (page - 1) * pageSize;
    return {
      items: entries.slice(start, start + pageSize).map(({ item, share }) => ({
        ...toSummary(db, item, share),
        ...(params.include === 'snippet'
          ? {
              snippet: item.content
                .replace(/```[\s\S]*?```/g, ' ')
                .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
                .replace(/^\s*#{1,6}\s+/gm, '')
                .replace(/^\s*(?:[-*+]\s+|\d+\.\s+)/gm, '')
                .replace(/[*_~`>]/g, '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 160),
            }
          : {}),
      })),
      page,
      page_size: pageSize,
      has_more: entries.length > page * pageSize,
    };
  },

  async getNote(noteId: string, _options?: ApiOptions): Promise<NoteDetail & { etag: string }> {
    await delay();
    const db = loadDb();
    const { item, share } = accessFor(db, noteId);
    return { ...toDetail(db, item, share), etag: item.etag };
  },

  async createDir(input: { path: string; name: string }): Promise<{ path: string }> {
    await delay();
    const db = loadDb();
    const parent = input.path.trim().replace(/^\/+|\/+$/g, '');
    const name = input.name.trim();
    if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) {
      throw new ApiError(400, '笔记本名不合法', 'DIR_NAME_INVALID');
    }
    if (parent && !ownDirPaths(db).has(parent)) {
      throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');
    }
    const full = parent ? `${parent}/${name}` : name;
    const duplicated =
      ownDirPaths(db).has(full) ||
      db.notes.some(
        (item) => item.owner_uuid === db.me.user_uuid && item.category_path === parent && item.slug === name,
      );
    if (duplicated) {
      throw new ApiError(409, '笔记本已存在', 'DIR_EXISTS');
    }
    db.dirs = [...(db.dirs ?? []), full];
    saveDb(db);
    return { path: full };
  },

  async moveDir(input: {
    source_path: string;
    target_path: string;
    mode: 'move' | 'rename';
  }): Promise<{ job_id: string }> {
    await delay(120);
    const db = loadDb();
    const source = input.source_path.trim().replace(/^\/+|\/+$/g, '');
    const rawTarget = input.target_path.trim().replace(/^\/+|\/+$/g, '');
    if (!source || !rawTarget) throw new ApiError(400, '笔记本路径不合法', 'DIR_PATH_INVALID');
    const own = ownDirPaths(db);
    if (!own.has(source)) throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');

    // rename 的 target 是完整新路径，move 的 target 是目标父笔记本
    const target = input.mode === 'rename' ? rawTarget : `${rawTarget ? `${rawTarget}/` : ''}${basename(source)}`;
    if (under(target, source)) throw new ApiError(400, '不能移动到自身子笔记本', 'DIR_MOVE_INTO_SELF');
    const parent = dirname(target);
    if (parent && !own.has(parent)) throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');
    const duplicated =
      [...own].some((dir) => dir !== source && dirname(dir) === parent && basename(dir) === basename(target)) ||
      db.notes.some(
        (item) =>
          item.owner_uuid === db.me.user_uuid && item.category_path === parent && item.slug === basename(target),
      );
    if (duplicated) throw new ApiError(409, '笔记本已存在', 'DIR_EXISTS');

    db.dirs = (db.dirs ?? []).map((dir) => (under(dir, source) ? `${target}${dir.slice(source.length)}` : dir));
    db.notes = db.notes.map((item) =>
      item.owner_uuid === db.me.user_uuid && under(item.category_path, source)
        ? { ...item, category_path: `${target}${item.category_path.slice(source.length)}`, updated_at: Date.now() }
        : item,
    );
    db.shares = db.shares.map((share) =>
      share.target_type === 'dir' && share.target_dir && under(share.target_dir, source)
        ? { ...share, target_dir: `${target}${share.target_dir.slice(source.length)}` }
        : share,
    );

    const jobId = uid('job');
    db.jobs.push({ job_id: jobId, type: 'move_dir', status: 'done', progress: 1, total: 1 });
    saveDb(db);
    return { job_id: jobId };
  },

  async deleteDir(input: { path: string }): Promise<{ job_id: string }> {
    await delay(120);
    const db = loadDb();
    const path = input.path.trim().replace(/^\/+|\/+$/g, '');
    if (!path) throw new ApiError(400, '笔记本路径不合法', 'DIR_PATH_INVALID');
    if (!ownDirPaths(db).has(path)) throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');

    const removed = db.notes.filter((item) => item.owner_uuid === db.me.user_uuid && under(item.category_path, path));
    db.notes = db.notes.filter((item) => !(item.owner_uuid === db.me.user_uuid && under(item.category_path, path)));
    db.dirs = (db.dirs ?? []).filter((dir) => !under(dir, path));
    if (db.dirIcons) delete db.dirIcons[path];

    const jobId = uid('job');
    db.jobs.push({ job_id: jobId, type: 'delete_dir', status: 'done', progress: 1, total: removed.length });
    saveDb(db);
    return { job_id: jobId };
  },

  async updateDir(input: {
    path: string;
    icon?: string | null;
    description?: string | null;
  }): Promise<{ path: string; icon: string | null; description: string | null; created_at: number }> {
    await delay(80);
    const db = loadDb();
    db.dirIcons ??= {};
    db.dirDescriptions ??= {};
    let icon: string | null = db.dirIcons[input.path] ?? null;
    let description: string | null = db.dirDescriptions[input.path] ?? null;
    if ('icon' in input) {
      const nextIcon = (input.icon ?? '').trim().slice(0, 8);
      if (nextIcon) db.dirIcons[input.path] = nextIcon;
      else delete db.dirIcons[input.path];
      icon = nextIcon || null;
    }
    if ('description' in input) {
      const nextDescription = (input.description ?? '').trim().slice(0, 200);
      if (nextDescription) db.dirDescriptions[input.path] = nextDescription;
      else delete db.dirDescriptions[input.path];
      description = nextDescription || null;
    }
    const dirNotes = db.notes.filter(
      (item) => item.owner_uuid === db.me.user_uuid && under(item.category_path, input.path),
    );
    const created_at = dirNotes.length ? Math.min(...dirNotes.map((item) => item.created_at)) : seedT();
    saveDb(db);
    return { path: input.path, icon, description, created_at };
  },

  async createNote(input: {
    title?: string;
    category_path: string;
    share_id?: string | null;
    content?: string;
    tags?: string[];
  }): Promise<NoteSummary & { share_id: string | null; detail: NoteDetail & { etag: string } }> {
    await delay();
    const db = loadDb();
    let owner = db.me.user_uuid;
    let share: ShareItem | null = null;
    if (input.share_id) {
      share = incomingShares(db).find((entry) => entry.share_id === input.share_id) ?? null;
      if (!share || share.level !== 'edit' || share.target_type !== 'dir') {
        throw new ApiError(403, '共享笔记本不可写', 'NOTE_FORBIDDEN');
      }
      if (!under(input.category_path, share.target_dir ?? '')) {
        throw new ApiError(403, '笔记本与共享根不匹配', 'NOTE_FORBIDDEN');
      }
      owner = share.owner_uuid;
    } else if (input.category_path && !ownDirPaths(db).has(input.category_path)) {
      throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');
    }
    const title = (input.title ?? '').trim() || '未命名笔记';
    const baseSlug = slugify(title);
    const siblings = db.notes.filter(
      (item) => item.owner_uuid === owner && item.category_path === input.category_path,
    );
    let slug = baseSlug;
    let suffix = 1;
    while (siblings.some((item) => item.slug === slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    const version = 1;
    const created: MockNote = {
      note_id: uid('n'),
      slug,
      title,
      category_path: input.category_path,
      tags: input.tags ?? [],
      lang: 'unknown',
      public_token: null,
      public_expires_at: null,
      created_at: Date.now(),
      updated_at: Date.now(),
      version,
      content: input.content ?? '',
      owner_uuid: owner,
      owner_name: owner === db.me.user_uuid ? db.me.username : share?.owner_name ?? db.me.username,
      etag: etagOf(version),
    };
    db.notes.push(created);
    saveDb(db);
    return {
      ...toSummary(db, created, share),
      share_id: share?.share_id ?? null,
      detail: { ...toDetail(db, created, share), etag: created.etag },
    };
  },

  async saveNote(
    noteId: string,
    input: { title?: string; content: string; tags?: string[]; etag: string },
  ): Promise<{ etag: string; version: number; updated_at: number }> {
    await delay(220);
    const db = loadDb();
    const { item } = requireEdit(db, noteId);
    if (new Blob([input.content]).size > 2 * 1024 * 1024) {
      throw new ApiError(413, '正文超过 2MB，请拆分或删减后再保存', 'NOTE_TOO_LARGE');
    }
    if (input.etag !== item.etag) {
      throw new ApiError(412, '笔记已被其他会话修改，请先合并', 'NOTE_CONFLICT');
    }
    const now = Date.now();
    pushMockVersion(db, item, now);
    item.content = input.content;
    item.title = (input.title ?? item.title).trim() || '未命名笔记';
    item.tags = input.tags ?? item.tags;
    item.version += 1;
    item.updated_at = now;
    item.etag = etagOf(item.version);
    updateAssetRefs(db);
    saveDb(db);
    return { etag: item.etag, version: item.version, updated_at: item.updated_at };
  },

  async deleteNote(noteId: string): Promise<void> {
    await delay();
    const db = loadDb();
    const { item } = accessFor(db, noteId);
    if (item.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(403, '只有笔记所有者可删除', 'NOTE_FORBIDDEN');
    }
    db.notes = db.notes.filter((entry) => entry.note_id !== noteId);
    db.trashedNotes.push(item);
    updateAssetRefs(db);
    saveDb(db);
  },

  async moveNote(input: { note_id: string; category_path: string }): Promise<NoteSummary> {
    await delay(180);
    const db = loadDb();
    const item = db.notes.find((entry) => entry.note_id === input.note_id);
    if (!item || item.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(item ? 403 : 404, item ? '只有笔记所有者可移动' : '笔记不存在或已删除', item ? 'NOTE_FORBIDDEN' : 'NOTE_NOT_FOUND');
    }
    const target = input.category_path.trim().replace(/^\/+|\/+$/g, '');
    if (target && !ownDirPaths(db).has(target)) {
      throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');
    }
    if (target === item.category_path) {
      throw new ApiError(400, '笔记已在该笔记本中', 'NOTE_MOVE_SAME_DIR');
    }
    // 目标笔记本里已有同名文件时换一个 slug，避免覆盖
    const siblings = db.notes.filter(
      (entry) => entry.owner_uuid === db.me.user_uuid && entry.category_path === target && entry.note_id !== item.note_id,
    );
    if (siblings.some((entry) => entry.slug === item.slug)) {
      let suffix = 1;
      let slug = `${item.slug}-moved`;
      while (siblings.some((entry) => entry.slug === slug)) {
        slug = `${item.slug}-moved-${suffix}`;
        suffix += 1;
      }
      item.slug = slug;
    }
    item.category_path = target;
    item.updated_at = Date.now();
    saveDb(db);
    return toSummary(db, item);
  },

  async copyNote(input: { note_id: string; category_path: string }): Promise<NoteSummary> {
    await delay(200);
    const db = loadDb();
    const source = db.notes.find((entry) => entry.note_id === input.note_id);
    if (!source || source.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(source ? 403 : 404, source ? '只有笔记所有者可复制' : '笔记不存在或已删除', source ? 'NOTE_FORBIDDEN' : 'NOTE_NOT_FOUND');
    }
    const target = input.category_path.trim().replace(/^\/+|\/+$/g, '');
    if (target && !ownDirPaths(db).has(target)) {
      throw new ApiError(404, '笔记本不存在', 'DIR_NOT_FOUND');
    }
    const siblings = db.notes.filter(
      (item) => item.owner_uuid === db.me.user_uuid && item.category_path === target,
    );
    let slug = source.slug;
    let suffix = 1;
    while (siblings.some((item) => item.slug === slug)) {
      slug = `${source.slug}-copy${suffix === 1 ? '' : `-${suffix}`}`;
      suffix += 1;
    }
    const created: MockNote = {
      ...source,
      note_id: uid('n'),
      slug,
      category_path: target,
      public_token: null,
      public_expires_at: null,
      created_at: Date.now(),
      updated_at: Date.now(),
      version: 1,
      etag: etagOf(1),
    };
    db.notes.push(created);
    updateAssetRefs(db);
    saveDb(db);
    return toSummary(db, created);
  },

  async createExport(input: {
    note_id?: string;
    note_ids?: string[];
    category_path?: string;
    recursive?: boolean;
    format?: 'md' | 'pdf';
  }): Promise<{ job_id?: string; download_url?: string; expires_at?: number }> {
    await delay(120);
    const db = loadDb();
    if (input.note_ids?.length) {
      const wanted = Array.from(new Set(input.note_ids));
      const selected = wanted
        .map((noteId) => db.notes.find((entry) => entry.note_id === noteId))
        .filter((entry): entry is NonNullable<typeof entry> => !!entry);
      if (selected.length !== wanted.length) throw new ApiError(404, '笔记不存在或已删除', 'NOTE_NOT_FOUND');
      if (selected.some((entry) => entry.owner_uuid !== db.me.user_uuid)) {
        throw new ApiError(403, '不能导出共享内容', 'EXPORT_FORBIDDEN');
      }
      const markdown = selected
        .map((entry) => `# ${entry.title}\n\n${resolveAssetUrls(db, entry.content)}`)
        .join('\n\n---\n\n');
      const job: Job = {
        job_id: uid('job'),
        type: 'export_dir',
        status: 'running',
        progress: 0,
        total: 1,
      };
      db.jobs.push(job);
      saveDb(db);
      window.setTimeout(() => {
        const next = loadDb();
        const target = next.jobs.find((entry) => entry.job_id === job.job_id);
        if (target) {
          target.status = 'done';
          target.progress = 1;
          target.result = {
            download_url: `data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`,
          };
          saveDb(next);
        }
      }, 1400);
      return { job_id: job.job_id };
    }
    if (input.note_id) {
      const item = db.notes.find((entry) => entry.note_id === input.note_id);
      if (!item) throw new ApiError(404, '笔记不存在或已删除', 'NOTE_NOT_FOUND');
      if (item.owner_uuid !== db.me.user_uuid) throw new ApiError(403, '不能导出共享内容', 'EXPORT_FORBIDDEN');
      if (input.format === 'pdf') {
        const job: Job = {
          job_id: uid('job'),
          type: 'export_pdf',
          status: 'running',
          progress: 0,
          total: 1,
        };
        db.jobs.push(job);
        saveDb(db);
        window.setTimeout(() => {
          const next = loadDb();
          const target = next.jobs.find((entry) => entry.job_id === job.job_id);
          if (target) {
            target.status = 'done';
            target.progress = 1;
            target.result = { download_url: MOCK_PDF_URL };
            saveDb(next);
          }
        }, 1400);
        return { job_id: job.job_id };
      }
      const markdown = resolveAssetUrls(db, item.content);
      return {
        download_url: `data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`,
      };
    }
    const dirPath = (input.category_path ?? '').replace(/^\/+|\/+$/g, '');
    const noteItems = db.notes.filter(
      (item) =>
        item.owner_uuid === db.me.user_uuid &&
        (input.recursive ? under(item.category_path, dirPath) : item.category_path === dirPath),
    );
    if (!db.me || !dirPath) throw new ApiError(400, '导出范围不合法', 'EXPORT_SCOPE_INVALID');
    const markdown = noteItems
      .map((item) => `# ${item.title}\n\n${resolveAssetUrls(db, item.content)}`)
      .join('\n\n---\n\n');
    const job: Job = {
      job_id: uid('job'),
      type: 'export_dir',
      status: 'running',
      progress: 0,
      total: 1,
    };
    db.jobs.push(job);
    saveDb(db);
    window.setTimeout(() => {
      const next = loadDb();
      const target = next.jobs.find((entry) => entry.job_id === job.job_id);
      if (target) {
        target.status = 'done';
        target.progress = 1;
        target.result = {
          download_url: `data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`,
        };
        saveDb(next);
      }
    }, 1400);
    return { job_id: job.job_id };
  },

  async getExport(jobId: string): Promise<{ download_url?: string; expires_at?: number; status?: string }> {
    await delay(80);
    const db = loadDb();
    const job = db.jobs.find((entry) => entry.job_id === jobId);
    if (!job) throw new ApiError(404, '导出任务不存在', 'EXPORT_NOT_FOUND');
    const url = typeof job.result?.download_url === 'string' ? job.result.download_url : undefined;
    return { download_url: url, status: job.status };
  },

  async getAccessLogs(_options?: ApiOptions): Promise<{ current: { ip: string; location: string }; items: AccessLogItem[] }> {
    await delay(180);
    const db = loadDb();
    const meRow = db.users.find((user) => user.user_uuid === db.me.user_uuid);
    const ip = meRow?.last_login_ip ?? '203.0.113.10';
    return {
      current: { ip, location: regionOfIp(ip) },
      items: [...(db.accessLogs ?? [])].sort((a, b) => b.accessed_at - a.accessed_at),
    };
  },

  async listApiKeys(_options?: ApiOptions): Promise<ApiKeyListResult> {
    await delay(140);
    const db = loadDb();
    return {
      items: [...(db.apiKeys ?? [])].sort((a, b) => b.created_at - a.created_at),
    };
  },

  async createApiKey(input: ApiKeyCreateInput): Promise<ApiKeyCreated> {
    await delay(200);
    const db = loadDb();
    const name = validateMockApiKeyName(input.name);
    const scopes = validateMockApiKeyScopes(input.scopes);
    const expiresIn = validateMockApiKeyExpiresIn(input.expires_in);
    db.apiKeys ??= [];
    if (db.apiKeys.length >= 20) {
      throw new ApiError(409, 'API Key 数量已达上限', 'API_KEY_LIMIT_EXCEEDED');
    }
    const now = Date.now();
    const keyId = mockApiKeyId();
    const secret = mockApiKeySecret();
    const item: ApiKeyItem = {
      key_id: keyId,
      name,
      prefix: `cjmcp_${keyId.slice(0, 8)}`,
      scopes,
      created_at: now,
      expires_at: mockApiKeyExpiresAt(expiresIn, now, null),
      last_used_at: null,
    };
    db.apiKeys.push(item);
    saveDb(db);
    return { ...item, key: `cjmcp_${keyId}_${secret}` };
  },

  async updateApiKey(keyId: string, patch: ApiKeyUpdateInput): Promise<ApiKeyItem> {
    await delay(180);
    const db = loadDb();
    const index = (db.apiKeys ?? []).findIndex((item) => item.key_id === keyId);
    if (index < 0) throw new ApiError(404, 'API Key 不存在', 'API_KEY_NOT_FOUND');
    const next = { ...db.apiKeys![index] };
    let changed = false;
    if (patch.name !== undefined) {
      next.name = validateMockApiKeyName(patch.name);
      changed = true;
    }
    if (patch.expires_in !== undefined) {
      const expiresIn = validateMockApiKeyExpiresIn(patch.expires_in);
      next.expires_at = mockApiKeyExpiresAt(expiresIn, Date.now(), next.expires_at);
      changed = true;
    }
    if (!changed) throw new ApiError(400, 'API Key 设置不合法', 'API_KEY_FIELD_INVALID');
    db.apiKeys![index] = next;
    saveDb(db);
    return next;
  },

  async deleteApiKey(keyId: string): Promise<{ key_id: string; revoked: boolean }> {
    await delay(160);
    const db = loadDb();
    const index = (db.apiKeys ?? []).findIndex((item) => item.key_id === keyId);
    if (index < 0) throw new ApiError(404, 'API Key 不存在', 'API_KEY_NOT_FOUND');
    db.apiKeys!.splice(index, 1);
    saveDb(db);
    return { key_id: keyId, revoked: true };
  },

  async setShareLink(
    noteId: string,
    duration: ShareDuration,
  ): Promise<{ token: string; expires_at: number | null }> {
    await delay(160);
    const db = loadDb();
    const { item } = accessFor(db, noteId);
    if (item.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(403, '只有笔记所有者可创建分享链接', 'NOTE_FORBIDDEN');
    }
    const ttl: Record<ShareDuration, number | null> = {
      '24h': 24 * HOUR,
      '7d': 7 * DAY,
      '30d': 30 * DAY,
      never: null,
    };
    const expired = item.public_expires_at != null && item.public_expires_at <= Date.now();
    if (!item.public_token || expired) {
      item.public_token = `pub_${item.note_id}_${Date.now().toString(36)}`;
    }
    item.public_expires_at = ttl[duration] == null ? null : Date.now() + (ttl[duration] as number);
    item.updated_at = Date.now();
    saveDb(db);
    return { token: item.public_token, expires_at: item.public_expires_at };
  },

  async revokeShareLink(noteId: string): Promise<void> {
    await delay(140);
    const db = loadDb();
    const { item } = accessFor(db, noteId);
    if (item.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(403, '只有笔记所有者可停止分享', 'NOTE_FORBIDDEN');
    }
    item.public_token = null;
    item.public_expires_at = null;
    item.updated_at = Date.now();
    saveDb(db);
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
    _options?: ApiOptions,
  ): Promise<{ items: ShareItem[]; page: number; page_size: number; has_more: boolean }> {
    await delay();
    const db = loadDb();
    const scope = params.scope ?? 'incoming';
    const page = params.page ?? 1;
    const pageSize = params.page_size ?? 20;
    let items = scope === 'incoming' ? incomingShares(db) : outgoingShares(db);
    if (params.target_type) {
      items = items.filter((item) => item.target_type === params.target_type);
    }
    if (params.target_note_id) {
      items = items.filter((item) => item.target_note_id === params.target_note_id);
    }
    if (params.target_dir) {
      items = items.filter((item) => item.target_dir === params.target_dir);
    }
    items = items.sort((a, b) => b.created_at - a.created_at);
    const start = (page - 1) * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      page,
      page_size: pageSize,
      has_more: items.length > page * pageSize,
    };
  },

  async getShareCandidates(
    q: string,
    _options?: ApiOptions,
  ): Promise<{ items: ShareCandidate[]; page: number; page_size: number; has_more: boolean }> {
    await delay(120);
    const db = loadDb();
    const items = db.users
      .filter(
        (user) =>
          user.user_uuid !== db.me.user_uuid &&
          user.status === 'active' &&
          user.username.toLowerCase().startsWith(q.toLowerCase()),
      )
      .slice(0, 50)
      .map((user) => ({ user_uuid: user.user_uuid, username: user.username }));
    return { items, page: 1, page_size: 50, has_more: false };
  },

  async createShare(input: {
    target_type: 'note' | 'dir';
    target_note_id?: string;
    target_dir?: string;
    grantee: string;
    level: 'read' | 'edit';
  }): Promise<{ share_id: string }> {
    await delay();
    const db = loadDb();
    const grantee = db.users.find((user) => user.user_uuid === input.grantee);
    if (!grantee || grantee.status !== 'active') {
      throw new ApiError(400, '用户不存在', 'USER_NOT_FOUND');
    }
    const existing = db.shares.find(
      (share) =>
        share.owner_uuid === db.me.user_uuid &&
        share.grantee_uuid === input.grantee &&
        share.target_type === input.target_type &&
        (input.target_type === 'note'
          ? share.target_note_id === input.target_note_id
          : share.target_dir === input.target_dir),
    );
    if (existing) {
      return { share_id: existing.share_id };
    }
    const share: ShareItem = {
      share_id: uid('s'),
      owner_uuid: db.me.user_uuid,
      owner_name: db.me.username,
      grantee_uuid: grantee.user_uuid,
      grantee_name: grantee.username,
      target_type: input.target_type,
      target_note_id: input.target_note_id ?? null,
      target_dir: input.target_dir ?? null,
      level: input.level,
      created_at: Date.now(),
    };
    db.shares.push(share);
    saveDb(db);
    return { share_id: share.share_id };
  },

  async revokeShare(shareId: string): Promise<void> {
    await delay();
    const db = loadDb();
    db.shares = db.shares.filter(
      (share) => !(share.share_id === shareId && share.owner_uuid === db.me.user_uuid),
    );
    saveDb(db);
  },

  async search(
    q: string,
    page = 1,
    _options?: ApiOptions,
  ): Promise<{ items: SearchHit[]; has_more: boolean; total_hint: number }> {
    await delay(180);
    const db = loadDb();
    const needle = q.normalize('NFC').replace(/\u3000/g, ' ').trim().toLowerCase();
    if (Array.from(needle).length < 2) {
      throw new ApiError(400, '关键词太短', 'SEARCH_QUERY_TOO_SHORT');
    }
    const hits: SearchHit[] = [];
    for (const item of db.notes) {
      if (!`${item.title}\n${item.content}`.toLowerCase().includes(needle)) continue;
      if (item.owner_uuid === db.me.user_uuid) {
        hits.push({
          note_id: item.note_id,
          title: item.title,
          category_path: item.category_path,
          relative_path: item.category_path,
          share_root_name: null,
          share_id: null,
          level: 'owner',
          snippet: snippet(item.content, needle),
          origin: 'own',
          owner_name: null,
          public_token: null,
          updated_at: item.updated_at,
        });
        continue;
      }
      const share = db.shares.find(
        (entry) =>
          entry.grantee_uuid === db.me.user_uuid &&
          entry.owner_uuid === item.owner_uuid &&
          (entry.target_note_id === item.note_id ||
            (entry.target_type === 'dir' && !!entry.target_dir && under(item.category_path, entry.target_dir))),
      );
      if (share) {
        const rel =
          share.target_type === 'dir' && share.target_dir
            ? relativeTo(item.category_path, share.target_dir)
            : null;
        hits.push({
          note_id: item.note_id,
          title: item.title,
          category_path: item.category_path,
          relative_path: rel,
          share_root_name:
            share.target_type === 'dir' && share.target_dir ? basename(share.target_dir) : null,
          share_id: share.share_id,
          level: share.level,
          snippet: snippet(item.content, needle),
          origin: 'shared',
          owner_name: item.owner_name,
          public_token: null,
          updated_at: item.updated_at,
        });
        continue;
      }
      if (activeShareLink(item)) {
        hits.push({
          note_id: item.note_id,
          title: item.title,
          category_path: item.category_path,
          relative_path: null,
          share_root_name: null,
          share_id: null,
          level: 'read',
          snippet: snippet(item.content, needle),
          origin: 'public',
          owner_name: item.owner_name,
          public_token: item.public_token,
          updated_at: item.updated_at,
        });
      }
    }
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const start = (safePage - 1) * 20;
    return {
      items: hits.slice(start, start + 20),
      has_more: hits.length > start + 20,
      total_hint: hits.length,
    };
  },

  async getVersions(noteId: string, _options?: ApiOptions): Promise<{ items: VersionItem[] }> {
    await delay(120);
    const db = loadDb();
    const { item } = accessFor(db, noteId);
    const versions = db.versions[noteId] ?? [
      {
        ts: item.updated_at,
        version: item.version,
        size: new Blob([item.content]).size,
        author: item.owner_name,
        content: item.content,
      },
    ];
    return {
      items: versions.map(({ content: _content, ...rest }) => rest),
    };
  },

  async getVersion(noteId: string, ts: number, _options?: ApiOptions): Promise<VersionDetail> {
    await delay(100);
    const db = loadDb();
    accessFor(db, noteId);
    const version = (db.versions[noteId] ?? []).find((entry) => entry.ts === ts);
    if (!version) {
      throw new ApiError(404, '版本不存在', 'VERSION_NOT_FOUND');
    }
    return version;
  },

  async rollbackVersion(noteId: string, ts: number): Promise<{ version: number; etag: string }> {
    await delay(220);
    const db = loadDb();
    const { item } = requireEdit(db, noteId);
    const version = (db.versions[noteId] ?? []).find((entry) => entry.ts === ts);
    if (!version) {
      throw new ApiError(404, '版本不存在', 'VERSION_NOT_FOUND');
    }
    const now = Date.now();
    pushMockVersion(db, item, now);
    item.content = version.content;
    item.version += 1;
    item.updated_at = now;
    item.etag = etagOf(item.version);
    saveDb(db);
    return { version: item.version, etag: item.etag };
  },

  async deleteVersion(noteId: string, ts: number): Promise<void> {
    await delay(120);
    const db = loadDb();
    const { item } = accessFor(db, noteId);
    if (item.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(403, '只有笔记所有者可删除版本', 'VERSION_FORBIDDEN');
    }
    db.versions[noteId] = (db.versions[noteId] ?? []).filter((entry) => entry.ts !== ts);
    saveDb(db);
  },

  async getTrash(
    params: { path?: string; depth?: number } = {},
    _options?: ApiOptions,
  ): Promise<TrashPage> {
    await delay(150);
    const db = loadDb();
    const noteItems: TrashItem[] = db.trashedNotes.map((item) => ({
      path: `${item.category_path}/${item.slug}.md`,
      name: `${item.slug}.md`,
      title: item.title,
      type: 'note',
      note_id: item.note_id,
      deleted_at: item.updated_at,
      operator_name: db.me.username,
      days_left: 14,
      has_children: false,
    }));
    const dirItems: TrashItem[] = db.trashedDirs.map((item) => ({
      path: item.path,
      name: item.name,
      type: 'dir',
      note_id: null,
      deleted_at: item.deleted_at,
      operator_name: db.me.username,
      days_left: 14,
      has_children: true,
    }));
    const total = noteItems.length;
    const depth = params.depth ?? 3;
    if (depth === 0) return { items: [], total };
    const path = (params.path ?? '').trim();
    const items = [...noteItems, ...dirItems]
      .filter((item) => {
        if (!path) return item.path.split('/').filter(Boolean).length <= depth;
        if (!item.path.startsWith(`${path}/`)) return false;
        return item.path.slice(path.length + 1).split('/').filter(Boolean).length <= depth;
      })
      .sort((a, b) => b.deleted_at - a.deleted_at);
    return { items, total };
  },

  async restoreTrash(input: { note_id?: string; path?: string }): Promise<{ job_id: string }> {
    await delay(180);
    const db = loadDb();
    if (input.note_id) {
      const index = db.trashedNotes.findIndex((item) => item.note_id === input.note_id);
      if (index >= 0) {
        const [item] = db.trashedNotes.splice(index, 1);
        db.notes.push(item);
      }
    }
    if (input.path) {
      db.trashedDirs = db.trashedDirs.filter((item) => item.path !== input.path);
    }
    const jobId = uid('job');
    db.jobs.push({
      job_id: jobId,
      type: 'restore_dir',
      status: 'done',
      progress: 1,
      total: 1,
    });
    saveDb(db);
    return { job_id: jobId };
  },

  async purgeTrash(input: {
    scope: 'note' | 'dir';
    note_id?: string;
    path?: string;
  }): Promise<{ job_id: string }> {
    await delay(180);
    const db = loadDb();
    if (input.scope === 'note' && input.note_id) {
      db.trashedNotes = db.trashedNotes.filter((item) => item.note_id !== input.note_id);
    } else if (input.scope === 'dir' && input.path) {
      db.trashedDirs = db.trashedDirs.filter((item) => item.path !== input.path);
    }
    const jobId = uid('job');
    db.jobs.push({
      job_id: jobId,
      type: input.scope === 'dir' ? 'purge_dir' : 'purge_note',
      status: 'done',
      progress: 1,
      total: 1,
    });
    saveDb(db);
    return { job_id: jobId };
  },

  async getAdminUsers(
    params: { q?: string; status?: string; page?: number; page_size?: number },
    _options?: ApiOptions,
  ): Promise<{
    items: AdminUser[];
    page: number;
    page_size: number;
    has_more: boolean;
  }> {
    await delay(150);
    const db = loadDb();
    const page = params.page ?? 1;
    const pageSize = params.page_size ?? 20;
    let items = db.users;
    if (params.q) {
      items = items.filter((user) => user.username.toLowerCase().startsWith(params.q!.toLowerCase()));
    }
    if (params.status) {
      items = items.filter((user) => user.status === params.status);
    }
    const start = (page - 1) * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      page,
      page_size: pageSize,
      has_more: items.length > page * pageSize,
    };
  },

  async createUser(input: { username: string; initial_password: string; email?: string; role: 'admin' | 'user' }): Promise<AdminUser> {
    await delay();
    const db = loadDb();
    if (db.users.some((user) => user.username === input.username)) {
      throw new ApiError(409, '用户名已存在', 'USER_EXISTS');
    }
    const user: AdminUser = {
      user_uuid: uid('u'),
      username: input.username,
      email: input.email ?? null,
      role: input.role,
      status: 'FORCE_CHANGE_PASSWORD',
      created_at: Date.now(),
      last_login_at: null,
      last_login_ip: null,
      last_login_region: null,
    };
    db.users.push(user);
    saveDb(db);
    return user;
  },

  async updateUser(
    userUuid: string,
    patch: { status?: 'active' | 'disabled'; role?: 'admin' | 'user' },
    _username?: string,
  ): Promise<AdminUser> {
    await delay();
    const db = loadDb();
    const user = db.users.find((entry) => entry.user_uuid === userUuid);
    if (!user) throw new ApiError(404, '用户不存在', 'USER_NOT_FOUND');
    if (patch.role === 'user' && user.role === 'admin') {
      const admins = db.users.filter((entry) => entry.role === 'admin' && entry.status === 'active');
      if (admins.length <= 1) {
        throw new ApiError(409, '至少保留一个管理员', 'USER_LAST_ADMIN');
      }
    }
    Object.assign(user, patch);
    saveDb(db);
    return user;
  },

  async deleteUser(userUuid: string, _username?: string): Promise<{ job_id: string }> {
    await delay();
    const db = loadDb();
    const user = db.users.find((entry) => entry.user_uuid === userUuid);
    if (!user) throw new ApiError(404, '用户不存在', 'USER_NOT_FOUND');
    if (user.role === 'admin' || user.user_uuid === db.me.user_uuid) {
      throw new ApiError(403, '管理员账号不可删除', 'USER_DELETE_FORBIDDEN');
    }
    user.status = 'deleting';
    user.progress = { done: 0, total: 6 };
    const jobId = uid('job');
    db.jobs.push({
      job_id: jobId,
      type: 'delete_user',
      status: 'running',
      progress: 0,
      total: 6,
    });
    saveDb(db);
    let done = 0;
    const step = () => {
      const next = loadDb();
      const target = next.users.find((entry) => entry.user_uuid === userUuid);
      const job = next.jobs.find((entry) => entry.job_id === jobId);
      if (!target) return;
      done += 1;
      target.progress = { done, total: 6 };
      if (job) job.progress = done;
      if (done >= 6) {
        next.users = next.users.filter((entry) => entry.user_uuid !== userUuid);
        // 删除成功后任务记录被移除，后续查询返回 404 JOB_NOT_FOUND（与 04-接口文档一致）。
        next.jobs = next.jobs.filter((entry) => entry.job_id !== jobId);
      }
      saveDb(next);
      if (done < 6) window.setTimeout(step, 700);
    };
    window.setTimeout(step, 700);
    return { job_id: jobId };
  },

  async resetPassword(userUuid: string, password?: string): Promise<{ new_password: string | null }> {
    await delay();
    const db = loadDb();
    if (!db.users.some((user) => user.user_uuid === userUuid)) {
      throw new ApiError(404, '用户不存在', 'USER_NOT_FOUND');
    }
    if (password) return { new_password: null };
    const lower = 'abcdefghjkmnpqrstuvwxyz';
    const upper = 'ABCDEFGHJKMNPQRSTUVWXYZ';
    const digits = '23456789';
    const all = lower + upper + digits;
    const pick = (source: string) => source[Math.floor(Math.random() * source.length)];
    const generated = [
      pick(upper),
      pick(lower),
      pick(digits),
      ...Array.from({ length: 8 }, () => pick(all)),
    ]
      .sort(() => Math.random() - 0.5)
      .join('');
    return { new_password: generated };
  },

  async changePassword(previous: string, proposed: string): Promise<void> {
    await delay(260);
    if (previous !== 'demo') {
      throw new ApiError(400, '当前密码不正确', 'PASSWORD_INCORRECT');
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,20}$/.test(proposed)) {
      throw new ApiError(400, '密码需为 8–20 位，且包含大写字母、小写字母和数字', 'PASSWORD_WEAK');
    }
  },

  async presignAsset(
    input: {
      note_id: string;
      filename: string;
      content_type: string;
      size: number;
    },
    _options?: ApiOptions,
  ): Promise<{
    upload_url: string;
    method: 'POST';
    fields: Record<string, string>;
    key: string;
    asset_id: string;
    expires_in: number;
  }> {
    await delay(100);
    const db = loadDb();
    requireEdit(db, input.note_id);
    const assetId = mockUlid();
    const safeName = input.filename.replace(/[\\/:*?"<>|]/g, '-').slice(0, 120) || 'image';
    return {
      upload_url: `mock://upload/${assetId}`,
      method: 'POST',
      fields: {},
      key: `${db.me.user_uuid}/${input.note_id}/${assetId}/${safeName}`,
      asset_id: assetId,
      expires_in: 300,
    };
  },

  async uploadMockAsset(
    assetId: string,
    file: Blob,
    _options?: ApiOptions,
  ): Promise<{ preview_url: string; etag: string }> {
    await delay(220);
    const preview = file.size <= 300_000 ? await blobToDataUrl(file) : URL.createObjectURL(file);
    objectUrls().set(assetId, preview);
    return { preview_url: preview, etag: 'mock-upload' };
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
    _options?: ApiOptions,
  ): Promise<{
    asset_id: string;
    url: string;
    preview_url: string;
  }> {
    await delay(180);
    const db = loadDb();
    requireEdit(db, input.note_id);
    const existing = db.assets[input.asset_id];
    if (existing) {
      const preview = assetUrl(existing) ?? input.preview_url;
      return {
        asset_id: existing.asset_id,
        url: existing.url ?? mockAssetUrl(existing),
        preview_url: preview,
      };
    }
    const filename = input.key.split('/').pop() ?? 'image';
    const asset: MockAsset = {
      asset_id: input.asset_id,
      owner_uuid: db.me.user_uuid,
      note_id: input.note_id,
      filename,
      content_type: input.content_type,
      size: input.size,
      preview_url: input.preview_url,
      created_at: Date.now(),
      ref_count: 0,
      public_ref_count: 0,
      url: mockAssetUrl({
        owner_uuid: db.me.user_uuid,
        note_id: input.note_id,
        asset_id: input.asset_id,
        filename,
      }),
    };
    db.assets[input.asset_id] = asset;
    updateAssetRefs(db);
    saveDb(db);
    return {
      asset_id: asset.asset_id,
      url: asset.url ?? mockAssetUrl(asset),
      preview_url: assetUrl(asset) ?? input.preview_url,
    };
  },

  async getAssetUrl(assetId: string, noteId: string): Promise<{ url: string | null; expires_at: number | null }> {
    await delay(60);
    const db = loadDb();
    const { item } = accessFor(db, noteId);
    const asset = db.assets[assetId];
    if (!asset) throw new ApiError(404, '图片不存在', 'ASSET_NOT_FOUND');
    const referenced = assetIdsInContent(item.content).includes(assetId.toUpperCase());
    if (asset.note_id !== noteId && !referenced) {
      throw new ApiError(403, '图片未被该笔记引用', 'ASSET_FORBIDDEN');
    }
    const url = assetUrl(asset);
    if (!url) throw new ApiError(404, '图片地址不可用', 'ASSET_NOT_FOUND');
    return { url, expires_at: null };
  },

  async listAssets(
    params: {
      note_id?: string;
      page?: number;
      page_size?: number;
    },
    _options?: ApiOptions,
  ): Promise<{
    items: AssetItem[];
    page: number;
    page_size: number;
    has_more: boolean;
  }> {
    await delay(140);
    const db = loadDb();
    updateAssetRefs(db);
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.page_size ?? 20));
    const all = Object.values(db.assets)
      .filter((asset) => asset.owner_uuid === db.me.user_uuid)
      .filter((asset) => !params.note_id || asset.note_id === params.note_id)
      .sort((a, b) => b.created_at - a.created_at);
    const start = (page - 1) * pageSize;
    const items = all.slice(start, start + pageSize).map((asset) => ({
      asset_id: asset.asset_id,
      filename: asset.filename,
      size: asset.size,
      created_at: asset.created_at,
      ref_count: asset.ref_count,
      public_ref_count: asset.public_ref_count,
      url: asset.url ?? mockAssetUrl(asset),
    }));
    return {
      items,
      page,
      page_size: pageSize,
      has_more: start + pageSize < all.length,
    };
  },

  async deleteAsset(assetId: string): Promise<void> {
    await delay(160);
    const db = loadDb();
    const asset = db.assets[assetId];
    if (!asset || asset.owner_uuid !== db.me.user_uuid) {
      throw new ApiError(404, '图片不存在', 'ASSET_NOT_FOUND');
    }
    if (asset.ref_count > 0) {
      throw new ApiError(409, '图片仍被笔记引用，无法删除', 'ASSET_IN_USE');
    }
    const preview = objectUrls().get(assetId);
    if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
    objectUrls().delete(assetId);
    delete db.assets[assetId];
    saveDb(db);
  },

  async rebuildIndex(input: { user_uuid?: string } = {}): Promise<{ job_id: string }> {
    await delay(240);
    void input;
    const db = loadDb();
    const running = db.jobs.find((entry) => entry.type === 'rebuild_index' && entry.status === 'running');
    if (running) throw new ApiError(409, '相关任务进行中，请稍后再试', 'JOB_RUNNING');
    const job: Job = {
      job_id: uid('job'),
      type: 'rebuild_index',
      status: 'running',
      progress: 0,
      total: 1,
    };
    db.jobs.push(job);
    saveDb(db);
    window.setTimeout(() => {
      const next = loadDb();
      const target = next.jobs.find((entry) => entry.job_id === job.job_id);
      if (target) {
        target.status = 'done';
        target.progress = 1;
        saveDb(next);
      }
    }, 1600);
    return { job_id: job.job_id };
  },

  async getJob(jobId: string): Promise<Job> {
    await delay(80);
    const db = loadDb();
    const job = db.jobs.find((entry) => entry.job_id === jobId);
    if (!job) throw new ApiError(404, '任务不存在', 'JOB_NOT_FOUND');
    return job;
  },

  async presignFile(
    input: {
      filename: string;
      size: number;
      content_type: string;
    },
    _options?: ApiOptions,
  ): Promise<{
    file_id: string;
    key: string;
    upload_url: string;
    method: 'POST';
    fields: Record<string, string>;
    expires_in: number;
    expires_at: number;
  }> {
    await delay(60);
    const file_id = `file-${Date.now()}-${++mockFileSeq}`;
    return {
      file_id,
      key: `mock/${file_id}/${input.filename}`,
      upload_url: 'mock://upload',
      method: 'POST',
      fields: {},
      expires_in: 300,
      expires_at: Date.now() + 300_000,
    };
  },

  async registerFile(
    input: {
      file_id: string;
      key: string;
      filename: string;
      size: number;
      content_type: string;
      local_url?: string;
    },
    _options?: ApiOptions,
  ): Promise<FileItem> {
    await delay(80);
    const item: FileItem = {
      file_id: input.file_id,
      filename: input.filename,
      size: input.size,
      content_type: input.content_type,
      created_at: Date.now(),
    };
    mockFiles().set(input.file_id, { item, url: input.local_url ?? '' });
    return item;
  },

  async listFiles(_options?: ApiOptions): Promise<{ items: FileItem[] }> {
    await delay(60);
    const items = [...mockFiles().values()].map((entry) => entry.item);
    items.sort((a, b) => b.created_at - a.created_at);
    return { items };
  },

  async deleteFile(fileId: string): Promise<void> {
    await delay(60);
    const entry = mockFiles().get(fileId);
    if (!entry) throw new ApiError(404, '文件不存在', 'FILE_NOT_FOUND');
    if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
    mockFiles().delete(fileId);
  },

  async getFileUrl(fileId: string, options?: { inline?: boolean }): Promise<{
    file_id: string;
    filename: string;
    size: number;
    content_type: string;
    url: string;
    expires_at: number;
  }> {
    await delay(60);
    const entry = mockFiles().get(fileId);
    if (!entry || !entry.url) throw new ApiError(404, '文件不存在或仅在当前会话可用', 'FILE_NOT_FOUND');
    const contentType = entry.item.content_type.toLowerCase();
    const isMedia = contentType.startsWith('video/') || contentType.startsWith('audio/');
    const expiresIn = options?.inline && isMedia ? 3_600_000 : 300_000;
    return { ...entry.item, url: entry.url, expires_at: Date.now() + expiresIn };
  },

  async getGraph(_options?: ApiOptions): Promise<GraphData> {
    await delay(80);
    const db = loadDb();
    const notes = db.notes
      .filter((item) => item.owner_uuid === db.me.user_uuid)
      .map((item) => ({
        note_id: item.note_id,
        title: item.title,
        slug: item.slug,
        category_path: item.category_path,
        tags: item.tags,
        created_at: item.created_at,
        updated_at: item.updated_at,
        links: parseWikiLinks(item.content),
        files: fileIdsInContent(item.content),
      }))
      .sort((a, b) => a.note_id.localeCompare(b.note_id));
    return { notes };
  },

  async getPublicNote(token: string, _options?: ApiOptions): Promise<PublicNote> {
    await delay(140);
    const db = loadDb();
    const item = db.notes.find((entry) => entry.public_token === token);
    if (!item || !activeShareLink(item)) {
      throw new ApiError(404, '分享链接不存在或已失效', 'PUBLIC_NOT_FOUND');
    }
    const images = assetIdsInContent(item.content).flatMap((assetId) => {
      const asset = db.assets[assetId];
      if (!asset) return [];
      return [{ asset_id: asset.asset_id, url: asset.url ?? mockAssetUrl(asset) }];
    });
    return {
      token,
      title: item.title,
      updated_at: item.updated_at,
      expires_at: item.public_expires_at,
      content: resolveMockMediaFileSrcs(resolveAssetUrls(db, item.content)),
      images,
    };
  },
};

function snippet(content: string, needle: string) {
  const index = content.toLowerCase().indexOf(needle);
  if (index < 0) return content.slice(0, 90);
  const start = Math.max(0, index - 40);
  const end = Math.min(content.length, index + needle.length + 50);
  return `${start > 0 ? '…' : ''}${content.slice(start, end)}${end < content.length ? '…' : ''}`;
}
