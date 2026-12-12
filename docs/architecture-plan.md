# 架构诊断与升级方案：前端稳定美观 × 后端可靠高性能

本文档基于对当前代码库（React Router 7 SSR + Tailwind CSS v4 + COSS/shadcn + Node 24 原生 TS + `node:sqlite`）的全面审视，提供一套**可直接落地、分阶段推进、可量化验收**的全栈升级方案。

## 一、现状总览与核心痛点诊断

项目已具备扎实的底子：前后端分离且同仓协作、SSR 完整输出、零第三方运行时依赖的 Node 24 后端、WAL 模式 SQLite、完整的账号/邮箱/书库/阅读/段评/审核链路，以及 `oxlint` + SSR 冒烟 + 浏览器冒烟测试。

但在**生产高稳定性、视觉一致性与高并发性能**上，存在以下可明确观测到的结构性瓶颈：

### 前端核心痛点
1. **SSR 数据过度拉取与错误态穿透**
   - `app/lib/data.server.ts` 中 `loadHome` / `loadBrowse` / `loadRanking` / `loadProfile` 使用 `allBooks()` 循环全量拉取书库并同时拉取 `allUsers()`；`loadBook` 甚至循环最多 30 页拉取全量章节目录。随着作品与章节增长，SSR 首字节时间（TTFB）与内存开销会线性恶化。
   - `app/lib/api.server.ts` 在后端超时或 5xx 时静默返回 `null`，路由无法区分「资源不存在（404）」与「后端故障（503）」，导致空白页或错误页被 `publicHeaders()` 的 `s-maxage=300` 缓存。
2. **双组件库并行与静态资源膨胀**
   - `src/components/coss/` 与 `src/components/ui/` 同时维护 Base UI（COSS）与 Radix（shadcn）两套底层原语（共 31 + 45 个文件），且同时打包了 `@base-ui/react`、`radix-ui`、`vaul`、`motion` 等多个重型 UI/动效库，维护心智与交互细节漂移风险高。
   - `src/index.css` 在入口一次性 `@import` 7 套中文字体样式表，虽然有 `unicode-range` 分片，但全局 CSS 规则体量较大，影响首屏样式解析。
3. **实时能力断档与客户端状态收敛**
   - 后端已提供 SSE `/api/v1/notifications/stream`，但前端 `NotificationBell` 与 `AppShell` 尚未接入实时推送，仅依赖打开弹窗时手动 `refresh()`。
   - 多 Store（`user` / `book` / `reader` / `social` / `notification` / `ui`）在账号切换、离线恢复、乐观更新回滚方面缺少统一的请求/重试与边界兜底机制。

### 后端核心痛点
1. **SQLite 生产级配置缺失与语句重复编译**
   - `server/src/db/schema.ts` 仅开启了 `WAL` 与 `foreign_keys`，未设置 `busy_timeout`、`synchronous = NORMAL`、`cache_size`、`mmap_size` 与 `temp_store`，高并发写入时极易触发 `SQLITE_BUSY` 锁冲突。
   - `server/src/db/client.ts` 每次查询都重新 `db.prepare(sql)`，未复用预编译语句。
2. **显著的 N+1 查询与写锁放大**
   - `server/src/services/catalog.service.ts` 的 `bookDto()` 对列表中的**每本书**单独查询作者、标签、点赞与书架状态；一页 24 本书产生 70~100 次同步 SQLite 查询。
   - `server/src/routes/notifications.routes.ts` 的 `/notifications/counts` 循环执行 8 次 `COUNT(*)`，本可单条 `GROUP BY` 完成。
   - `trackChapterView()` 每次读章直接同步 `UPDATE chapters` 和 `UPDATE books`，高峰阅读期会把读流量放大为全局写锁争用。
   - 书库与搜索使用 `%keyword%` 的 `LIKE` 全表扫描，数据规模扩大后延迟会陡增。
3. **安全与高并发稳定性隐患**
   - `server/src/routes/misc.routes.ts` 的 `/api/v1/uploads` 允许 `image/svg+xml` 原样落盘并同源直出（存在存储型 XSS 风险），且仅信任客户端声明的 `mimeType`，未校验文件头魔数；同时 base64 JSON 上传会带来 33% 体积膨胀与内存峰值。
   - SSE 接口通过 URL Query `?token=` 传递长期会话令牌，容易泄露到反向代理日志与浏览器历史；`server/src/lib/sse.ts` 硬编码了 `access-control-allow-origin: *` 且未限制单用户最大连接数。
   - `server/src/lib/http.ts` 的内存限流表 `rateBuckets` 无上限保护，极端攻击下存在内存增长风险；优雅停机未显式关闭 SSE 连接与 SQLite 连接。

## 二、前端升级方案：真正稳定 × 真正美观

### 2.1 数据流与 SSR 稳定性重构

| 优化项 | 涉及文件 | 具体做法 | 预期收益 |
| --- | --- | --- | --- |
| **按需查询替代全量拉取** | `app/lib/data.server.ts`, `app/routes/browse.tsx`, `app/routes/ranking.tsx` | 书库筛选/排序/分页直接透传 URL query 到 `/api/v1/books`；排行榜直接请求 `/api/v1/rankings`；首页仅依赖 `/api/v1/home` 单次聚合，移除 `allBooks()` / `allUsers()` 全量循环。 | SSR TTFB 降低 60%+，内存占用恒定 |
| **目录首屏分片** | `app/lib/data.server.ts`, `src/pages/BookDetailPage.tsx`, `src/components/reader/TocSheet.tsx` | 书籍页 SSR 仅拉取前 100 章 + 最新 6 章；完整目录按需分页加载或采用虚拟滚动。 | 千章大书首屏渲染无卡顿 |
| **错误分层与禁止缓存故障页** | `app/lib/api.server.ts`, `app/lib/cache.ts`, `app/root.tsx` | 区分 `404`（抛 `Response(404)`）与 `5xx/Timeout`（抛 `503` 且强制 `Cache-Control: no-store`）；增加区块级 ErrorBoundary，局部模块失败不拖垮整页。 | 杜绝「白屏/假 404 被 CDN 缓存」 |
| **SSR 请求透传链路 ID** | `app/lib/api.server.ts` | 每次 SSR 请求生成或透传 `x-request-id` 到后端，故障可跨前端 SSR 与后端 API 端到端追踪。 | 排障效率大幅提升 |

### 2.2 设计系统统一与视觉打磨（美观）

1. **组件库单轨收敛（COSS 优先，单一实现原则）**
   - 严格执行「业务层只引入 `@/components/ui/*`」的 `oxlint` 规则。
   - 制定渐进替换清单：优先统一高频基础控件（`Input`、`Textarea`、`Card`、`Avatar`、`Tooltip`、`Dialog`、`Sheet`），每替换一类即删除对应冗余实现，逐步减少多套底层原语并存。
   - 清理未使用的重型依赖（检查 `motion`、`react-day-picker`、`canvas-confetti` 是否仅局部使用，改为按需动态导入或纯 CSS 实现）。
2. **精细化 Design Tokens 与排版体系**
   - 在 `src/index.css` 明确四层视觉变量：**表面层级**（页面底色 / 卡片 / 浮层 / 嵌入式区块）、**文字层级**（主文 / 次文 / 弱提示 / 禁用）、**语义状态色**（primary / success / warning / info / destructive）与**统一圆角/边框节奏**。
   - 对 8 套主题色（默认 / 樱粉 / 天青 / 堇紫 / 薄荷 / 琥珀 / 靛蓝 / 绯红）在浅色与深色模式下逐一校验 WCAG AA 对比度（正文 >= 4.5:1，大字与控件边框 >= 3:1）。
   - 统一封面体系：所有封面容器固定 `aspect-[2/3]` + 统一圆角 + 细微内描边（`ring-1 ring-inset ring-black/5 dark:ring-white/10`），避免白底封面融入背景；首屏轮播图与首排封面启用 `fetchPriority="high"`，其余图片统一 `loading="lazy" decoding="async"`。
3. **阅读器极致体验**
   - **字体按需加载**：首屏仅加载 UI 字体（Geist + 思源黑体）与默认阅读字体（霞鹜文楷）；其余 5 套阅读字体改为在阅读页选中时动态注入样式表，减少全局 CSS 体积。
   - **长章渲染性能**：段落节点启用 `content-visibility: auto; contain-intrinsic-size: auto 3em;`；段评虚线与高亮渲染做 memo 化，避免打开段评面板时触发整章重绘。
   - **动效克制且丝滑**：维持现有三档动效（`full` / `light` / `off`）与 `motion.css` 统一管理；所有页面切换、抽屉、弹窗严控 120ms~240ms，杜绝布局抖动（CLS < 0.05）。
   - **移动端精致适配**：统一底部安全区 `env(safe-area-inset-bottom)`、触控热区 >= 44x44px、横向滚动条隐藏与渐隐边缘提示。

### 2.3 客户端状态与交互健壮性

- **接入实时通知 SSE**：在 `AppShell`（仅登录态）建立 SSE 连接，采用短效 ticket 鉴权、指数退避重连（1s -> 2s -> 4s -> 最大 30s）、页面切后台自动降频/切回重连；彻底替代生产无用的演示模拟逻辑。
- **乐观更新 + 失败回滚**：点赞、收藏、书签等高频交互统一抽象 `optimisticMutate`，立即反馈 UI，失败时精准回滚并给出可重试 toast。
- **表单与校验同源**：登录、注册、资料修改、创作发布、贴吧/作者认证统一复用 `src/lib/account-rules.ts` 等共享规则，后端错误码与表单字段错误一一映射。

## 三、后端升级方案：真正可靠 × 具备高性能

### 3.1 SQLite 生产级调优与数据层加速

在 `server/src/db/client.ts` 初始化连接后立即应用生产级 PRAGMA：

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;          -- 并发写等待 5s，避免瞬时 SQLITE_BUSY
PRAGMA synchronous = NORMAL;         -- WAL 下兼顾崩溃安全与高写吞吐
PRAGMA cache_size = -64000;          -- 64MB 页缓存
PRAGMA temp_store = MEMORY;          -- 临时表与排序走内存
PRAGMA mmap_size = 268435456;        -- 256MB 内存映射加速读
```

配套数据层优化：
1. **Prepared Statement 缓存**：在 `db/client.ts` 中对 `db.prepare(sql)` 做有界缓存（如上限 500 条），消除热路径 SQL 重复解析开销。
2. **WAL 自动维护任务**：在 `server/src/lib/jobs.ts` 中增加每小时 `PRAGMA wal_checkpoint(PASSIVE)` 与每日低峰 `PRAGMA optimize`，防止 WAL 文件无限增长导致读性能退化。
3. **复合索引补齐**：
   - `books(visibility, category, hot DESC)`
   - `books(visibility, status, rating DESC, rating_count DESC)`
   - `books(visibility, updated_at DESC)`
   - `comments(chapter_id, target_type, status, para_index)`
   - `notifications(user_id, is_read, type)`
   - `search_logs(created_at DESC, query)`

### 3.2 消除 N+1、全文检索与写放大治理

| 瓶颈点 | 当前实现 | 改造方案 | 预期提升 |
| --- | --- | --- | --- |
| **书籍列表 N+1** | `catalog.service.ts` 逐本调用 `bookDto()` | 新增 `bookDtos(rows, viewer)`，一次性 `IN (...)` 批量查出 `users`、`book_tags`、`book_likes`、`shelf_items` 并内存组装。 | 列表接口查询数从 ~90 次降至 4 次，P99 降 70%+ |
| **未读通知计数** | `notifications.routes.ts` 循环 8 次 `COUNT(*)` | 改为单条 `SELECT type, COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0 GROUP BY type`。 | 8 次查询降为 1 次 |
| **阅读量写锁争用** | `trackChapterView()` 每次读章同步 `UPDATE` 两张表 | 引入内存累加器 `Map<id, count>`，每 15 秒在单个事务内批量刷盘，停机前强制 flush。 | 章节阅读高峰无写锁阻塞 |
| **站内搜索全表扫描** | `%q%` 模糊 `LIKE` | 建立 SQLite `FTS5` 虚拟表（`books_fts`，使用 `trigram` 分词器支持中文子串检索），通过触发器或写路径同步维护。 | 搜索延迟稳定在 < 10ms |
| **热门聚合缓存** | 仅 `/api/v1/home` 缓存 10s | 扩展缓存至 `/rankings`、`/categories`、`/site`、`/books/:id`（不含个人态部分），并在写操作时精准 `cache.invalidate(prefix)`；支持 `ETag` / `304 Not Modified`。 | 读接口吞吐提升 5~10 倍 |

### 3.3 安全加固与高可用工程实践

1. **上传安全与流式化**
   - **禁用 `image/svg+xml` 上传**（彻底消除同源 SVG XSS 风险）；仅允许 PNG / JPEG / WebP / GIF。
   - 落盘前校验二进制文件头魔数（Magic Bytes），拒绝伪造后缀/MIME 的文件。
   - 支持 `multipart/form-data`（平滑兼容旧 base64 JSON），并由 Nginx 直接托管 `/uploads/` 静态文件（开启 `sendfile` + `Cache-Control: public, max-age=31536000, immutable`），不再经 Node 流式搬运。
2. **SSE 鉴权与连接治理**
   - 新增 `POST /api/v1/notifications/stream-ticket`（需 Bearer 鉴权），签发 30 秒有效、一次性消费的随机 ticket，SSE 使用 `?ticket=` 建连，防止长期会话令牌泄露到日志。
   - 统一 `sse.ts` 的 CORS 头逻辑，限制单用户最多 5 条并发 SSE 连接、全局连接上限可配置。
3. **限流与防 OOM**
   - `http.ts` 中 `rateBuckets` 增加最大条目上限（如 50,000）与超限清理策略；对认证、发帖、评论、上传等敏感写接口实行独立分层限流。
   - 生产部署在 Nginx 层叠加 `limit_req_zone` 与 `limit_conn_zone`，在网关层拦截恶意洪泛。
4. **优雅停机与可观测性**
   - 收到 `SIGTERM/SIGINT` 时按顺序执行：停止接收新连接 -> 关闭所有活跃 SSE 流 -> Flush 浏览量缓冲 -> 停止定时任务 -> `db.close()` -> 退出进程。
   - 慢 SQL 监控（执行耗时 > 20ms 输出结构化 `warn` 日志含脱敏 SQL 与耗时）。
   - 备份闭环：通过 cron/systemd timer 每日自动执行 `pnpm server:backup` + `--prune 14`，并同步到异地对象存储，每月自动校验备份文件 `PRAGMA integrity_check`。

### 3.4 规模化演进路线（何时升级基础设施）

| 阶段 | 业务规模参考 | 架构形态 | 关键动作 |
| --- | --- | --- | --- |
| **当前 ~ 中期** | 日活 <= 2 万，单机稳定运行 | 单机 Nginx + SSR Web + Node API + SQLite WAL | 完成上述 PRAGMA、索引、批查、FTS5、缓存与 Nginx 静态托管，性价比最高、运维最简。 |
| **成长期** | 日活 2 万 ~ 10 万，读写峰值明显 | 独立静态/图片 CDN（R2/OSS）+ Redis 缓存/限流/SSE PubSub + SSR 多实例 | 将上传与封面迁至对象存储 + CDN，Web 节点无状态横向扩展。 |
| **规模化** | 多写节点 / 复杂检索需求 | PostgreSQL（替换 `db/client.ts` 适配层）+ Redis + Meilisearch | 得益于当前清晰的分层（`routes -> services -> db`），无需重写业务路由即可完成存储切换。 |

## 四、分阶段实施路线图与验收标准

### Phase 1：止血与安全可靠性加固（1 周）
- [x] SQLite 启用生产级 PRAGMA（`busy_timeout` / `synchronous` / `cache_size` / `mmap_size` / `temp_store`）+ Prepared Statement 缓存。
- [x] 修复上传安全：禁用 SVG、校验文件魔数；修复 SSE CORS 与单用户连接上限；为 `rateBuckets` 增加容量保护。
- [x] 前端 `api.server.ts` 区分 404 与 503，故障页强制 `no-store`，补充路由与区块级 `ErrorBoundary`。
- [x] 完善优雅停机流程（SSE 关闭 + DB 安全关闭）。
- [x] 将 `pnpm lint`（Oxlint）纳入 `.github/workflows/ci.yml` 强制门禁。

Phase 1 验证记录（2026-12-12）：
- `pnpm typecheck`、`pnpm server:typecheck`、`pnpm lint`、`pnpm build` 均通过；Oxlint 当前有 58 条 warning、0 条 error。
- `pnpm server:test`：29 项通过，新增数据库配置与事务回滚、限流容量、上传类型/魔数、SSE CORS/连接上限/断开回收/关闭测试。
- `pnpm test:ssr`：使用独立临时数据库与 API，覆盖正常页面、真实 404、上游 5xx/超时/无效 JSON 转 503、数据请求 `no-store`、跨 SSR/API 请求 ID 与书评区块失败降级。
- `pnpm test:browser`：通过 ego-browser 在隔离预览运行，覆盖三档动效与回退、移动端无横向溢出、注册/认证/通知/投稿/收藏/退出隔离。
- SSE 短效 ticket 与前端实时接入、浏览量批量 flush、FTS5、分页和视觉优化继续按 Phase 2 / Phase 3 推进；本阶段未宣称达到性能 SLO。

### Phase 2：核心性能攻坚（1~2 周）
- [x] 后端重构 `bookDto` 为批量组装 `bookDtos`，合并 `/notifications/counts` 为单条 `GROUP BY`，补齐复合索引。
- [x] 章节浏览量改为内存聚合批量刷盘；引入 FTS5 优化站内搜索；扩展只读聚合缓存与 ETag。
- [x] 前端重构 `app/lib/data.server.ts`，移除 `allBooks()` / `allUsers()` / 全量 `allChapters()`，改为服务端分页筛选与按需拉取。
- [x] Nginx 开启 Gzip/Brotli、直出 `/uploads/` 静态资源并配置长效 `immutable` 缓存。（已交付 gzip / sendfile / 只读数据卷 / 静态 alias 配置；当前镜像未带 Brotli，使用 gzip。运行环境没有 Docker/Nginx，待部署主机执行配置验收。）

### Phase 3：视觉打磨、实时交互与质量体系（1~2 周）
- [x] 前端接入 SSE 实时通知（短效 ticket 鉴权 + 自动重连），替换本地轮询/模拟。
- [x] 推进 `src/components/ui/` 向 COSS 单轨收敛，梳理并精简重复依赖；阅读字体改为按需加载。
- [x] 统一 Design Tokens 对比度审计、封面规范与阅读器长章 `content-visibility` 优化。
- [ ] 建立自动化备份脚本定时任务 + 定期恢复演练；扩充 `server/test` 与 `browser-smoke` 覆盖核心边界。

Phase 2 / Phase 3 实施记录（2026-12-12）：
- 已交付每日备份、每周完整性校验/恢复演练的 systemd 单元和可选 rclone 异地同步脚本；临时库中的备份/校验/离线恢复测试通过。此项保留未勾选：实际生产定时任务、异地目标和 RPO 尚未部署验证。
- `bookDtos` 每批统一查询作者、标签、点赞与书架；匿名聚合缓存最多 500 条，个人态不进入共享缓存。FTS5 trigram 由作品/标签触发器维护并首次回填，少于三个字符的查询保留转义 LIKE。
- 浏览计数每 15 秒事务刷盘，停机前和在途请求结束后再次 flush；阅读进度/历史仍即时存储。小时 checkpoint、每日低峰 optimize、20ms 脱敏慢 SQL 日志已接入。
- 首页 SSR 单次 `/home`，书库 24 本 URL 分页，排行直接请求榜单，书籍页仅前 100 章和最新 6 章。阅读目录支持按页搜索/倒序与当前章节定位。SSR 测试断言无全库、全用户和全目录请求循环。
- Input/Textarea/Card/Avatar/Tooltip/Dialog/Sheet 已经 `ui/` 门面统一到 COSS；移除未使用的 motion/canvas-confetti，其他组件继续按渐进清单收敛。五套非默认字体动态导入后，构建共享 CSS 从约 1330KB（gzip 518KB）降至约 683KB（gzip 223KB）；字体文件仍随构建产出并按选择下载。
- `pnpm test:contrast` 覆盖 8 套主题 × 浅深模式与 6 套阅读主题；正文/次文/语义色 4.5:1，输入边框与焦点环 3:1。该检查覆盖 token，不替代实际页面中透明色、图片背景和全部组合的视觉审计。
- 浏览器回归已覆盖三档动效与原生接口回退、书库翻页、百章目录、阅读目录定位、注册/认证/投稿、收藏乐观更新与失败回滚/重试、SSE 自动更新未读角标、退出隔离。
- 本机隔离 API，演示数据、8 并发、每接口 200 次 HTTP 请求：P95/P99 首页 21.30/25.19ms，书库 28.65/32.20ms，章节 13.54/20.65ms；600 次请求零失败。命令为 `BENCHMARK_URL=<隔离API> node scripts/api-benchmark.mjs`。结果不代表生产或并发写压力验收。
- 尚待部署环境验收：Nginx 配置实际启动、生产备份调度与异地同步、移动 4G LCP/CLS、持续混合读写下 5xx/SQLITE_BUSY 指标。不得据本机冒烟测试宣称全部 SLO 达标。
- 最终代码验证：前后端 Typecheck、Oxlint（58 warnings / 0 errors）、生产 SSR Build、SSR Smoke、32 项后端测试、22 组主题对比度检查全部通过。最终构建上的浏览器回归通过，包含分页目录、收藏失败回滚/重试与 SSE 实时未读角标验证。生产 CI 尚需提交后运行。

### 量化验收指标（SLO）

| 维度 | 指标 | 目标值 |
| --- | --- | --- |
| **前端性能** | 首页 / 书库 / 书籍页 / 阅读页 LCP | <= 1.8s（桌面）/ <= 2.5s（移动 4G） |
| **前端视觉稳定** | 全站页面 CLS（累积布局偏移） | < 0.05 |
| **前端质量** | Typecheck + Oxlint + SSR Smoke + Browser Smoke | CI 100% 通过，零横向溢出、零控制台报错 |
| **后端性能** | 核心读接口（首页/书库/章节）P95 / P99 | P95 < 30ms，P99 < 80ms |
| **后端可靠性** | 5xx 错误率 / 并发写 `SQLITE_BUSY` | 5xx < 0.1%，`SQLITE_BUSY` = 0 |
| **数据安全** | RPO（恢复点目标）/ 备份完整性 | RPO <= 24h，备份每周自动校验通过 |

## 五、v2 进阶升级方案（Phase 4 ~ Phase 6）

在 Phase 1~3 完成基础可靠性、SQLite 调优、SSR 按需拉取与实时 SSE 落地后，基于对最新代码库的二次审计，v2 阶段聚焦**清除残留 N+1 与包体冗余、建立阅读器极致体验与安全纵深、补齐运营与 CI 门禁闭环**。

### 5.1 后端进阶：残留瓶颈清零与安全纵深

1. **清除 `social.service.ts` 残留 N+1 查询**
   - 当前 `listComments`、`listChapterComments`、`listReviews`、`listBooklists` 仍在循环中逐条调用 `commentDto()` -> `authorBrief()` / `bookBrief()` 与单条点赞查询；单章 200 条段评时一次接口仍产生 200~400 次同步 SQLite 查询。
   - 方案：抽离 `authorBriefMap(ids)`、`bookBriefMap(ids)`、`likedIdSet(table, col, ids, viewerId)`，与 `bookDtos` 保持同一套批量组装模式，将评论树、书评与书单列表的 SQL 次数压至常量级（<= 4 次）。
2. **补齐 SEO 大体积输出缓存、分片与 OG 栅格化**
   - `db/client.ts` 已在写路径触发 `cache.invalidate('seo:')`，但 `seo.routes.ts` 的 `buildSitemap()`、`buildRss()`、`buildJsonFeed()` 尚未接入 `TtlCache` 与 `ETag`。
   - 方案：将 `/sitemap.xml`、`/rss.xml`、`/feed.json`、`/og/*.svg` 全部接入 `seo:` 缓存前缀与 `ETag / 304`；预留按每片 10,000 URL 切分 `sitemap-index.xml`；将 `og:image` 升级为缓存的 PNG/WebP，解决微信、QQ、X 等平台不渲染 SVG 分享图的问题。
3. **图片处理管线与存储生命周期治理**
   - 当前 `/api/v1/uploads` 为原图直存，存在体积浪费、EXIF 隐私残留与更换封面/头像后孤儿文件滞留磁盘问题。
   - 方案：上传链路统一转 WebP 并剥离 EXIF（封面规范 `480x720` / `960x1440`，头像 `256x256`）；新增 `upload_assets` 表记录哈希与引用状态，在 `jobs.ts` 中定期清理超过 7 天未被引用的孤儿文件；抽象 `StorageAdapter`（本地磁盘 / S3 兼容存储）便于后续平滑迁移至 R2/OSS。
4. **鉴权安全纵深与可观测性标准化**
   - 在 Nginx 与 `app/entry.server.tsx` 下发严格 CSP（对 `THEME_SCRIPT` 使用 SHA-256 hash 白名单）、`X-Frame-Options: DENY`、`Permissions-Policy` 与 HTTPS 下的 `HSTS`；中期将浏览器会话凭证由 `localStorage` 升级为 `HttpOnly; Secure; SameSite=Lax` Cookie + `Origin` 校验。
   - `/api/metrics` 支持 Prometheus 文本导出（`?format=prom`），补充暴露 SQLite WAL 体积、慢 SQL 计数、`chapter-views` 待刷盘数、缓存命中率与活跃 SSE 连接数。

### 5.2 前端进阶：零等待阅读 × 包体瘦身 × 运营闭环

1. **清理零引用 UI 组件与冗余依赖**
   - 移除零引用的 `src/components/ui/calendar.tsx` 及 `react-day-picker`；移除 `sonner.tsx` 对 `next-themes` 的多余依赖（`app/root.tsx` 已通过 `useUIStore` 显式传入 `theme`）；清理当前无业务引用的 `alert-dialog.tsx`、`breadcrumb.tsx`、`hover-card.tsx`、`toggle-group.tsx`。
   - 按批次继续将高频 Radix 组件（`popover`、`dropdown-menu`、`select`、`slider`、`scroll-area`）收敛至 COSS。
2. **阅读器零等待、离线兜底与跨标签同步**
   - **下一章静默预取**：阅读进度超过 70%（或停留超过 15 秒）时低优先级预取 `/api/v1/chapters/:nextId?track=false` 存入前端轻量 LRU 缓存，切章瞬时渲染，进入后再补报阅读记录。
   - **弱网离线兜底**：通过受控 Service Worker 或 IndexedDB 缓存书架作品最近 3~5 章正文与已选字体分片。
   - **跨标签即时同步**：在 `app/root.tsx` 引入 `BroadcastChannel`，实现多标签页间主题、书架、通知已读与阅读进度即时同步。
3. **视觉交互细节与独立运营工作台**
   - 在 `AppShell` 结合 `useNavigation().state === 'loading'` 挂载 `motion.css` 已预置的 `.route-pending` 顶部加载条；为 `BookDetailPage`、`BrowsePage`、`ReaderPage` 补齐 1:1 结构化骨架屏。
   - 新增**独立懒加载路由 `/admin`**，对接后端已有 `/api/v1/admin/*` 接口，完成内容审核、举报处理、推广位审批、公告与审计日志的界面闭环，且不增加普通读者首屏包体。

### 5.3 工程化与 CI 门禁升级

- **API 契约单源**：基于 `/api/openapi.json` 生成前端类型或在 `shared/contracts/` 维护共享 DTO，编译期拦截前后端字段漂移。
- **包体与性能基线门禁**：在 `.github/workflows/ci.yml` 新增客户端 JS/CSS 产物大小预算检查，以及基于隔离 API 的 `scripts/api-benchmark.mjs` 基线校验（验证 P95/P99 与 `sqliteBusy === 0`）。

### 5.4 v2 分阶段实施清单

#### Phase 4：性能扫尾与减包（3~5 天）
- [x] 重构 `server/src/services/social.service.ts` 批量组装评论/书评/书单（消除 `authorBrief` / `bookBrief` / 点赞 N+1）。
- [x] 为 `seo.routes.ts` 的 `/sitemap.xml`、`/rss.xml`、`/feed.json`、`/og/*.svg` 接入 `seo:` 缓存与 `ETag / 304`。
- [x] 清理零引用 UI 组件与 `react-day-picker`、`next-themes` 依赖；在 `AppShell` 挂载 `.route-pending` 导航进度条。

#### Phase 5：体验护城河与安全纵深（1 周）
- [x] 阅读器实现下一章 70% 静默预取与阅读补报；`app/root.tsx` 接入 `BroadcastChannel` 跨标签同步。
- [x] 上传链路接入 WebP 转码与 EXIF 剥离、新增 `upload_assets` 引用追踪与孤儿文件定期清理；抽离 `StorageAdapter`。
- [x] Nginx 与 `app/entry.server.tsx` 补齐 CSP（含 `THEME_SCRIPT` hash）/ `X-Frame-Options` / `HSTS`；OG 分享图升级为缓存 PNG/WebP。

#### Phase 6：运营闭环与工程防线（1~2 周）
- [x] 新增懒加载 `/admin` 管理工作台（概览、用户、内容审核、举报、推广位、公告、审计日志）。
- [x] `/api/metrics` 支持 Prometheus 格式导出并补齐 WAL / 慢 SQL / 缓存命中率 / SSE 指标。
- [x] 建立前后端共享契约类型，并在 CI 接入产物大小预算检查与 `api-benchmark` 性能基线门禁。

Phase 4 ~ Phase 6 实施记录（2026-12-12）：
- 评论作者与点赞批查、评论树同批组装；书评作者/作品与列表 JOIN，回复计数按组批查；书单作者与个人态 JOIN，条目批查。隔离库验证：200 条评论树最多 4 次 SQL、章节评论 2 次、30 条书评最多 4 次、30 份书单 3 次，且点赞/收藏与作者/作品字段正确。
- SEO 文本、SVG、PNG 均使用 `seo:` 缓存与 SHA-256 ETag，支持弱 ETag 和 304；写入后失效测试通过。提供 `/sitemap-index.xml` 与每片 10,000 URL 的 `/sitemap-N.xml`，根 sitemap 超阈值自动返回索引。分享元数据改用 1200×630 PNG；容器增加 sharp 依赖与中文字体安装。
- 删除 5 个零引用 UI 门面与 2 个依赖；Slider/ScrollArea 继续统一到 COSS。Popover/DropdownMenu/Select 维持渐进迁移，未宣称全部 Radix 组件已替换。导航进度条统一由 AppShell 提供，并增加作品/书库/阅读结构骨架。
- 下一章在进度达到 70% 或前台停留 15 秒后预取，遵循省流量偏好；内存 LRU 最多 12 章、2 分钟 TTL，clientLoader 命中后直接切章，进入时再补报阅读。BroadcastChannel 按当前账号同步书架、通知和阅读位置，同时同步站点主题；阅读位置以时间戳合并。
- 生产构建增加受控 Service Worker：仅缓存已用的构建资源/字体与书架作品最近访问的公开章节，HTML/数据各最多 5 项、24 小时；不缓存登录凭证或个人 API。该功能是已访问内容的离线兜底，不提供全书离线下载。
- sharp 校验实际解码、剥离 EXIF 并转 WebP，封面输出 960×1440 / 480×720、头像 256×256。`upload_assets` 哈希去重，每小时核对头像/封面/推广图引用，未引用满 7 天清理；测试覆盖尺寸、EXIF、重复上传、解码失败、取消引用后的回收和路径越界。StorageAdapter 已抽离，当前实际使用本地目录，S3 兼容实现与远端凭证尚未配置。
- SSR CSP 为 THEME_SCRIPT 提供 SHA-256 白名单，为 React Router 与 React 流脚本传入每请求 nonce；同时设置 DENY、nosniff、Permissions-Policy，HTTPS 时设置 HSTS。Nginx 模板补充互补策略；当前环境无 Docker/Nginx，不能替代部署后的配置与 TLS 验收。HttpOnly Cookie 迁移仍属 5.1 所述中期演进，本次保持现有 Bearer 鉴权。
- `/admin` 作为独立路由 chunk 加载，包含概览、用户、内容审核、举报、推广申请/推广位、公告、审计日志，后台 API 继续强制管理员权限，页面 no-store。普通读者公共组件不导入后台实现。
- 共享契约从阅读主链路落地：`shared/contracts/reader.ts` 同时约束后端返回、SSR 读取和客户端预取；其他 DTO 继续按模块迁移。CI 新增全客户端 JS/CSS 原始及 gzip 预算、隔离 API 的 P95 < 30ms / P99 < 80ms / SQLite 争用为 0 检查。
- 本机构建全客户端 JS 约 1.13MB / gzip 403KB，CSS（含五套按需字体样式）约 1.31MB / gzip 501KB；预算分别 1.25MB / 440KB 与 1.40MB / 530KB。共享首屏 CSS 约 670KB / gzip 220KB。预算基于本次实际产物设置，并未将未下载的字体文件算入首屏传输量。
- 隔离演示库、4 并发、每接口 200 请求：P95/P99 首页 11.56/14.62ms、书库 11.56/12.44ms、章节 8.83/11.21ms，600 请求零失败、SQLITE_BUSY 为 0。该结果只作为本地回归基线，生产与混合写入 SLO 仍需部署验收。
- 验证通过：前后端 Typecheck、35 项后端测试、SSR 故障与 CSP/流脚本 nonce 检查、22 组主题对比度、生产构建、JS/CSS 预算与性能基线；Oxlint 为 63 warnings / 0 errors。新增 `pnpm test:browser:v2` 验证后台 8 个模块、公告发布与审计、跨标签主题/书架同步、70% 预取命中后无章节 data 请求、独立阅读补报，以及书架章节断网刷新仍可水合并显示正文。
