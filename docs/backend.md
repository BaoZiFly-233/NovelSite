# 后端与 API

## 1. 入口与请求链

`server/src/index.ts` 启动原生 Node HTTP server，不是 Express。`createRouter()` 在 `routes/index.ts` 注册各域，请求在 `lib/http.ts` 中处理，业务 logic 主要在 `services/`。

```text
Node HTTP request
  → Context: URL/method/requestId/ip/limits
  → 路由匹配
  → 输入和鉴权
  → 业务 service
  → SQLite / storage / cache / 通知
  → JSON envelope 或统一错误
```

服务端内置 keepAlive 65s、headers 66s、request 30s。业务图片或长连接不是普通 30s 请求的简单替代，有各自实现。

启动步骤：查询书目、仅在允许 autoSeed 且为 DB 空时灌入、记录 schema 标记、启动后台 jobs、listen、输出 health/docs/openapi 地址。关闭流程停止接受新请求、停止 jobs、关闭 SSE/维护、flush 阅读浏览量、checkpoint 和关闭 DB，并有强制 timeout。

## 2. 路由分域

- `auth.routes.ts`：账号注册登录、session、邮箱和安全。
- `users.routes.ts`：公开用户资料与关联内容。
- `catalog.routes.ts`：首页、书库、分类、作者/作品/章节、排行、搜索、导引。
- `social.routes.ts` / `me.routes.ts`：互动、书架、阅读进度、书签、用户行为、社区。
- `notifications.routes.ts`：通知列表偏好和 SSE 流。
- `admin.routes.ts`：审核、作者工作流、公告、管理和运营。
- `misc.routes.ts`：health、metrics、docs、support等基础设施或杂项。
- `seo.routes.ts`：sitemap、RSS、OG 等搜索和分享入口。

当前 HTTP 路由由各 `register*Routes` 函数自身定义；不依赖 `routes/index.ts` 中的集中 method/path 列表。检索具体 API 时直接进入相应路由文件。

## 3. API contract

绝大部分业务接口路径属于 `/api/v1/`。启动后：

```text
/api/docs
/api/openapi.json
/api/health
/api/metrics（受配置保护）
```

接口目录以运行中的 OpenAPI 为真实来源，不在本 Markdown 复制几百行 endpoint。开发时同时读实际调用方、route、服务与测试。

每个新接口明确：

- HTTP method、path params、query、body size；
- 输入校验、归属、角色、session；
- data envelope、entities、metadata、paging；
- 404 未找到与 403 无权限，不泄漏资源隐私；
- 数据创建/更新/删除是否幂等；
- 缓存 key、Vary、失效；
- 参数化 SQL、外键和事务；
- 日志、SSE 或其它通知副作用；
- 测试公开、登录、无权限和边界输入。

正常成功的响应形态以 route 为准，常见是 `{ data: ... }`，分页增加 `meta`。`app/lib/api.server.ts` 校验服务端 envelope；不要让 loader 静默把结构异常转换为空数据。

## 4. 数据与 SQL

数据结构和参数化 helpers 见[数据与契约](data-and-contracts.md)。

服务端 SQL 经常包含统计 join、tag/category 聚合和读物集合，要让 SQL 与实际索引对应。新修改指标/评论/评分时先检查冗余计数、状态、可见性及级联删除。

`run()` 会在正常写入后按表名失效已知缓存。`runDeferred()` 用于浏览量等低精度批量数据，不应拿它承载需要立即确认的用户业务。

事务：当前 `transaction()` 为同步函数；网络、邮件和外部写入不要拖住 BEGIN IMMEDIATE 的 writer。并发变更是边改业务逻辑、边测试 SQLite busy、序列化与失败恢复，不能靠前端 prohibit duplicate click 保证。

### 业务事务和幂等边界

- SQLite 嵌套事务使用保存点。通知推送等对外动作在最外层提交后执行，回滚时丢弃。章节提交、发布和客服回复分别校验请求标识；重试同一业务操作应复用原标识。
- 投稿默认直接发布，可切为双审。领取审核任务的租约 90 秒，工作台每 30 秒续期；版本过期需刷新，不能自行覆盖。初审、复审由不同账号执行，禁止自审。作者只能查看公开意见。通过后支持立即发布、存稿或排期，任务应核对公开版本后再写入。
- `GET /api/v1/support/inbox` 支持队列、状态、搜索和分页；`PATCH /api/v1/support/:id/assignment` 比较原负责人及更新时间。站内回复写入成功后才投递邮件。`POST /api/v1/support/:id/mail/:message` 只重试明确失败的邮件，最多 3 次重试，复用原幂等键。超时、5xx、响应不完整或投递进程中断均须核对服务商记录，不自动重发。邮件服务接收不代表收件人已收件。当前不自动导入外部邮箱来信。
- `PATCH /api/v1/me/shelf/:bookId` 保留 `?pinned=` 兼容入口，JSON 更新 `groupName`、`readingState`、`notify`。单书静音优先于作者关注通知。`notifications/inbox` 按账号分页；`notifications/batch` 支持手动选择或跨页筛选和排除，已读自动清理默认关闭，可选 7、30、90、180 天。

### 同好广场检索

`GET /api/v1/circle` 的可选 `q` 与 `topic` 取交集，按书名、章节名和评论正文做字面检索。`q` 去除首尾空白后最多 100 个 UTF-16 代码单元。仅查询主动分享、仍然可见且账号正常的主章评，排除回复、下架作品和未发布章节。先筛选再计算总数和分页，每页默认 12 条。

### 阅读历史

`GET /api/v1/me/history` 读取当前账号的历史，每本书保留最近一次阅读。检索使用 `POST /api/v1/me/history/search`，搜索词仅在 JSON 正文的 `q` 字段传递，避免写入地址栏和访问日志。去除首尾空白后最多 100 字，留空返回全部。非 JSON 请求返回 415，缺失、非文本或超长的搜索词返回 400。

两个接口都要求登录，响应使用 `private, no-store`。只返回公开作品，按书名、作者或当前已发布的章节标题做字面子串匹配，英文字母忽略大小写。章节已撤回时仍可按书名和作者找到作品，章节显示「该章节暂不可读」，不能搜到旧标题。列表和总数共用筛选条件，按阅读时间降序、作品 ID 升序排列。`page` 和 `pageSize` 使用查询参数，默认每页 30 条，最多 100 条。页面依据 `meta.hasMore` 提供下一页。

书架确认清空后，`DELETE /api/v1/me/history` 删除本人的阅读历史与章节已读标记，保留续读位置、书签和笔记。同账号标签页用 `history-cleared` 通知失效，不传搜索词和记录。支持 Web Locks 的浏览器会对同源标签页的阅读登记和清空操作排序。缺少 Web Locks 时只在当前窗口内排队。

### 同章多书签

以下接口要求登录，只处理本人书签。查询和保存只接受仍然公开、已发布且归属匹配的章节。

| 请求 | 行为 |
|---|---|
| `GET /api/v1/me/bookmarks` | 可按 `bookId`、`chapterId` 过滤。按创建时间和 ID 降序，使用 `page`、`pageSize`，每页最多 100 条。返回 `data` 数组与 `meta`。 |
| `POST /api/v1/me/bookmarks/search` | JSON 正文的 `q` 去除首尾空白后最多 100 个 UTF-16 代码单元，空串返回全部。按本人可见书签的书名、当前章名、摘录进行字面检索，支持 `bookId`、`chapterId` 和分页参数。默认每页 30 条，`meta.total` 仅统计命中项。 |
| `GET /api/v1/me/library?notes=count&bookmarks=count` | 两个开关独立生效。书签摘要提供 `bookmarkCount`，指定仅计数时 `bookmarks` 为空数组，省略时兼容旧版最近 200 条。 |
| `POST /api/v1/me/bookmarks` | 传入 `bookId`、`chapterId`、`position`。同账号、同章、同版本、同位置重复请求返回原记录及 `created: false`。只有省略位置的兼容请求才切换旧版章级书签。 |
| `DELETE /api/v1/me/bookmarks/:id` | 仅移除本人指定记录，级联清理位置。 |

`position` 包含 `kind`、`index`、`offset` 和章节 `version`。小说 `text` 记录从零开始的段落序号与段内 UTF-16 偏移，`start` 表示章首，两项均为零。漫画 `comic` 记录从零开始的画页序号，偏移为零。服务端核验归属、范围和格式，按正文生成摘录，拒绝版本过期的写入（409）。章节更新时间变化时保守标记 `outdated`，包括仅修改标题的情况。旧书签的 `position` 为 `null`。

启动 API 时自动创建 `bookmark_anchors` 和索引，保留原书签表和数据。先部署 API，再部署前端。回退前端时保留新版 API，旧版 API 按章节切换，可能误删位置书签。需要回退 API 时先停写并备份数据库。

### 书架笔记

以下接口均要求登录，按会话中的账号查询，响应为 `private, no-store`。只有仍属公开作品、已发布章节的笔记可参与查询、计数和编辑。书名、作者及章节名取当前公开版本。

| 接口 | 行为 |
|---|---|
| `GET /api/v1/me/library?notes=count` | 返回可见笔记总数 `noteCount` 和空的 `notes` 数组，省去正文查询。不传该选项时保留原有最近 200 条笔记，同时提供总数。 |
| `POST /api/v1/me/notes/search?page=1&pageSize=20` | 只读检索。JSON 正文中的 `q` 必须为字符串，去首尾空白后最多 100 个 UTF-16 代码单元。空串列出全部。按书名、作者、章节名、划线和想法匹配字面子串，ASCII 字母不区分大小写，`%` 和 `_` 无通配含义。结果附 `bookTitle` 和 `bookAuthor`。关键词不进 URL。 |
| `GET /api/v1/me/notes` | 可同时传 `bookId` 和 `chapterId`。保留 `data` 数组，新增 `meta`，默认每页 100 条。 |
| `PATCH /api/v1/me/notes/:id` | 仅修改本人的 `thought`，保留摘录、段落、偏移与创建时间。客户端传入上次读到的 `expectedUpdatedAt`，版本不同返回 409 `NOTE_CHANGED`。旧客户端仍可省略版本。空白或超过 2,000 个 UTF-16 代码单元的内容返回 400。 |

两种列表均按创建时间、ID 降序排列，单页最多 100 条。翻页使用 `meta.page`、`totalPages` 和 `hasMore`，不从当前页长度推算。无需迁移数据库，先部署 API 再部署前端，回退时顺序相反。

## 5. 缓存

服务端和 SSR 至少存在以下层：

- `server/src/lib/cache.ts` 聚合业务资源缓存，通过表写入进行相关域失效。
- `server/src/lib/cached-response.ts` 负责服务端 HTTP 缓存响应相关处理，其公开 key 必须排除私有内容。
- `app/lib/cache.ts` 和 `app/entry.server.tsx` 提供公开 SSR/SSR data 策略与 ETag/Vary/Cookie 隔离。
- 浏览器 `src/services/`、`content-hooks.ts` 还可能实现本地数据缓存和客户端一致性。

修改其中一个层不代表全站缓存正确。登录态变动、作者修改作品、评论审核后可能同时影响：

```text
服务端 query cache → API响应 → SSR data → 页面状态 / 浏览器缓存
```

隐私关系见[安全与权限](security-and-permissions.md)。

## 6. 身份、权限与所有关系

身份由 `server/src/lib/auth.ts` 统一完成：密码 scrypt/salt、session token hashing、过期/撤销、user status、demo account 隔离。公开用户模型不能泄漏密码 hash、salt 或 session 值。

角色限定为 `reader|author|admin`，旧角色按只读 reader 降权。业务所有关系不能只凭前端 hidden button，服务端使用 owner/admin 相关校验；详情见[安全权限](security-and-permissions.md)。

## 7. SSE 与通知

- 通知不是每次整页轮询；有独立 notification routes 和 `lib/sse.ts` 连接管理。
- SSE 使用增量 event 和客户端 resume 逻辑，但断开后再连接不能保证零查询；read query cursor 等以服务端返回值为准。
- 通知偏好支持即时、摘要或关闭部分类别时，写入、投递和邮件不同通道必须一致处理。
- 部署代理要关闭 SSE buffering，设置合理 idle 读超时，并按有效用户而非无限匿名连接授权。
- 降低查询频率不能靠复用旧完整快照；通知“已读/未读”以实际游标和 server 状态验证。

### 通知内检索与批量处理

收件箱只查询登录账号，响应使用 `private, no-store`。无搜索词仍用 `GET /api/v1/notifications/inbox`。搜索改用 `POST /api/v1/notifications/inbox/search`，在 JSON 正文传入字符串 `q`。关键词去除首尾空白后最多 100 个 UTF-16 码元，按标题或正文字面匹配，英文字母不分大小写。空白查询返回未检索的列表。分页、分类、只看未读及范围上限继续用 `page`、`pageSize`、`type`、`unread=1`、`through`。返回的 `total` 是匹配条数，`counts` 保留账号全量未读数。

`POST /api/v1/notifications/batch` 的 `action` 仍取 `read`、`unread` 或 `delete`。普通批次继续传顶层 `ids` 或 `selection`。搜索批次只在 `search` 对象内同时传非空 `q` 和 `ids` 或 `selection`，不能与顶层选择混用。旧 API 不识别这种批次，会拒绝执行。检索词不放入 URL、日志或跨标签消息。

跨页选择使用列表返回的 `through` 作为通知序号上限，携带当前 `type`、`unread` 和排除的 `except` 列表。搜索批次的仅未读模式必须带回 `unreadVersion`，缺失时拒绝请求。版本变化返回 `409 NOTICE_SELECTION_CHANGED`，用户须重新选择。选择后收到的新通知不纳入该批次。同一范围内的总数变化时，界面撤销原有选择并提醒用户重新核对。

## 8. 存储、上传与私有材料

私有插画经 `/api/v1/art/:hash` 读取，需本人、符合条件的审稿人员或已发布章节公开引用。图文导入先预览，管理员确认作品和作者后只写存稿箱。支持 TXT、MD、DOC、DOCX、EPUB、ZIP（文本合集或本站备份）；单文件 6 MiB、最多 500 章。压缩包在独立 worker 中解析，解压总量 24 MiB、单项 8 MiB、最多 120 张图；不加载远程插图。

只有作品本人可导出。TXT、JSON、图文 EPUB 仅取已发布章节，ZIP 包含非公开稿件和插画文件。导出前校验至多 5000 章与 32 MiB 正文和插图描述，最多打包 1500 张图、96 MiB 图片。ZIP 不等于整站备份；较大的导出包不能直接整体回导。已导出文件需单独保密。

公开上传在 `/uploads/` 下由静态处理提供，`private` 路径明确拒绝直接 serve。私有审核图片需要专门流式访问、鉴权、size/range 等验证。

`lib/storage.ts`、`private-media.ts` 和 `stream-tickets.ts` 分工存储、下发与短时授权；上传和评论媒体在对应 service 验证类型、解码、大小、归属和清理。不要通过把私有文件名放进前端不可见字段达到“隐藏”目的。

## 9. 后台任务、日志和指标

- `jobs.ts` 启动和维护，测试可 `DISABLE_JOBS=true` 隔离外部副作用。
- `logger.ts` 输出结构化信息；记录 requestId、status、latency 和必要时 IP，不记 body、Authorization、Cookie、邮件敏感字段。
- 慢查询脱敏 SQL 并记 `db.slow-query`，不应据此还原用户正文和密码。
- `metrics.ts` 和 `operational-metrics.ts` 分别承担 measurable 请求、DB、缓存与运营信息；metrics 路径生产加 token。
- Chapter views flush 可能在退出时失败；排错要把它与主业务数据区分。

## 10. 修改后端的最短验证路径

1. 相关 service/route 的测试 + `pnpm server:typecheck`。
2. 有公共契约时跑 `pnpm typecheck`，含 SSR 影响时构建和 SSR smoke。
3. 权限变化覆盖匿名、reader、author、admin、非拥有者；数据变化覆盖老库/空库与外键。
4. 缓存变化覆盖写后读、TTL 前即时一致性和多用户隔离。
5. 上传、邮件或 SSE 变化验证失败、超时、关闭与重连，不能只测 happy path。

完整清单见[测试](testing.md)。
