# 安全与权限

这篇说明认证、会话、角色与岗位、2FA、资源归属、私有媒体、注销与缓存安全。涉及权限的改动必须同时有**正向与反向测试**；隐藏前端按钮不算权限控制。

## 1. 认证与 Session

核心文件：`server/src/lib/auth.ts`、`server/src/services/auth.service.ts`、`server/src/routes/auth.routes.ts`、客户端 `src/lib/api.ts`。

- **密码**：使用 `scrypt` 加盐哈希，独立随机盐；比对使用恒定时间逻辑。任何接口输出用户资料必须通过 `publicUser` / `userDto` 等公开投影，**禁止 `SELECT *` 后直接返回 `users` 行**（含 `password_hash`、`password_salt`、`email` 等字段）。
- **Session 存储与校验**：数据库 `sessions.token_hash` 只存 token 的 SHA-256 摘要；原始 token 通过 HttpOnly Cookie 下发。每次请求 `authenticate` 检查：
  - session 存在、`revoked_at` 为空、未过期；
  - 用户 `status = 'active'`；
  - 非被禁用的固定 seed 演示账号（`isDisabledDemo` 仅在 `production` 环境匹配 `u_admin`、`u_me` 等少数固定 seed ID，与正常注册生成的 `u_<20hex>` 不冲突）。
- **浏览器会话协作**：
  - 登录/注册使用 Cookie 会话，并在客户端内存维护 `sessionId`。
  - `src/lib/api.ts` 发送 `x-session-id`；服务端发现它与当前认证 session 不一致时返回 `409 SESSION_CHANGED` 并清理对应头/状态，防止“标签页 A 退出换成 B，标签页 A 迟到的写请求写进 B 的账号”。
  - 登录、登出、`storage`/`session-ended` 事件会触发其他标签页同步清理账号私有 store（书架、笔记、通知、阅读记录等）。
  - 不要把旧的 localStorage 长期 token 当作正常登录凭证；跨标签恢复走服务端 cookie session 流程。
- **CSRF / 来源保护**：非 GET/HEAD/OPTIONS 请求若带 Cookie、`Sec-Fetch-Site` 或 Origin 等浏览器上下文，必须通过 `trustedWriteSource` 的同源校验，否则 `403 UNTRUSTED_ORIGIN`。

## 2. 限流与防爆破

在 `server/src/lib/http.ts` 中按 IP 执行：
- 全局限流：默认 `RATE_LIMIT_WINDOW_MS=60000` 窗口内最多 `RATE_LIMIT_MAX=240` 次（读与写分别计数，受 `TRUST_PROXY` 影响 IP 取值）。
- 认证接口额外独立窗口限制（`POST /api/v1/auth/<name>`）：`register: 10`、`login: 20`、`factor: 10`、`closure: 5`、`invitations: 10`、`change-password: 8`、`email-code: 6`、`reset-password: 10`、`bind-email: 8`。
- 敏感写操作专项限流：上传 `upload:12`、工单创建 `support:12`、客服邮件重试 `support-retry:12`、工单回复 `support-reply:40`、社交评论/发帖/弹幕 `social:40`、漫画页上传按用户 `120` 次等。
- 所有限流命中返回 `429 RATE_LIMITED`。限流只是兜底，不能替代密码强度（10–128 字符）与权限检查。

## 3. 两层权限模型：基础角色 + 岗位

### 基础角色 `users.role`

`server/src/types.ts` 中定义为 `'reader' | 'author' | 'admin'`（旧角色字符串在读取时会收敛降权，不存在的角色不会默认变成 admin）。

| 基础角色 | 能做什么（概括，具体看各接口） |
|---|---|
| `reader` | 阅读公开内容、互动（评论/书签/笔记/收藏）、申请成为作者、提交工单 |
| `author` | 拥有 `reader` 能力 + 创作/存稿/投稿/管理**自己名下**的作品与章节（仍需检查归属与发布策略） |
| `admin` | 站务管理接口（路由 meta `admin: true`）、用户与岗位管理、注销审核、发布策略开关；同时在 `hasDuty` 中默认具备全部岗位能力 |

在路由层：
- `route.meta.auth === true`：要求已登录且 session 有效，否则 401。
- `route.meta.admin === true`：额外要求 `ctx.user.role === 'admin'`，否则 403（见 `http.ts`）。注意有些 admin 路由也叠加 `auth: true` 和不写 `admin: true` 而是用内部 `requireDuty` 控制的接口（如 `/admin/curation`、`/admin/display`），**判断权限时要看路由 handler 内部实际调用的检查**。

### 岗位 `staff_duties`（附加权限，不改 `users.role`）

代码：`shared/contracts/staff.ts`、`server/src/services/staff.service.ts`。

| 岗位 `duty` | 中文名 | 包含/蕴含 | 主要能力范围 |
|---|---|---|---|
| `editor` | 编辑 | 被 `managing_editor` 蕴含 | `/editor` 队列领取/续期/释放、初审与复审（禁止自审）、处理非自有稿件；私有审核插画按规则可读 |
| `managing_editor` | 主编 | 自动拥有 `editor`（`canWork` 中特判） | 拥有编辑全部能力 + 分配任务给他人（`assign`）、查看编辑团队名单、访问他人任务详情等主编职能 |
| `support` | 客服 | — | 客服收件箱 `/api/v1/support/inbox`、分配/转交工单、以客服身份回复、重试客服邮件、查看客服工单私有附件 |
| `operations` | 运营 | — | `/admin/curation`（分类/标签/公约/精选书单）、`/admin/display`（站点展示与首页编排） |

规则细节（`staff.service.ts`）：
- `hasDuty(actor, duty)`：`actor.role === 'admin'` 直接返回 `true`；否则查询该用户 `staff_duties` 并用 `canWork` 判断。因为每次请求都实时查 `staff_duties`，**撤岗立即生效，不需要等用户重新登录**。
- `setDuties`（`PATCH /api/v1/admin/users/:id/duties`）：
  - 仅 `admin` 可调用，且**不能给自己分配/修改岗位**；
  - 目标用户必须 `status='active'`、有密码、且当前 `role !== 'admin'`（admin 不需要也不写入岗位行）；
  - 使用乐观锁 `previous` 比对当前岗位列表，不一致返回 `409 DUTIES_CHANGED`；结果有变化才写审计。
- 岗位不会授予作者身份（不能直接以 `author` 身份发书）或账号管理能力。
- 离岗联动：客服被移出 `support` 岗位或账号停用/降级时，数据库触发器释放其名下工单负责人绑定（见 `schema.ts` 触发器）。

### 审核与私稿的特殊规则（防自审与最小可见）

即使管理员在 `hasDuty` 中拥有岗位权限，业务规则依然生效：
- `reviewedTask`（`editorial.service.ts`）对**所有人（包括 admin）**禁止审核自己作为作者或作品归属作者的稿件（`403 FORBIDDEN`）。
- `reviewDetail` 要求任务正被当前登录账号的有效租约锁定、或本人已处理过该单、或拥有 `managing_editor`（或 admin）权限，否则抛 `403 CLAIM_REQUIRED`（防止任意编辑围观别人手里的私稿）。
- 私有插画 `/api/v1/art/:hash`（`illustration.service.ts`）：仅作者本人、符合岗位条件且有任务关联的审稿人员，或该图已被已发布公开章节引用时才可访问。
- 作者端接口（`/api/v1/creator/submissions/:id`、`/creator/books/:id/submissions`）只返回公开字段 `note`（给作者的意见）和稿件内容，**绝不返回 `editorial_events.internal`（内部备注）**。

## 4. 二次验证（TOTP）、可信设备与注销

代码：`server/src/services/factor.service.ts`、`closure.service.ts`、`server/src/lib/auth.ts`。

- **TOTP**：使用 `otpauth` 库（6 位、30 秒周期、容差窗口 `window: 1`）。密钥（secret）经 `TOTP_ENCRYPTION_KEY`（32 字节 Base64）用 AES-256-GCM 加密后存 `account_factors.sealed`。绑定需在当前会话中确认动态码，拒绝重复使用时间步（防重放同一 30 秒码）。
- **恢复码**：生成 8 枚一次性恢复码，数据库只存 `user_id + code` 组合的摘要；使用一枚即删除，使用后清理已信任设备。
- **可信设备**：有效期 30 天，浏览器凭据以 HttpOnly Cookie 持有，DB 只存摘要 `digest` 和 agent/过期时间；每用户最多保留最近 10 台设备。用户可在安全设置里移除可信设备、查看并结束其他会话。
- **注销 `closure_requests`**：用户提交注销需再次验证身份，本人可在审批前撤回；管理员在 `/api/v1/admin/closures` 审核。审批通过后清除会话、岗位、验证器、可信设备、已验证邮箱等识别信息，取消其排期任务；按申请选择保留公开作品（匿名化归属）或下架公开作品。注销是匿名化，不是抹掉审计日志和其他历史互动记录。
- **邮箱与密码找回**：验证码存摘要（HMAC）、有过期与尝试次数限制；邮箱换绑需新邮箱验证；换绑成功后旧邮箱的待发客服邮件禁止重试（防止误发到旧地址）。

## 5. 资源归属与对象级授权（防越权 IDOR）

凡是带 `:id` 的资源，不能只验证“登录了”，要验证“谁能对这个对象做什么”：
- **作品/章节/存稿/草稿**：检查 `books.author_id === user.id`（或明确允许的 admin 管理场景），同时检查 `books.visibility`、`chapters.status`。作者只能看自己的草稿与投稿（`loadSubmission(id, user.id)` 不匹配时返回 `404 SUBMISSION_NOT_FOUND`，避免枚举他人投稿是否存在）。
- **书签、笔记、通知、书架、阅读历史、会话、设备**：查询条件必须带 `user_id = 当前登录用户`，不能先按 `id` 查出记录再返回；删除/更新同样带 `user_id` 条件并用影响行数判断。
- **工单与附件**：提交人只看自己的工单；章节问题允许对应章节作者跟进该工单子集；客服收件箱、分配列表、邮件投递详情只向 `support` 岗位（或 admin）开放。客服发送邮件只发往当前仍与绑定一致的**已验证邮箱**，不附带私有截图或设备信息。
- **响应状态码**：按现有模块约定使用 403 或 404。对私有资源（别人的草稿、投稿单等）通常用 404 避免暴露存在性；对公开列表里的管理操作可用 403。保持与现有测试一致，不随意改动对外状态码语义。

## 6. 缓存与私有数据隔离

- 服务端 `http.ts` 对 `meta.auth` 路由默认设置 `cache-control: private, no-store`；对通知、认证、书签相关额外强制 `no-store`。
- SSR 公共缓存（`app/entry.server.tsx` / `app/lib/cache.ts`）有公开路径白名单；带 Cookie 的请求、个人页面（书架、历史、通知、设置、创作、审核、后台）绝不能进入匿名共享缓存。
- 维护缓存 key 时检查：URL、query（如 `?pinned=`、分页、筛选）是否都在 key 里？是否区分了匿名和登录？`Vary: Cookie` 是否保留？用户登出/换号后旧缓存是否还在被读？
- 不要为了修一个缓存 bug 粗暴全站 `no-store`，也不要为了速度把用户私有数据放进公共 CDN。

## 7. 上传、私有媒体与内容安全

- `UPLOAD_DIR` 中公开媒体可由 `/uploads/` 提供，但 `private` 前缀路径被静态处理明确拒绝直接访问。私有审核图片、反馈截图、吧友认证凭证等通过专用鉴权路由或短期票据（`lib/stream-tickets.ts`）下发。
- 上传校验必须看**真实文件内容与解码结果**（MIME、图片尺寸/像素、文件字节上限），不能只看客户端扩展名；文件名由服务端生成，禁止路径拼接和符号链接逃逸。
- 压缩包导入在独立 worker 中解析，限制解压总大小、单文件大小、图片数量与解析超时（见 [backend.md](backend.md)），不加载远程 URL 图片。
- 富文本与评论链接：站内展示文本使用 React 默认转义，不随意 `dangerouslySetInnerHTML`；外链处理 `rel="noopener noreferrer"` 与 `referrer` 策略。
- 日志与审计：`logger.ts` 只记录 `requestId`、method、脱敏 path、status、耗时、IP 等结构化字段；审计 `detail` 不写密码、token、TOTP secret、完整邮箱明文、工单正文或私稿正文。

## 8. 安全响应头与 `hf` 控制面安全

- 生产保留 CSP、`X-Content-Type-Options: nosniff`、Referrer-Policy、Permissions-Policy、`frame-ancestors 'none'` / `X-Frame-Options: DENY`。HTTPS 在可信反代终止并正确传递 `X-Forwarded-Proto`。
- HF 控制中心默认仅监听 `127.0.0.1:6009`：写请求校验 `x-hf-token`、同源 Origin、`Content-Type: application/json` 与 action 白名单；token 放在 URL fragment，不通过 Referer 外泄。不要把控制端口通过 nginx 转发到公网。

## 9. 改权限后的最小测试清单

在 `server/test/security.test.ts`、`api.test.ts` 或对应领域测试里补齐：
1. 匿名访问私有接口返回 401；公开接口正常 200。
2. `reader`、`author` 访问非本人资源被拒绝；`author` 修改他人 `bookId` 被拦截。
3. 四种岗位分别测试“有该岗位能做什么 / 无该岗位 403 / 撤岗后立即 403”，以及 admin 兜底行为。
4. 自审拒绝（作者本人即使是编辑也不能审自己的稿）；初审与复审同人拒绝。
5. 内部备注、私有截图、未发布画页不出现在作者端或公开端响应体中（直接断言 JSON 序列化字符串里不含敏感字段值）。
6. 账号切换/会话撤销后旧 session token、旧 `x-session-id` 请求不能读写新账号数据。
