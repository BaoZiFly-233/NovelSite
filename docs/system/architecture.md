# 系统架构与代码地图

这篇讲系统分层、请求怎么走、每段代码放在哪。具体专题细节去对应文档：前端看 [frontend.md](frontend.md)，接口看 [backend.md](backend.md)，表结构看 [data.md](data.md)，权限看 [security.md](security.md)。

## 1. 技术栈与总体拓扑

- 前端与 SSR：React 19、React Router 7（Framework 模式 SSR）、Vite、Tailwind CSS v4、Base UI / COSS / Vaul 等基础控件。
- 后端：Node.js 24 原生 `node:http` + 自研轻量路由（`server/src/lib/http.ts`），**不是 Express**。
- 数据库：Node 内置 `node:sqlite`（`DatabaseSync` 同步 API，WAL 模式），**没有 ORM**。
- 媒体与压缩：本地文件系统存储上传文件（`UPLOAD_DIR`），压缩包处理用 `fflate`。

```text
浏览器
 ├─ 首次请求 / 直达链接 ──> SSR (React Router 7, app/)
 │                            └─ 服务端 fetch ──> API (API_URL)
 └─ 客户端导航 / 交互 ────> API (/api/v1/..., 同源 Cookie Session)

API 内部：
HTTP 请求 → lib/http.ts（限流/Origin/解析/鉴权/路由 meta）
         → routes/*.routes.ts（参数校验、调用 service）
         → services/*.ts（业务规则、权限、事务、审计、通知）
         → db/client.ts（node:sqlite）/ 文件存储 / cache / SSE / jobs

hf 预览（独立于生产业务部署）：
hf CLI / TUI / Control / --agent
   → HfCore（单一生命周期核心）
   → SnapshotManager（公开快照下载、校验、manifest、latest）
   → ServiceManager（临时运行副本、构建、进程启停、健康检查）
   → RunStateStore（运行状态、锁、日志）
```

## 2. 请求从浏览器到数据库的两条路径

### 路径 A：首屏 SSR 请求

1. `app/routes.ts` 匹配路由，执行对应 `app/routes/*.tsx` 的 `loader`。
2. `loader` 通过 `app/lib/api.server.ts`（或 `app/lib/data.server.ts` 封装的聚合加载）请求 API。
   - 内部 base URL 取 `API_URL ?? PUBLIC_API_URL ?? http://127.0.0.1:8787`。
   - 请求带 `requestId`（`AsyncLocalStorage`）和超时控制（约 4 秒）。
   - 上游报错或响应结构不符 envelope 时抛 `Response`（通常归一为 503），404 按 404 返回；**不要把上游故障静默变成“空列表”**。
3. 页面组件通过 `ContentProvider` / `useContentSnapshot()` 或直接 `useLoaderData()` 消费数据。
4. `app/entry.server.tsx` 流式渲染 HTML（含 CSP nonce），`app/lib/security.server.ts` 与 `app/lib/cache.ts` 决定安全响应头与 `Cache-Control`。

### 路径 B：客户端交互与登录后请求

1. 组件调用 `src/services/` 中的方法，底层统一走 `src/lib/api.ts` 的 `apiRequest` / `publicRequest`。
2. `src/lib/api.ts` 负责拼接 base、处理 Cookie session、`x-session-id` 校验（防跨标签页换号后旧请求写脏数据）、合并 signal、解析统一错误 `{ code, message }`。
3. API 端 `server/src/lib/http.ts` 完成：body 大小限制、IP 限流、写请求 Origin 校验、路由匹配、`route.meta.auth` / `route.meta.admin` 检查、session 认证。
4. 进入 `routes/*.routes.ts` → `services/*.ts` → 参数化 SQL / 文件存储 / 缓存失效 / SSE 推送。

## 3. 目录职责与边界

| 目录/文件 | 负责什么 | 不应该放什么 |
|---|---|---|
| `app/routes.ts` | 所有 URL 路由表的唯一注册处 | 页面业务细节 |
| `app/routes/*.tsx` | `loader`、`meta`、`headers`、ErrorBoundary、组装页面 | 直接连 SQLite、写业务规则 |
| `app/lib/*.server.ts` | SSR 侧 API fetch、缓存头、安全头、session 判断、nonce | 浏览器专属代码 |
| `app/root.tsx` | HTML 骨架、主题初始化脚本（带 CSP hash）、根错误边界 | 页面业务请求 |
| `src/pages/` | 页面主体组件与页面内交互 | SSR fetch（首屏数据应由 loader 给） |
| `src/components/` | 按领域分组的组件（`book/`、`reader/`、`layout/`、`ui/`、`coss/` 等） | 跨层直接 import server 代码 |
| `src/services/` | 客户端 API 调用封装与 zustand store 适配 | 复杂 DOM 操作 |
| `src/hooks/` | 阅读位置、翻页过渡、分页、预加载、TTS、离线等可复用 hooks | 全局样式定义 |
| `src/lib/` | `api.ts`、章节缓存、主题脚本、工具函数 | 服务端私有模块 |
| `src/motion/` | 动效 token、WAAPI 动画所有权、导航方向与渐入逻辑 | 业务数据请求 |
| `server/src/routes/` | HTTP 方法/路径注册、OpenAPI summary/meta、参数提取、权限 meta | 大段 SQL 与业务状态机 |
| `server/src/services/` | 领域业务逻辑、SQL、事务、审计、权限规则、状态流转 | 直接操作 Express 风格的 req/res |
| `server/src/lib/` | `http.ts` 路由/响应、鉴权、缓存、SSE、限流、日志、存储、指标 | 具体业务规则 |
| `server/src/db/` | `schema.ts` 表结构、索引、触发器；`client.ts` 连接与 `run/get/all/transaction/ensureColumn` | 页面文案 |
| `shared/contracts/` | 前后端共享的 TypeScript 类型、常量枚举、纯函数校验 | 依赖 `window` 或 `node:fs` 的代码 |
| `scripts/hf/` | 预览快照、构建、进程、控制中心、Agent 协议 | 正式业务逻辑 |

## 4. 路由分组速查（`app/routes.ts`）

所有页面都在 `shell.tsx` 布局之下（`shell.tsx` 负责外层壳，各页自行决定边距与宽度）。主要路由：

- 发现与阅读：`/`（首页）、`/browse`、`/ranking`、`/search`、`/book/:id`、`/read/:bookId/:chapterId`、`/spring`（breeze 页）。
- 社区与站务：`/community`（主题书单）、`/circle`（同好广场）、`/announcements`、`/standards`、`/support`（反馈；`?scope=inbox` 为客服收件箱）。
- 个人中心：`/shelf`（书架）、`/library`（个人库入口）、`/history`、`/notifications`、`/settings`、`/u/:id`（公开用户/作者主页）、`/profile` 类入口见导航。
- 创作与审核：`/creator`（作品与存稿管理）、`/creator/write/:bookId`（独立写作页）、`/editor`（编辑审核工作台）。
- 管理后台：`/admin`（站务与运营后台，管理员或特定岗位可访问对应子区）。
- 身份：`/login`、`/forgot-password`。
- 旧链接兼容：`/works/:id`、`/authors/:id`、`/read/:chapterId` —— 保留兼容职责，不在新功能里扩散旧 URL，删除前先查引用与外链影响。
- 兜底：`*` → `not-found.tsx`（返回真实 404，不伪装成 200 首页）。

SSR API 路由注册分域见 `server/src/routes/index.ts`：auth、users、catalog、editorial、social、me、notifications、misc、seo、admin。具体 method/path 以各 `register*Routes` 函数及运行时 `/api/openapi.json` 为准。

## 5. 数据归属（四种存储四种命）

| 数据 | 存在哪 | 谁负责 |
|---|---|---|
| 账号、密码哈希、session、作品投稿、评论、书架、通知、工单 | 业务 SQLite（`DB_FILE`）+ `UPLOAD_DIR` | 业务 API；备份用 `pnpm server:backup` |
| 预览用的公开内容快照 | HF `snapshots/<id>/library.db` 与 `uploads` | HF SnapshotManager；不可原地修改 |
| 预览进程实际读写的数据 | HF 当前 run 目录下的临时副本 | 预览进程；停服清理，不写回快照 |
| 主题、字体大小、阅读偏好、本机草稿与游客进度 | 浏览器 localStorage / IndexedDB 等（带版本与账号隔离） | 客户端本地辅助；不能当账号数据权威来源 |

## 6. 安全与缓存的结构性约束

- **公开缓存 vs 私有响应**：公开匿名页面可配公共缓存/ETag，但必须正确处理 `Vary: Cookie`；任何带登录态、私有列表、审核材料、个人设置的响应必须 `private, no-store` 或不进公共缓存。
- **CSP nonce 与 hash**：`app/entry.server.tsx` 与 `app/lib/nonce.ts` 给脚本发 nonce；主题内联脚本使用固定 hash 匹配。新增内联 `<script>` 必须走现有 nonce/hash 机制，绝不能把 `unsafe-inline` 加进 CSP。
- **防嵌入**：`frame-ancestors 'none'` 和 `X-Frame-Options: DENY` 是硬基线。`hf ui` 控制中心是独立页面，不用 iframe 嵌网站。
- **SSR 环境隔离**：`app/` 和 `src/` 里不要 import `node:sqlite`、`server/src/*` 或 Node 专属 secret 模块。共享类型放 `shared/contracts/`。

## 7. 部署拓扑简述

生产 Docker Compose（`docker-compose.yml`）包含三个服务：`api`（:8787）、`web`（SSR，:3000）、`nginx`（统一入口，示例对外 8080）。nginx 配置在 `deploy/nginx.docker.conf`，负责静态资源、`/uploads` 白名单、`/api`、SEO/RSS 与 SSE 转发。详见 [workflow/deployment.md](../workflow/deployment.md)。
