# 后端与 API

这篇讲服务端代码怎么写、路由怎么注册、事务与幂等怎么保证、缓存怎么失效，以及 SSE、上传、导入导出和后台任务的边界。

## 1. 请求处理链与启动流程

服务端入口 `server/src/index.ts`，路由注册 `server/src/routes/index.ts`，HTTP 基础设施 `server/src/lib/http.ts`。

```text
HTTP 请求
 → Context（url、method、ip、requestId、limits）
 → body 大小限制（认证接口更严）与 Origin/CSRF 检查
 → 路由匹配（server/src/lib/http.ts 的 createRouter）
 → 限流检查（全局 IP 桶 + 敏感接口桶 + /auth/* 独立桶）
 → route.meta.auth / route.meta.admin 与 session 认证
 → routes/*.routes.ts 处理函数（参数校验 helper、调 service）
 → services/*.ts（权限、SQL 事务、缓存失效、afterCommit 通知）
 → 统一 envelope 或 HttpError 响应
```

关键事实：
- **不是 Express**：handler 接收自定义 `Context`（`ctx.req`、`ctx.res`、`ctx.user`、`ctx.params` 等），用 `param(ctx, 'id')`、`query(ctx, 'q')`、`body(ctx)`、`required()` 等 `server/src/lib/params.ts` 辅助函数取值和校验。写路由前先看同文件现有写法。
- **服务器超时**：keepAlive 65s、headers 66s、request 30s。长时间连接（SSE）和流式媒体走各自的连接处理，不受普通 30s 请求限制。
- **错误处理**：业务失败抛 `new HttpError(status, message, code)`。`code` 是稳定字符串（如 `REVIEW_REQUIRED`、`CHAPTER_CONFLICT`），前端会按 `code` 做分支；不要改成只靠匹配中文 `message`。
- **响应格式**：成功响应由 route/service 返回数据并按 `paginated()` 或 JSON envelope 包装（常见 `{ data: ... }`，分页带 `meta: { total, page, pageSize, totalPages, hasMore, ... }`）。`app/lib/api.server.ts` 对 SSR 响应有 envelope 校验，改响应形状前先查 SSR 调用方。
- **启动顺序**：打开 SQLite 并初始化 schema（`CREATE ... IF NOT EXISTS` + `ensureColumn` + 触发器/视图）→ 仅在库为空且 `AUTO_SEED=true` 时 seed → 启动后台任务 `jobs` → listen → 输出 `/api/health`、`/api/docs`、`/api/openapi.json`。
- **优雅退出**：停止接受新连接 → 停后台任务 → 关闭 SSE/维护连接 → flush 延迟写入的浏览量等计数 → WAL checkpoint 并关闭 DB（带强制退出超时兜底）。

## 2. 路由分域与 OpenAPI

| 文件 | 负责领域 |
|---|---|
| `auth.routes.ts` | 注册、登录、登出、会话、2FA（验证器/恢复码/可信设备）、邮箱绑定与验证码、找回密码、邀请码、注销申请 |
| `users.routes.ts` | 公开用户/作者资料、公开统计、关注状态、时间线（注意个人阅读统计仅限本人/管理员） |
| `catalog.routes.ts` | 首页、书库、分类与标签计数、作品/章节读取、阅读跟踪、书评与榜单、搜索与联想/热搜、导引、阅读进度公开部分；同时挂载创作侧作品/章节 CRUD（`/books`、`/chapters`）与草稿接口 |
| `editorial.routes.ts` | 发布策略查询（`/creator/publishing`）、管理员发布策略开关、作者投稿单提交/查询/撤回/排期、编辑审核队列与任务操作 |
| `social.routes.ts` | 评论与段评、同好广场、点赞/关注/举报、书评、主题书单、弹幕、阅读时长等社交互动 |
| `me.routes.ts` | 书架与偏好、阅读进度、历史（含搜索与清空）、书签（含位置与搜索）、笔记（含检索与想法编辑）、个人通知偏好、我的申请与反馈 |
| `notifications.routes.ts` | 通知收件箱、通知搜索、批量操作（`batch`）、分类未读计数、SSE 流与 stream ticket |
| `admin.routes.ts` | 用户列表/封禁/改角色/岗位分配/查看与强制下线会话、评论等内容审核（`comments/posts/reviews`）、举报、公告、推广位与推广申请、站内广播、作者/吧友/收录核查、小说导入、注销审核、书库运营配置（curation）、站点展示配置（display）、审计日志、计数重算与会话清理、schema 状态 |
| `misc.routes.ts` | health、metrics、docs/openapi、客服工单与客服收件箱、通用反馈支持 |
| `seo.routes.ts` | sitemap、RSS、OG 分享图等 |

**OpenAPI 是运行出来的**：启动 API 后访问 `/api/openapi.json` 和 `/api/docs`。不要在 Markdown 里手抄维护几百行端点表（必然过期）。新路由记得在第三个参数 meta 里写正确的 `summary`、`tags`、`auth`/`admin` 标记，让文档和 `auth` 鉴权同步生效。

## 3. 新增或修改接口的设计规范

每个新接口都要能明确回答：
1. method + path（统一挂在 `/api/v1/` 下；health/SEO 等现有例外不动）。
2. 鉴权与归属：匿名可访问还是必须登录？按 `role` 还是 `staff_duties` 还是资源 `owner_id`？私有资源返回 403 还是 404？
3. 输入边界：query/body 类型、字符串长度上限、枚举白名单、数组长度上限（如单次批量通知操作 ID 上限 1000、目录批量上限 1000）。拒绝多余/错误类型，不依赖前端表单约束。
4. 幂等与并发：重复点击或重试同一请求会不会建出两条记录、扣两次库存式额度？用业务幂等键（如 `requestId` + 内容指纹）或唯一约束 + 乐观锁版本号（`version` / `baseVersion` / `expectedUpdatedAt`）。冲突返回 `409` 和稳定 `code`。
5. 缓存：响应是否私有（`private, no-store`）？写入后需要失效哪些公共缓存 key？
6. 测试：正常路径 + 匿名 + 非拥有者 + 越权角色/岗位 + 参数边界 + 幂等重试/并发冲突。

## 4. SQL、事务与幂等原则

代码：`server/src/db/client.ts`。

- 所有 SQL 用 `get` / `all` / `run` 参数化查询。模糊匹配如果包含用户 `%` / `_`，要 `ESCAPE '\'` 并转义，或像笔记/通知检索一样用 `instr(column, ?)` 做纯字面子串匹配。
- **事务保持同步**：`transaction(() => { ... })` 里只做 DB 读写；不 `await` 邮件、HTTP 或文件网络上传。需要“事务成功后才执行”的副作用（如发通知 push、SSE 广播）使用 `afterCommit` 机制或事务返回后再执行。
- **外部副作用幂等**：邮件发送、通知投递等如果失败重试，复用同一个业务幂等键（例如投稿发布使用 `'approved-' + id` 作为发布 `requestId`；客服邮件重试复用原幂等键，且只对明确失败状态重试，最多 3 次）。
- **分页与计数一致**：列表查询和 `COUNT(*)` 必须共用同一组 `WHERE` 条件，先过滤再分页，避免翻页漏项或 `total` 对不上。判断“是否还有下一页”用 `meta.hasMore` / `totalPages`，前端不要靠“当前页长度 < pageSize”猜。
- **搜索词隐私**：个人历史、笔记、通知、书签的搜索词放 **POST JSON body 的 `q`**（返回 `private, no-store`），不要放 URL query 里（URL 会进访问日志和浏览器历史）。公共作品搜索的筛选参数可以进 URL（可分享），但写入 `search_logs` 的公共热词必须设置最低聚合门槛（如最低出现次数 ≥3），防止单人低频搜索词泄露到公开热榜。
- **改稿与计数**：正文变动时同步维护 `chapters.word_count`、`books.word_count` / `chapters_count` / `page_count` 等冗余字段（参考 `creator.service.ts` 与 `outline.service.ts`），并在事务内完成；大批量计数修正走 `recalculateCounters` 而不是日常请求里现算全站。

## 5. 缓存体系与失效

存在多层缓存，改一处不代表全链路一致：

| 层 | 位置 | 行为 |
|---|---|---|
| 进程内查询缓存 | `server/src/lib/cache.ts`、`cached-response.ts` | 缓存公共聚合查询/响应；`run()` 按表映射失效对应前缀（如 `home:`、`site:`、`book:`、`chapter:`、`rankings:`、`categories:`、`seo:` 等） |
| SSR HTML / data 缓存与 ETag | `app/lib/cache.ts`、`app/entry.server.tsx` | 公开匿名路径可缓存，带 Cookie 或私有路径 `private, no-store` |
| nginx / CDN 代理缓存 | `deploy/nginx*.conf` | 不应默认对普通 API 做全局 SWR 缓存；尊重应用层 `Cache-Control` 和 `Vary: Cookie` |
| 浏览器端缓存 | `src/services/`、hooks、`chapter-cache.ts` | 会话切换清理，预取缓存校验作品归属 |

改缓存时的注意点：
- 新建表并在 `service` 里写入后，检查它影响的公开聚合是否会被 `cache.ts` 的表→前缀映射失效；新表若不在映射里，要么补映射，要么在事务提交后显式 `cache.invalidate(...)`。
- 章节或作品正文变更要同时考虑 `book:`、`chapter:`、首页相关、分类与 SEO/RSS 缓存。仅改资料（如书名）也会影响 `book:`、`home:`、`categories:` 等。

## 6. SSE 与通知实时性

- 通知连接由 `server/src/lib/sse.ts` 管理，支持 Cookie session 或短期 stream ticket（`/api/v1/notifications/stream-ticket`）连接，按 session 撤销/用户封禁关闭对应流。
- 客户端断线重连后用增量游标/版本拉取补齐，不能保证“SSE 推过一次就永远不用查库”；列表已读/未读数以服务端状态为准。
- SSE 代理要求：nginx 必须 `proxy_buffering off`、HTTP/1.1、`Connection` 清空、较长读超时。反代默认缓冲会导致“通知延迟几十秒一起弹出”。
- 写 DB 事务回滚时不能往外推已提交的 SSE 事件（`afterCommit`）。

## 7. 上传、私有媒体、导入与导出

### 公开与私有媒体

- 公开上传文件放 `UPLOAD_DIR` 对应公开目录，通过 `/uploads/` 访问（具体由 `lib/storage.ts` 和静态处理决定）。
- 私有路径（`private/...`）不走公开静态服务，使用鉴权接口或短期票据（`lib/stream-tickets.ts`、`lib/private-media.ts`）。
- 上传服务（`upload.service.ts`）校验真实解码格式、像素、大小和归属；私有画页（未发布漫画页）只有作者本人或符合审核规则的编辑可读，已被公开章节引用的图才转为公开可读。

### 小说导入（`novel-import.service.ts`）

- 支持扩展名：`txt`、`md`、`doc` / `docx`、`zip`、`epub`（图文 EPUB 与压缩文本合集）。
- 目标：普通作者导入自己的存稿箱（`creator_manuscripts`）；管理员在 `/admin` 导入时可预览分章并选择目标作品/作者后写入存稿箱（不会未经确认直接公开章节）。
- 安全边界：文件大小上限（如单文件 6 MiB、最多 500 章）、在独立 worker 中解析 ZIP/EPUB（防解压炸弹：限制解压总量、单项大小、图片张数与超时），不抓取远程图片 URL。具体数值以 `novel-import.service.ts` 代码常量为准。
- 导入前 `previewNovel` 预解析展示分章结果，`confirmNovel` 才落库，写入带 `requestId` 幂等保护。

### 作品导出（`novel-export.service.ts`）

- 只有作品本人（或规则允许的管理员）可导出。支持四种格式：`txt`、`json`、`epub`（图文 EPUB）、`zip`（含未公开草稿/存稿与图片文件的完整备份）。
- 数据范围差异：TXT / JSON / EPUB 只包含已发布公开章节；**完整 ZIP 会包含非公开草稿/存稿**，因此导出文件本身属于私有数据，不可放到公共静态目录。
- 有大小与并发保护：单次导出限制总正文字节、图片张数与图片总大小，超限返回 `413 EXPORT_TOO_LARGE` 或 `409 EXPORT_ART_MISSING`（引用图片文件缺失）；同时只允许一个导出任务进行（`429 EXPORT_BUSY`）。用 `fflate` 压缩，不在内存无限制堆积巨型 Buffer。

## 8. 后台任务、日志与指标

- `server/src/jobs.ts`：定时执行到期定时发布（`processApprovedSubmissions` / 存稿箱到期任务）、已读通知清理（按 `retention_days`）等维护工作。测试设 `DISABLE_JOBS=true` 关闭外部副作用。
- `logger.ts`：结构化输出，含 `requestId`、status、latency、必要非敏感字段；不记录 Authorization、Cookie、密码、验证码、邮件正文、用户私稿正文。
- 慢 SQL：记录脱敏后的 SQL 模板与耗时到 `db.slow-query` 指标，不附带完整参数正文。
- `metrics.ts` / `operational-metrics.ts` 暴露请求、DB busy/慢查询、缓存与运营指标；`/api/metrics` 在生产应配置 `METRICS_TOKEN` 保护。
- 浏览量等低精度统计允许延迟批量写（`runDeferred`）；退出时若 flush 失败会与主业务日志分开处理，排障时不要把它误判成整库写入失败。

## 9. 后端改动的最短验证路径

1. 跑最相关测试文件：`node --import ./server/seed-loader.mjs --test server/test/<相关>.test.ts`（日常直接用 `pnpm server:test` 跑全部，见 [testing.md](../workflow/testing.md)）。
2. `pnpm server:typecheck`；若改了 `shared/contracts` 或 SSR 消费的字段，再跑 `pnpm typecheck` 与 `pnpm build && pnpm test:ssr`。
3. 权限类改动检查四类角色与四种岗位的反向用例；缓存类改动验证“写后立即读是新数据”与“两个账号互不串数据”。
4. 涉及数据库结构/索引：测空库新建、旧库升级、外键级联和事务回滚（失败时中间数据不残留）。
