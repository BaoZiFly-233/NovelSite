# 架构与代码地图

## 1. 系统边界

海风团是一个 React 19 + React Router 7 SSR Web 应用，配有独立 Node.js HTTP API、SQLite 业务库和本地真实数据预览工具。

主要技术栈是 Vite、TypeScript、Node 原生 `node:sqlite`、服务端 node:http 自制 request/router 基础设施。不要凭 package 名称推断它采用 Express、ORM 或单纯 SPA。

```text
访客浏览器
  ├─ SSR 文档与页面数据
  │    app/routes/*.tsx
  │      → app/lib/data.server.ts / api.server.ts
  │        → 内部 API_URL
  └─ 登录后交互和客户端导航
       src/services/ + src/lib/api.ts
         → /api/v1/...（同源或由网关转发）

Node HTTP API
  routes → services → SQLite / 上传文件
                    → 缓存失效 / 通知 / 后台任务

真实预览管理器（独立于生产部署）
  hf → HfCore → SnapshotManager / ServiceManager / RunStateStore
     → API(6035) → SSR(6036) → Gateway(6034)
```

## 2. 服务端渲染层 `app/`

| 位置 | 责任 |
|---|---|
| `app/routes.ts` | React Router 路由表，所有公开 URL 的集中来源 |
| `app/routes/shell.tsx` | 统一应用外壳 |
| `app/routes/*.tsx` | loader、页面组合、元信息和 HTTP 错误响应 |
| `app/entry.server.tsx` | SSR stream、CSP nonce、Cookie 和公开缓存响应 |
| `app/root.tsx` | 根 HTML、主题初始化、字体与根错误边界 |
| `app/lib/api.server.ts` | 服务端 API fetch、超时、requestId、envelope 检查 |
| `app/lib/data.server.ts` | 将 API 数据整理成页面使用的 `ContentSnapshot` |
| `app/lib/cache.ts` | 公开页面通用缓存头 |
| `app/lib/security.server.ts` | CSP、frame、Referrer、Permissions 等响应头 |
| `app/lib/session.server.ts` | 服务端对会话状态的只读判断；不是登录业务实现 |

SSR 内部请求必须走 `API_URL` 或 `PUBLIC_API_URL` 的回退，不能把相对地址交给 Node fetch。`app/lib/api.server.ts` 当前为请求设置约 4 秒超时，上游异常会转换为 503，不应当把任意 503 当“内容不存在”。

### 路由分组

- 公开发现：首页、`spring`、`browse`、`book/:id`、`read/:bookId/:chapterId`、`ranking`、`search`。
- 公开社区与站务：`community`、`circle`、`support`、`announcements`、`standards`、`u/:id`。
- 个人和互动：`library`、`shelf`、`history`、`notifications`、`profile`、`settings`。
- 创作与管理：`creator`、`creator/write/:bookId`、`studio`、`editor`、`admin`。`support?scope=inbox` 为客服队列，普通用户只能查看有权访问的反馈。
- 身份：`login`、`forgot-password`。
- 兼容：`works/:id`、`authors/:id`、`read/:chapterId`。
- 通配路由负责 not-found，不应偷偷返回成功首页。

## 3. 客户端层 `src/`

| 位置 | 责任 |
|---|---|
| `src/pages/` | 页面级组件和复杂交互，不承担 SSR fetch 的职责 |
| `src/components/book/` 等 | 作品、阅读、评论、社区等业务组件 |
| `src/components/layout/` | AppShell、导航、登录、账号、通知、主题和视图动效 |
| `src/components/ui/`、`coss/` | 现有控件基础；避免同外观再建多套不一致组件 |
| `src/hooks/` | 章节分页/画廊、通知、跨页/跨标签同步、阅读偏好、离线、TTS |
| `src/services/` | API 请求和页面业务适配 |
| `src/lib/api.ts` | 浏览器会话、鉴权请求、超时、广播和错误 |
| `src/lib/content-context.tsx` | 页面数据上下文与客户端消费边界 |
| `src/lib/persist-storage.ts` | 版本化和账号隔离的浏览器持久化辅助 |
| `src/lib/chapter-cache.ts`、`reader-*` | 已授权公开内容阅读缓存与展示偏好 |
| `src/config/site.ts` | 应用含义的站内配置，不代替服务端部署配置 |
| `src/index.css` | 全局 token、排印、样式和响应式约定 |

客户端服务与 SSR 是两种入口，不要在 React 组件中直接依赖 `node:sqlite`、server secrets 或 app server-only 引用。把类型放入 `shared/contracts/`，执行业务留在服务端。

## 4. API 与业务服务 `server/src/`

请求特点：

- `index.ts` 创建 Node HTTP server，并设置 keep-alive、headers 和 request timeout。
- `routes/index.ts` 注册 auth、users、catalog、editorial、social、me、notifications、misc、SEO、admin。
- 基础身份与在岗权限分开判断。作者通过创作接口保存草稿和提交修订；审核队列、租约及处理记录在 `editorial.service.ts`；公开版本由 `publication.service.ts` 维护。审核清单和内部意见不进入公开阅读数据。
- `lib/http.ts` 实现路由、context、静态公开上传文件、统一错误和请求维护。
- 正常业务主要放在 `services/`，避免路由承担复杂 SQL、缓存与权限拼接。
- 资源和动态信息应配稳定 requestId；不要在日志序列化请求体或凭证。
- SQLite 在 `db/client.ts` 打开 WAL、foreign key 和 busy timeout，初始 schema 在 `schema.ts`。
- `cache.ts` 管理业务公共缓存，`sse.ts` 管理通知连接，`jobs.ts` 管理后台任务。
- 启动只有业务数据库为空且 `config.autoSeed` 开启才 seed；生产应关闭，真实预览应禁用 demo 登录。

API 目录和 OpenAPI 从运行中的服务获得：

```text
http://127.0.0.1:8787/api/docs
http://127.0.0.1:8787/api/openapi.json
```

受支持的接口属于 `/api/v1/`。其他 health、metrics、docs、上传与 SEO 路径由各实际 route 定义；不要照本文件判断权限。

## 5. 共用契约 `shared/contracts/`

按领域提供账户与岗位、投稿与插图、目录、阅读与书架、策展、评论、通知和反馈等规则。内容类型和校验在此处共享，权限由 API 根据当前账号、岗位和资源归属校验。

建议变更新契约时同时阅读：

1. 服务端 service/route 或序列化 helper；
2. `app/lib/data.server.ts` 的 SSR consumption；
3. `src/types/`、`src/services/` 的客户端消费；
4. 持久化字段或旧缓存是否需要兼容；
5. OpenAPI 类型和对应测试。

## 6. 数据归属

| 数据 | 权威位置 |
|---|---|
| 用户、身份、session、收藏、进度、投稿、评论 | 业务 API + 业务 SQLite |
| 数据库路径 `DB_FILE` | 仅当前进程所属环境，不代替生产环境识别 |
| 正式上传和审核私有图片 | 本地 `UPLOAD_DIR` 或部署卷；私有文件不能直接静态公开 |
| 公开真实预览内容 | 经验证的 Snapshot 中的 `library.db` 和 uploads |
| 互动测试写入 | 当前 HF profile 的临时运行副本 |
| 阅读显示偏好、主题、适量草稿/游客进度 | 版本化浏览器存储，不能成为账号数据权威来源 |

真实快照与业务库即使复用相同表结构，也有完全不同的生命周期与保护语义。详见[数据](data-and-contracts.md)和[真实预览](preview-and-snapshots.md)。

## 7. 缓存与安全的关键关系

- 公开 SSR data 可以设置 CDN/SWR 缓存；带会话或私有路由必须 `private, no-store`。
- 整理 `Vary: Cookie`、ETag 时不能将“匿名可缓存”推广到登录后的内容。
- CSP 带 theme script hash 和脚本 nonce，修改 inline script 必须检查 hash/CSP，不要加 unsafe-inline 脚本绕过。
- 现有 `frame-ancestors 'none'` 与 `X-Frame-Options: DENY` 阻止嵌站；控制中心不要 iframe 预览或为了 UI 修改生产安全头。
- 客户端本地 token 不是 SSR 私有 loader 的凭证；私有数据应通过已定义的服务端 cookie 流程，不污染公开缓存。

## 8. 真实预览核心

- `config.mjs`：profile、目录、校验和密钥导出策略。
- `snapshots.mjs`：候选同步、验证、manifest、latest、迁移和差异。
- `services.mjs`：构建、端口、临时副本、健康检查和进程生命周期。
- `run-state.mjs`：状态、历史、锁和日志。
- `core.mjs`：对 CLI 和控制中心统一编排。
- `terminal.mjs` / `terminal-session.mjs`：按需加载的 Ink 终端界面、键盘操作和状态。`terminal-actions.mjs` 在工作线程调用同一个 HF 核心，避免复制快照和构建阻塞界面。浏览器和 Agent 不加载 Ink。
- `log-tail.mjs`：调试台和 `hf logs --follow` 共用的增量读取，处理断行、中文字符和日志轮转。服务状态常规轮询复用近期健康结果，手动诊断和启动验收仍执行真实检查。
- `control-server.mjs` / `control.html`：只作为本地辅助管理界面。

真实预览的服务 URL 与管理 UI URL 是两个不同来源；浏览页面不需要管理 token，`hf ui` 才是本地管理入口。

## 9. 部署与扩展

`docker-compose.yml` 把 api、web 和 nginx 分开；同域代理负责浏览器访问、静态公开媒体与 SSE 转发。`VITE_API_URL` 是构建时选项，SSR 的 `API_URL` 是运行时内部选项。

新增能力优先挂在现有应用域中：route → service → DB / storage → UI → tests。若模块间出现重复协议、重复缓存或重复进程管理，先理解原边界而不是增加第三套实现。
