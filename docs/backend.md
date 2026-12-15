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

## 8. 存储、上传与私有材料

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
