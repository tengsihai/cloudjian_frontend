export type Role = 'admin' | 'user';
export type Level = 'owner' | 'read' | 'edit';
/** system = 跟随操作系统外观，由前端解析成 light / dark；三值均会落库。 */
export type Theme = 'system' | 'light' | 'dark';
export type UiLang = 'zh-CN' | 'en' | 'ja';
/** 后端 /profile 只接受 ir / wysiwyg / sv（见存储 Schema），不要传 split。 */
export type EditorMode = 'ir' | 'wysiwyg' | 'sv';
export type ListSort = 'updated' | 'created' | 'title';
/** 公开分享链接的有效期。 */
export type ShareDuration = '24h' | '7d' | '30d' | 'never';

/** API 调用的可选参数：signal 用于取消在途请求（React Query context.signal / 手动取消）。 */
export interface ApiOptions {
  signal?: AbortSignal;
}

/** 笔记所有者可见的公开分享链接状态。 */
export interface ShareLink {
  token: string;
  /** null 表示永不过期。 */
  expires_at: number | null;
}

export interface Profile {
  ui_lang: UiLang;
  /** 昵称：仅用于界面展示，留空时回退到用户名。 */
  nickname?: string | null;
  avatar?: string | null;
  tz: string;
  theme: Theme;
  editor_mode: EditorMode;
  list_sort: ListSort;
  page_size: 20 | 50 | 100;
}

/** GET /profile 的返回：服务端已有 profile 时带 ETag；未初始化时为 null。 */
export interface ProfileDetail extends Profile {
  etag: string | null;
}

export interface SessionUser {
  user_uuid: string;
  username: string;
  role: Role;
  /** 首登/重置后必须改密；仅前端会话态，服务端以 Cognito 挑战为准 */
  must_change_password?: boolean;
}

export interface DirItem {
  path: string;
  /** 笔记本创建时间；由其中最早的笔记推导，可能缺失。 */
  created_at?: number;
  relative_path: string | null;
  share_root_name: string | null;
  share_id: string | null;
  owner_name: string | null;
  level: Level;
  name: string;
  /** 笔记本图标（emoji）；未设置时显示默认笔记本图标。 */
  icon?: string | null;
  /** 笔记标题（note 项）；笔记本为 null。树节点显示它，path/name 仍是文件名。 */
  title?: string | null;
  type: 'dir' | 'note';
  note_id: string | null;
  updated_at: number;
  has_children: boolean;
}

export interface NoteSummary {
  note_id: string;
  title: string;
  slug: string;
  category_path: string;
  relative_path: string | null;
  share_root_name: string | null;
  share_id: string | null;
  level: Level;
  tags: string[];
  /** 列表接口可能不返回创建时间；缺失时按更新时间处理。 */
  created_at?: number;
  updated_at: number;
  version: number;
  /** 仅 owner 返回；链接失效或不存在时为 null。 */
  share_link?: ShareLink | null;
  own_share?: boolean;
  owner_name?: string | null;
  snippet?: string;
}

export interface NoteContributor {
  user_uuid: string;
  username: string | null;
}

export interface NoteDetail extends NoteSummary {
  owner_name: string | null;
  lang: string;
  created_at: number;
  content: string;
  updated_by?: string | null;
  updated_by_name?: string | null;
  contributors?: NoteContributor[];
}

export interface NotePage {
  items: NoteSummary[];
  page: number;
  page_size: number;
  has_more: boolean;
}

export interface ShareItem {
  share_id: string;
  owner_uuid: string;
  owner_name: string;
  grantee_uuid: string;
  grantee_name: string;
  target_type: 'note' | 'dir';
  target_note_id: string | null;
  target_dir: string | null;
  level: Exclude<Level, 'owner'>;
  created_at: number;
}

export interface ShareCandidate {
  user_uuid: string;
  username: string;
}

export interface VersionItem {
  ts: number;
  size: number;
  /** 04 版本列表只保证 ts/size/created_at；version/author 为可选展示字段 */
  created_at?: number;
  version?: number;
  author?: string;
}

export interface VersionDetail extends VersionItem {
  content: string;
}

export interface TrashItem {
  path: string;
  name: string;
  type: 'dir' | 'note';
  note_id: string | null;
  deleted_at: number;
  operator_name?: string | null;
  days_left: number;
  has_children: boolean;
}

export interface TrashPage {
  items: TrashItem[];
  total: number;
}

export interface SearchHit {
  note_id: string;
  title: string;
  category_path: string;
  relative_path: string | null;
  share_root_name: string | null;
  share_id: string | null;
  level: Level;
  snippet: string;
  origin: 'own' | 'shared' | 'public';
  owner_name: string | null;
  public_token: string | null;
  updated_at: number;
}

export interface AdminUser {
  user_uuid: string;
  username: string;
  email: string | null;
  role: Role;
  status: 'active' | 'disabled' | 'FORCE_CHANGE_PASSWORD' | 'deleting';
  created_at: number;
  last_login_at: number | null;
  last_login_ip: string | null;
  /** 登录 IP 的归属地（服务端返回）；未登录或无法反查时为 null，界面显示 `—`。 */
  last_login_region?: string | null;
  progress?: { done: number; total: number } | null;
}

/** 个人安全设置里的笔记访问记录。 */
export interface AccessLogItem {
  log_id: string;
  app: string;
  accessed_at: number;
  ip: string;
  location: string;
}

/** MCP API Key 的权限范围：read 只读；["read", "write"] 表示读写。 */
export type ApiKeyScope = 'read' | 'write';
/** API Key 有效期枚举。 */
export type ApiKeyExpiresIn = '7d' | '30d' | '90d' | '180d' | '365d' | 'never';

/** 个人设置里的 API Key 列表项（不含明文 Key 与哈希）。 */
export interface ApiKeyItem {
  key_id: string;
  name: string;
  /** 展示前缀 cjmcp_<key_id 前 8 位>，仅用于辨认，不可用于鉴权。 */
  prefix: string;
  scopes: ApiKeyScope[];
  created_at: number;
  /** null 表示永不过期。 */
  expires_at: number | null;
  /** null 表示从未使用。 */
  last_used_at: number | null;
}

/** 创建 API Key 的响应：key 为明文 cjmcp_<key_id>_<secret>，只在本次响应返回一次。 */
export interface ApiKeyCreated extends ApiKeyItem {
  key: string;
}

export interface ApiKeyListResult {
  items: ApiKeyItem[];
}

export interface ApiKeyCreateInput {
  name: string;
  scopes: ApiKeyScope[];
  expires_in: ApiKeyExpiresIn;
}

export interface ApiKeyUpdateInput {
  name?: string;
  expires_in?: ApiKeyExpiresIn;
}

export interface JobError {
  code?: string;
  message?: string;
  failed_keys?: string[];
}

export interface Job {
  job_id: string;
  type: string;
  status: 'running' | 'done' | 'failed' | 'partial';
  progress: number;
  total: number;
  cursor?: unknown;
  /** 服务端返回 `{code,message,failed_keys}`；兼容旧数据 / mock 的字符串形态。 */
  error?: JobError | string | null;
  result?: Record<string, unknown> | null;
}

export interface AssetItem {
  asset_id: string;
  filename: string;
  size: number;
  created_at: number;
  ref_count: number;
  public_ref_count: number;
  url: string | null;
}

export interface FileItem {
  file_id: string;
  filename: string;
  size: number;
  content_type: string;
  created_at: number;
}

export interface GraphNote {
  note_id: string;
  title: string;
  slug: string;
  category_path: string;
  tags: string[];
  created_at: number;
  updated_at: number;
  links: string[];
  /** 正文引用的附件 file_id（Markdown 链接或 HTML src/href）。 */
  files: string[];
}

export interface GraphData {
  notes: GraphNote[];
}

export interface PublicNote {
  token: string;
  title: string;
  updated_at: number;
  /** null 表示永不过期。 */
  expires_at: number | null;
  content: string;
  /** 正文引用的公开图片（CDN 地址）。 */
  images: Array<{ asset_id: string; url: string }>;
}
