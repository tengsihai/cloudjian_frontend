# cloudjian_frontend

云笺 CloudJian 前端：面向 100 人以内小团队的在线 Markdown 笔记系统（PC 浏览器，≥1080px，中文 / 英文 / 日文），基于 React 19 + TypeScript + Vite 7 + Tailwind CSS 4 构建，静态产物发布到 S3 `web/` 并由 CloudFront 分发。

> 项目状态：**准备上线**。`release` 分支合并即上线。

## 功能一览

| 模块 | 能力 |
|-|-|
| 账号与登录 | Cognito SRP 登录（本地 mock 用演示账号）、AccessToken 自动续期、首次登录/重置后强制改密（428）、401 回登录页 |
| 笔记工作台 | 三栏布局（笔记本树 / 笔记列表 / 编辑器）；Markdown 预览、所见即所得、分屏、源码四种视图；CodeMirror 6 工具栏、表格、代码高亮、KaTeX 公式、Mermaid 图表、GitHub Alerts 提示块、Emoji 短码、思维导图、双链 `[[标题]]` 与反向链接、大纲、查找、图片/附件插入、文档统计 |
| 笔记本 | 单层笔记本新建/重命名/移动/删除；笔记本管理页（含回收站、统计） |
| 共享与分享 | 笔记/笔记本共享（`read` / `edit`）、共享收件箱、公开分享链接（`/p/:token` 匿名只读页）、权限变更拦截 |
| 版本与冲突 | 版本历史列表与 diff、回滚；412 冲突进入三栏合并面板 |
| 回收站 | 软删除列表、恢复、彻底删除（单篇 / 批量 / 笔记本 / 清空确认） |
| 搜索与图谱 | 全局搜索面板（`Ctrl/⌘+K`）、双链图谱与局部关系图 |
| 导出与任务 | 导出 ZIP / PDF；`202` 异步任务进入右下角任务中心，完成后自动下载 |
| 图片与附件 | 粘贴/拖拽上传图片、图片面板与灯箱、附件库与音视频内嵌播放 |
| 管理后台 | 用户管理（新建/修改/禁用/删除/重置密码，仅 `admin`）、索引重建 |
| 个人设置 | 个人资料、语言（中/英/日，随账号同步）、主题（跟随系统/浅色/暗色）、改密、笔记访问记录 |

## 技术栈

- React 19、TypeScript、Vite 7、Tailwind CSS 4、react-router-dom 7、@tanstack/react-query 5
- 编辑器：CodeMirror 6（`@uiw/react-codemirror` + Markdown 扩展）
- Markdown 渲染：marked、highlight.js、KaTeX、Mermaid、simple-mind-map、DOMPurify
- 认证：amazon-cognito-identity-js（SRP）
- UI：`src/ui/` 原语封装 `vitrea-ui`，图标 `lucide-react`
- 测试与静态检查：Vitest + Testing Library（jsdom）、Playwright 核心链路 E2E、ESLint + typescript-eslint + react-hooks
- 构建环境：Node.js 24（CI 与发布流水线）

## 浏览器支持

- 支持范围遵循 `cloudjian_docs`：最近两个大版本 Chromium / Safari，Firefox 尽力兼容；仅支持 ≥1080px 的桌面视口。
- 构建基线固定在 `vite.config.ts` 的 `build.target`：`safari16.4`、`chrome111`、`firefox113`（与 CSS `color-mix()` 的最低支持版本一致）。更旧浏览器不保证样式与交互正常。
- 源码不使用正则 lookbehind（`(?<!…)`），避免 Safari 16.0–16.3 在解析阶段抛出 `SyntaxError` 导致整站白屏；新增正则时请保持该约束。

## 目录

```text
cloudjian_frontend/
├── src/
│   ├── app/          # AuthContext、PreferencesContext、TaskCenter、ToastContext、useI18n
│   ├── components/   # 应用外壳、侧栏、搜索面板等共享组件
│   ├── features/     # note / notebook / graph 业务模块（编辑器、抽屉、冲突面板等）
│   ├── pages/        # 路由页面
│   ├── lib/          # api / mock / realApi / http / auth / i18n / markdown / mermaid / mindmap 等
│   ├── ui/           # UI 原语（包装 vitrea-ui）
│   ├── types/        # 共享类型
│   └── App.tsx       # 路由表
├── public/           # favicon 等静态资源
├── e2e/              # Playwright 核心链路 E2E（登录 → 新建笔记 → 编辑保存 → 刷新仍存在）
├── scripts/          # E2E 静态服务器（模拟 CloudFront 路径规则）
├── .env.example      # 本地连真实环境的环境变量示例
├── .github/workflows/# ci.yml（PR 校验）、deploy.yml（发布）
├── eslint.config.js  # ESLint flat config（含 react-hooks）
├── playwright.config.ts # Playwright 配置
├── vitest.config.ts  # Vitest（jsdom）
├── vite.config.ts    # base: '/web/'（硬要求）
└── package.json
```

## 页面与路由

| 路由 | 页面 | 权限 |
|-|-|-|
| `/login` | 登录 | 匿名 |
| `/change-password` | 首次设置 / 修改密码 | 已登录且需改密 |
| `/p/:token` | 公开分享页（只读） | 匿名 |
| `/notes`、`/notes/:noteId` | 笔记工作台 | 已登录 |
| `/shared`、`/shared/:noteId` | 共享给我工作台 | 已登录 |
| `/notebooks/manage` | 笔记本管理（含回收站） | 已登录 |
| `/graph` | 双链图谱 | 已登录 |
| `/settings` | 个人设置 | 已登录 |
| `/files/:fileId` | 附件链接跳转页 | 已登录 |
| `/admin/users`、`/admin/index` | 管理后台（用户管理 / 索引重建） | `admin` |
| `/403`、`/404`、`*` | 错误页 | 所有用户 |

## API 与认证

- 页面统一从 `src/lib/api.ts` 导入 `api`；`ApiClient` 类型由 `mockApi` 推导，`src/lib/realApi.ts` 与 `src/lib/mock.ts` 必须保持相同的方法签名。
- `src/lib/config.ts`：设置 `VITE_API_URL` 时走 `realApi`，否则走 localStorage 的 mock 数据；`VITE_USER_POOL_ID` + `VITE_CLIENT_ID` 齐全时走 Cognito SRP，否则走演示账号。
- `src/lib/http.ts`：解包 `{statuscode, body}` 信封并返回 `ETag`；附加 `Authorization: Bearer <AccessToken>`；401 先尝试恢复会话并重试一次，仍 401 跳登录；428 跳改密页；普通请求 30 秒超时（含读取响应正文），S3 直传 10 分钟超时。
- 本地存储统一经 `src/lib/storage.ts` 容错访问，存储被禁用时页面降级运行；根路由 `errorElement` 提供渲染异常重试与诊断信息复制。
- 全局异常上报：`src/lib/errorReporting.ts` 监听 `window` 的 `error` / `unhandledrejection`，路由错误页也通过同一通道上报；配置 `VITE_ERROR_REPORT_URL` 后以 `text/plain` JSON 正文优先 `navigator.sendBeacon`（回退 keepalive `fetch`）发送，自动去重并限制每页 20 条。载荷只含错误摘要 / 堆栈、当前路径、构建 SHA / 时间与 UA，剥离 URL 查询串与 Bearer token；未配置时不上报且不影响页面。
- 只使用 AccessToken（`token_use=access`）；客户端自动续期，登录态多标签页同步。
- 业务语义：`412` 进入三栏冲突合并面板，`202` 进入任务中心，`403` 展示服务端 `error_message`。
- 本地 mock 演示账号（密码均为 `demo`）：`zhang.wei`（admin）、`li.na` / `wang.bo`（user）、`newbie`（需首次改密）。

## 多语言与主题

- `useI18n()` → `t('中文原文', vars)`；中 / 英 / 日三语，`en` / `ja` 词表在 `src/lib/i18n.ts`，缺失翻译回退中文。
- 主题支持跟随系统 / 浅色 / 暗色，`index.html` 在首帧前写入 `data-theme` 避免闪烁；偏好随账号同步。

## 本地开发

```bash
npm ci
npm run dev        # http://localhost:5173
npm run lint       # eslint .
npm run test       # vitest run
npm run test:e2e   # Playwright 核心链路 E2E（先构建，再用本地静态服务器启动）
npm run typecheck  # tsc --noEmit
npm run build      # tsc --noEmit && vite build
```

首次跑 E2E 需要安装 Chromium：`npx playwright install chromium`；如果本机已有 Chromium，
可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium npm run test:e2e` 直接复用。
E2E 启动的 `scripts/e2e-server.mjs` 模拟 CloudFront：无扩展名路径回退 `/web/index.html`，
静态资源从 `/web/*` 读取，因此可以用根路径验证真实路由行为。

不配置任何 `VITE_*` 时走 mock API + 演示账号，不依赖后端。连接真实环境时复制 `.env.example` 为 `.env.local` 并填写：

```bash
VITE_API_URL=https://<api-id>.execute-api.ap-northeast-1.amazonaws.com/dev
VITE_USER_POOL_ID=ap-northeast-1_xxxxxxx
VITE_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxxxxxxx
# 可选：前端错误上报接收地址；留空则不上报
# VITE_ERROR_REPORT_URL=https://errors.example.com/collect
```

API Stage 固定为 `dev`（接口基址的一部分，与分支/环境名无关）。`VITE_API_URL` 非空即走真实接口；`VITE_USER_POOL_ID` / `VITE_CLIENT_ID` 缺失时仍使用演示账号。本地不要向 S3 推送产物、不要手动失效 CDN：发布只能由 `deploy.yml` 执行。

## 流水线与发布

| 工作流 | 触发 | 做什么 | 凭证 |
|-|-|-|-|
| `ci.yml` | PR → `release`、push `release` | Node 24：`npm ci` + `npm run lint` + `npm run test` + `npm run typecheck` + `npm run build` + Playwright Chromium + `npm run test:e2e` | 无 |
| `deploy.yml` | push `release` | 校验合并来源 → OIDC → 读 SSM → 构建 → 上传 hidden sourcemap artifact → `s3 sync`（排除 `.map`）→ 失效 CDN → 线上探测 → 写发布记录 | `environment: release` |

分支模型：`feat/*` → PR 到 `release`（合并即上线）→ PR `release` → `main`（只归档）。禁止直推 `release`；`cloudjian_docs` 是接口与页面行为的唯一真源，涉及页面/交互变更需先有文档 PR。

首次使用需在仓库 Settings → Environments 建 `release`，加 Variable：

| 变量 | 值 |
| --- | --- |
| `AWS_ROLE_ARN` | `arn:aws:iam::<account-id>:role/cloudjian-gha-frontend-role`（实际账户以 infra 输出为准） |
| `ERROR_REPORT_URL` | 可选；前端错误上报接收地址，构建期注入 `VITE_ERROR_REPORT_URL` |

该角色只能写 `s3://<bucket>/web/*`、只能失效指定分发、只能读 `/cloudjian/*` 参数，并写 `/cloudjian/release/frontend`。

部署契约（构建期从 SSM 读出）：

| SSM 参数 | 注入变量 / 用途 |
|-|-|
| `/cloudjian/api-url` | `VITE_API_URL`：后端 HTTP API 基址 |
| `/cloudjian/user-pool-id` | `VITE_USER_POOL_ID`：Cognito 用户池 |
| `/cloudjian/client-id` | `VITE_CLIENT_ID`：Cognito 客户端 |
| `/cloudjian/bucket` | 静态资源落 `web/` 前缀 |
| `/cloudjian/cdn-domain` | 发布后线上探测 |
| `/cloudjian/cdn-arn` | 末段为分发 ID，用于 CDN 失效 |

构建还注入 `VITE_BUILD_SHA` 与 `VITE_BUILD_TIME`。`vite.config.ts` 使用 `sourcemap: 'hidden'` 生成不带 `sourceMappingURL` 的 map；发布流水线把它作为 `frontend-sourcemaps-<sha>` artifact 保留 30 天，并在 `s3 sync` 中排除 `*.map`，避免源码映射经 CDN 公开。缓存策略：带 hash 的静态资源 `max-age=31536000, immutable`；`index.html` `no-cache,must-revalidate`；`favicon-v2.svg` 单独 1 小时短缓存。`s3 sync --delete` 会清理旧资源。

## 发布路径约束

CDN 的 viewer-request Function 只放行 `/web/*` 与 `/users/{uuid}/assets/public/*`，其余带扩展名的路径一律 403，只有**无扩展名**路径会被 rewrite 到 `/web/index.html`。所以 `vite.config.ts` 必须保持 `base: '/web/'`，发布后也只能从根路径 `https://<cdn-domain>/` 探测。

## 关联文档

- `cloudjian_docs/frontend/01-页面清单.md`、`02-设计交付说明.md`：页面、交互与设计规范真源
- `cloudjian_docs/共同文档/04-接口文档.md`：路由与报文唯一真源
- `cloudjian_docs/infra/05-SSM参数总线.md`：SSM 参数契约
