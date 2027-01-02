# 数据与契约

这篇说明 SQLite 里有哪些核心模型、审核发布数据怎么流转、源站内容如何同步到业务库，以及 `shared/contracts/` 的使用规则。表结构的事实来源始终是 `server/src/db/schema.ts` 和 `server/src/db/client.ts`。

## 1. 四类数据边界

| 类型 | 位置 | 能否修改/删除 | 更新方式 |
|---|---|---|---|
| 业务数据库 | 环境变量 `DB_FILE` 指定的 SQLite | 持久化业务数据，不随手删；变更前备份 | API 业务写入、增量内容同步、迁移补列 |
| 业务媒体目录 | `UPLOAD_DIR`（含私有媒体） | 与数据库成对备份，不单独清空 | 上传服务与媒体引用清理 |
| 预览公开快照 | HF `snapshots/<id>/`（`library.db`、`uploads`、manifest） | 不可原地改；按保留策略清理旧版本 | 仅通过 `hf refresh` 联网生成 |
| 预览运行副本 | HF `runs/<runId>/` 下临时 DB 与媒体 | 停服清理 | 从快照复制，互动只写这里 |

## 2. SQLite 基础规则

事实来源：`server/src/db/client.ts`、`server/src/db/schema.ts`。

- 单进程共享一个 `DatabaseSync` 连接，开启 WAL、外键、`busy_timeout=5000` 等配置。
- 通用 SQL 辅助：`get`、`all`、`run`、`count` 使用参数化占位符（`?`），禁止拼接用户输入到 SQL 字符串或表名。
- `transaction(fn)` 同步执行（`BEGIN IMMEDIATE` / 保存点）：**事务回调里绝不能 `await` 网络请求、发邮件或外部 IO**。外部副作用放到事务成功后（`afterCommit`）。
- `run()` 在写入后按表映射失效相关业务缓存；`runDeferred()` 只用于浏览量等低精度统计，不能用于正式用户资产或稿件写入。
- schema 演进：
  - 基础表使用 `CREATE TABLE IF NOT EXISTS`，索引 `CREATE INDEX IF NOT EXISTS`。
  - 给已有表补列使用 `client.ts` 的 `ensureColumn` 或启动初始化中的显式迁移块；迁移必须可重复执行（幂等）。
  - 不要只往 `meta` 写个版本号就以为所有旧库都升级完了；写迁移测试覆盖“空库创建”和“带旧数据的库升级”。
- 日期字段统一存 ISO 8601 字符串（`nowIso()`）；过期时间戳类字段（租约 `expires`、邀请码 `expires_at`）用毫秒数字。日期字符串比较用 ISO 格式本身的字典序。

## 3. 表域地图（按职责分组）

不需要背全表，按下表找对应领域再打开 `schema.ts` 查字段：

| 领域 | 主要表 |
|---|---|
| 账号与登录安全 | `users`、`sessions`、`verified_emails`、`email_challenges`、`reader_invitations` |
| 2FA / 设备 / 注销 | `account_factors`、`recovery_codes`、`trusted_devices`、`closure_requests` |
| 岗位授权 | `staff_duties`（`duty` ∈ `editor`, `managing_editor`, `support`, `operations`） |
| 作者与身份申请 | `author_applications`、`tieba_reviews`、`tieba_review_proofs`、`tieba_visibility` |
| 作品与目录 | `books`、`book_tags`、`categories`、`chapters`、`paragraphs`、`chapter_art` |
| 分类/标签/公约/精选配置 | `categories`（含 `parent_id`）、`tag_groups`、`tag_aliases`、`catalog_tags`（视图）、`standard_editions`、`featured_lists` |
| 阅读导引与图鉴 | `reading_guides`、`guide_characters`、`guide_submissions`、`character_votes` |
| 草稿、存稿与历史快照 | `drafts`、`draft_versions`、`creator_manuscripts`、`chapter_versions` |
| 审核与发布 | `chapter_revisions`、`editorial_submissions`、`outline_changes`、`chapter_publications`、`recycled_publications`、`editorial_events`、`paused_books` |
| 源站内容映射 | `content_sources`（记录 `origin`、`kind` ∈ `author/book/chapter`、`source_id`、`local_id`、`digest`） |
| 互动与社区 | `comments`、`circle_comments`、`paragraph_comment_pins`、`reviews`、`booklists`、`booklist_items`、`posts`、`follows`、`votes`、`reports` |
| 书架、进度、书签、笔记 | `shelf_items`、`shelf_preferences`、`chapter_reads`、`reading_progress`、`reading_anchors`、`history_items`、`bookmarks`、`bookmark_anchors`、`notes`、`note_anchors`、`reading_logs` |
| 通知 | `notifications`、`notice_order`、`notice_read_versions`、`notification_prefs` |
| 客服与站务 | `support_tickets`、`support_assignments`、`support_details`、`support_messages`、`support_extra_images`、`support_mail`、`support_receipts`、`announcements`、`audit_logs`、`search_logs`、`meta` |

### 必须分清楚的几张“稿子表”

新手和 Agent 最容易把下面几张表搞混，改创作功能前先对号入座：

| 表 | 作用 | 特点 |
|---|---|---|
| `drafts` | 单个作品的云端写作草稿（按 `user_id + book_id`） | 保存时带 `baseVersion` 冲突检查；历史版本写入 `draft_versions`（数量有裁剪） |
| `creator_manuscripts` | **存稿箱**：导入或暂存的未发布章节稿件 | 有 `status`（含 draft/scheduled/published/failed）和 `scheduled_at`；支持定时发布任务与撤回；导入器只写到这里 |
| `chapter_versions` | 已发布章节的历史编辑快照 | 每章只保留最近 20 份（`OFFSET 20` 裁剪），用于作者查历史版本和冲突对照 |
| `chapter_revisions` | **不可变修订**（提交审核或记录发布的稿件快照） | 有触发器 `immutable_revision BEFORE UPDATE` 拒绝任何 UPDATE；`content`、`pages`、`illustrations`、`base_version` 在插入后永不改写 |
| `editorial_submissions` | **审核投稿单**（状态机、租约、排期、公开意见） | `id` 外键直接引用 `chapter_revisions(id)`；状态：`initial / final / returned / withdrawn / approved / scheduled / published / failed` |
| `chapters` / `paragraphs` / `chapter_art` | **公开阅读投影**（读者端实际读取的正文与画页） | 读者端只应看到已发布且公开的内容；`chapters.status` 控制 published/deleted，`books.visibility` 控制 public/private/deleted |
| `chapter_publications` | 公开章节对应的已发布修订指针 | `(chapter_id, revision_id, published_at)`。`chapters` 的 `title/updated_at/status` 被 UPDATE 时会触发 `clear_previous_publication` 删除旧指针，发布流程在更新投影后再写入新指针 |
| `recycled_publications` | 章节移入回收站前保存的公开修订指针 | 用于从回收站恢复章节时还原发布指针 |

## 4. 审核与发布状态流转

核心文件：`server/src/services/publication.service.ts`、`submission.service.ts`、`editorial.service.ts`、`outline.service.ts`、`creator.service.ts`。

### 发布策略开关

`meta` 表键 `editorial.policy` 存当前策略（`publicationOptions()` 读取）：
- `direct`（未设置时默认）：允许作者通过 `publishChapter` 直接发新章、通过 `updateChapter` 直接改已发布章。这两个函数在没带 `revisionId` 时调用 `requireDirectPublication()`，若当前是 `double` 会抛 `409 REVIEW_REQUIRED`。
- `double`：作者必须通过 `submitRevision` 提交投稿单，经编辑初审（`initial`）→ 复审（`final`），处理结果见下。

切换策略在 `PATCH /api/v1/admin/publishing`（仅 `admin`）。切到 `double` 前若存在未审核的定时存稿会拒绝（`PENDING_SCHEDULES`），防止绕过审核直接定时上线。

### 投稿生命周期（`double` 策略）

1. **提交** `POST /api/v1/creator/books/:bookId/submissions`（`submitRevision`）：
   - 支持 `kind`：`chapter`（新章）、`revise`（修订已发布章）、`list` / `unlist`（上下架申请）、`pause`（暂停更新）、`complete`（申请完结）、`resume`（恢复连载）、`outline`（卷章批量调整）。
   - `mode`：仅正文章节类（`chapter`/`revise`）支持 `immediate`（审过立即发）、`hold`（审过存稿，作者手动点发布）、`schedule`（审过定时发布）；非正文申请必须 `immediate`。
   - 幂等与防重：同作者 `requestId` 重复且内容指纹 `fingerprint` 相同则返回原投稿，不同则报 `SUBMISSION_CONFLICT`；另有针对同书活动投稿的防重检查（非正文投稿按 `kind` 互斥，避免不同种类申请相互误阻塞）。
   - 每次提交插入一条新的不可变 `chapter_revisions` + `editorial_submissions(status='initial')`。
2. **审核** `/api/v1/editor/tasks/*`（`requireDuty(user, 'editor')`）：
   - 租约 90 秒（`leaseDuration = 90_000`），前端每 30 秒续期；任务分配带乐观锁 `version`。
   - 投稿单固定走两级审核：`initial` 初审通过进入 `final`（记录 `firstReviewer`），`final` 复审通过调 `finalizeSubmission` 决定存稿/排期/立即发布。初审与复审**不能是同一账号**，且任何人都不能审自己的书或自己名下的稿件（`reviewedTask` 强制检查）；`approve` 必须全部勾选 `reviewChecklist`。
   - 动作：`claim`（领取）、`renew`（续期）、`release`（释放）、`assign`（主编分配）、`return`（退修 → `returned`，必须给 `note` 作者意见，可同时给 `internal` 内部备注）、`approve`（通过 → `approved` / `scheduled` 并按 `mode` 决定是否立即发布）。
   - 审核记录写 `editorial_events`（区分 `note` 给作者看、`internal` 仅编辑看、`checks` 审核清单），同时写 `audit_logs`。
3. **发布** `publishApproved`（`submission.service.ts`）：
   - 仅 `approved` / `scheduled` / `failed` 状态可发布；`publish` 由作者手动触发或定时任务 `processApprovedSubmissions` 触发。
   - 发布前校验作者仍是 active 的 author/admin、作品未暂停（`checkPublication`）、`baseVersion` 与当前公开章节 `updated_at` 一致（不一致抛 `CHAPTER_CONFLICT`）。
   - `chapter`：调 `publishChapter` 写公开投影并关联修订；`revise`：调 `updateChapter` 更新公开投影；`outline`：调 `applyOutline` 应用分卷/排序/回收/恢复；生命周期类：执行 `lifecycle` 更新 `books.visibility/status` 或 `paused_books`。
   - 最后把投稿单置为 `published` 并记录 `published_chapter_id`、写事件与通知。
4. **作者后续操作** `authorAction`：可 `withdraw`（撤回未完成的单）、`publish`（发布已通过存稿）、`schedule`（修改定时时间）。被 `returned` 的单不能直接原地改内容（因为 revision 不可变），而是由作者基于意见修改稿件后发起一次**新的** `submitRevision`。

### 评论锚点与修订的关系

- 正文发布到 `chapters`/`paragraphs` 时，段落增删通过 `relocateParagraphComments` 迁移段落评论锚点；匹配不上的评论进入分离/历史处理（见 `comment-anchors.service.ts` 和 `detached_paragraph_comments`）。
- 书签与笔记记录 `version`（来自章节 `version`/修订信息）与段落/文字偏移：章节修订更新后，旧位置记录会按 `bookmark-position.ts` 等规则判定是否失效或回章首（`outdated`），不盲目按原下标硬跳。

## 5. 书架、历史、通知的数据规则

- **书架偏好 `shelf_preferences`**：从属于 `(user_id, book_id)` 收藏关系，移出书架级联删除。字段含分组 `groupName`、阅读状态 `readingState`（准备阅读/正在阅读/已读完）、单本静音 `notify`（优先于作者更新通知）。`PATCH /api/v1/me/shelf/:bookId` 更新，前端采用字段级合并避免不同标签页互相覆盖无关字段。
- **已读与未读 `chapter_reads`**：由带跟踪的阅读请求按人、章去重写入。未读数 = 已发布章节数 - 已打开章节数；没有逐章记录的老数据不强行推断“已追平”。修订提示比较已读时版本与当前公开修订/更新时间。
- **历史与清空**：`history_items` 按人记录最近阅读；清空历史（`DELETE /api/v1/me/history`）会同时清 `chapter_reads`，但**保留** `reading_progress`（续读位置）、书签和笔记。历史搜索走 POST body `q`（避免关键词进 URL 与访问日志）。
- **书签与笔记**：`bookmarks` + `bookmark_anchors`（位置 kind：`text`/`start`/`comic` 等，含段落 index 与偏移）支持同章多书签；`notes` + `note_anchors` 记录划线与想法，编辑想法用 `expectedUpdatedAt` 做乐观锁（冲突 409 `NOTE_CHANGED`）。只统计仍公开且已发布的章节内容。
- **通知**：
  - `notification_prefs` 按类别存开关和 `retention_days`（0 表示不自动清理；7/30/90/180 天清理已读）。
  - 筛选分组（如 `interaction`、`service`）只用于查询和计数，**不作为 `type` 写入 `notifications` 表**。
  - 跨页批量操作带 `through`（序号上界，配合 `notice_order` 防重用时误伤新通知）、`except`（排除 ID）及未读版本号 `unreadVersion`（变化返回 `409 NOTICE_SELECTION_CHANGED`）。

## 6. 源站公开内容如何同步到业务库

功能定位：把一个**已验证的公开快照**里的公开作品/作者/章节/图片增量合入一个已有业务库（例如线上站更新作品），同时**保留本地账号、评论、书架、通知和本地创作**。

代码：`scripts/hf/content-sync.mjs` 的 `syncContent`、入口脚本 `scripts/haifeng-sync.mjs`、映射表 `content_sources`。

规则（完整操作流程见 [workflow/deployment.md](../workflow/deployment.md#公开内容增量导入)）：

1. **先只读预演** `pnpm server:sync <受管快照目录>`：输出新增（inserted）、接管（adopted）、更新（updated）、未变（unchanged）与 `conflicts` 列表。
2. **离线应用** `pnpm server:sync <受管快照目录> --apply --offline`：必须显式指定独立的 `DB_FILE` 与 `UPLOAD_DIR`，并要求业务库已初始化、当前没有别的进程在写。
3. **冲突保护**（`content_sources` 记录上次的摘要 `digest`）：
   - 本地作品已被本地账号认领、作者资料被本地修改、章节在本地缺失或被本地改动、导引/人物资料本地有差异、源站已移除某书或某作者等，都会计入 `conflicts` 并**跳过该项保留本地数据**。
   - 不会用源站公开作者资料覆盖一个可登录的本地账号（外部导入的作者在 `users` 中没有密码哈希/盐/邮箱，靠 `content-sync.mjs` 的 `external` 条件识别）。
   - 同一来源按公开 UUID 映射（`content_sources` 的 `(origin, kind, source_id)` 主键），重复运行幂等，不会重复建书或重置互动计数。

## 7. 共享契约 `shared/contracts/` 使用规则

适合放进 `shared/contracts/`：
- 跨端传输的实体类型、列表 envelope、分页结构、状态枚举与中文标签（如 `editorial.ts` 的 `submissionKinds`、`submissionStates`）。
- 纯函数校验与规则（不依赖 Node fs、网络或 DOM），例如标题长度、简介长度、状态检查、`staff.ts` 的 `canWork`。
- 给服务端和客户端共用的时间/数值上限常量。

不能放进 `shared/contracts/`：
- 密码 hash、session token、TOTP 密钥等敏感字段类型（连类型里都不该出现在公开 DTO 中）。
- 只在服务端内部使用的 DB row 全字段（用 `XxxRow` 留在服务端，DTO 显式挑选字段输出）。
- 依赖 `window`、`localStorage`、`node:sqlite` 的实现代码。

### 改一个接口契约的完整检查链

1. `shared/contracts/xxx.ts`：修改类型或常量。
2. `server/src/services/xxx.service.ts` 与 `server/src/routes/xxx.routes.ts`：同步返回结构、参数校验、OpenAPI summary/响应声明。
3. SSR 消费方：`app/lib/data.server.ts`、`app/routes/*.tsx`（loader 数据是否解构了新字段、错误处理是否变化）。
4. 客户端消费方：`src/types/`、`src/services/`、相关页面与组件。
5. 兼容与回滚：旧客户端遇到新字段能否忽略？旧 API 收到新请求字段会怎样？新表/新列是否向前兼容？（一般发布顺序：**先部署 API，再部署前端**；回滚顺序：**先回滚前端，再考虑回滚 API**。）
6. 测试：补服务端正反向测试与契约相关测试；若改公开接口响应同时跑 `pnpm typecheck` 和 SSR 冒烟。

## 8. 修改表结构检查清单

- [ ] 新表有明确主键与外键（按需 `ON DELETE CASCADE` / `SET NULL`），索引服务于真实查询的 `WHERE` 和 `ORDER BY`。
- [ ] 空库初始化与已有库升级都能跑，迁移可重复执行。
- [ ] 新表若影响公开列表/详情/首页/SEO，已加入缓存失效映射或显式调用 `cache.invalidate`。
- [ ] 列表 SQL 没有 N+1（关联查询批量取或用聚合），分页先过滤再算 `total`/`hasMore`。
- [ ] 涉及私有数据的新字段不会通过 `SELECT *` 或 `publicUser` 之外的 DTO 泄露到公开接口、OpenAPI 示例或日志。
- [ ] 写好备份与回滚说明：回滚代码时旧代码能不能继续读新 schema？（若不能，需要停写迁移或双写过渡方案。）
