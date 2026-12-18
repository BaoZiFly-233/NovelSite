# 安全与权限

## 1. 身份与角色

权威实现：`server/src/lib/auth.ts`、`session.ts`、业务服务与 `server/src/types.ts`。

| 能力 | 匿名 | reader | author | admin |
|---|---|---|---|---|
| 公开作品/章节和公开内容 | 是 | 是 | 是 | 是 |
| 互动、收藏、阅读记录 | 部分本地能力 | 是，按 session | 是 | 是 |
| 管理自己的作品/草稿 | 否 | 申请作者流程 | 是，按拥有关系 | 按管理规则 |
| 审核、站务和管理接口 | 否 | 否 | 否 | 是 |

这是辅助地图，**不是完整 API 权限声明**。各自 route 可能要求邮箱验证、作者状态、拥有者、固定角色、对象公开性、私信/凭据等；改某功能必须读其 route/service 和正反测试。

旧账号角色通过 `accountRole()` 收敛为 reader；不存在某种历史角色默认等于管理员的回退。

### 站务岗位

`staff_duties` 是附加岗位。管理员从用户列表分配或撤销，`PATCH /api/v1/admin/users/:id/duties` 需要提交原岗位 `previous` 和目标岗位 `duties`。重复保存相同目标不重复审计，过期修改返回 409。只为可登录的正常账号授权，禁止给自己加岗。运营可管理展示，客服可处理反馈，编辑与主编负责审核，主编包含编辑权限。岗位不会授予作者身份或账号管理能力。每次访问受限服务重新检查岗位，不信任前端显示状态。公共资料不包含岗位。

## 2. Session 与密码

- 密码使用 scrypt 和独立 salt，比较用 timing-safe 流程。
- session 在 DB 中只存 raw token 的 SHA-256 hash，保存 expire/revoke/status 和有限审计信息。
- 认证要检查 session revoke/expiry，及用户 active 状态和生产禁用 demo 规则。
- 浏览器 `src/lib/api.ts` 使用 cookies + sessionId 协作登录恢复、账号切换和旧请求防护。
- 前端隐藏入口不构成任何权限； 所有 mutation 的权限由后端服务端验证。
- 记录用户信息必须使用 `publicUser` 等公共投影，不能直接 SELECT * 输出用户表，泄露 email/hash/salt/token。

## 3. 资源与所有者检查

验证器采用 6 位动态码、30 秒周期，绑定需要在发起会话中确认。服务端按用户加密保存密钥（AES-256-GCM）并拒绝重复使用时间步；8 枚一次性恢复码仅存摘要。信任设备有效期 30 天，浏览器仅持有 HttpOnly 凭据。账号设置可撤销设备、结束其他会话。注销必须重新验证，本人可撤回，管理员审批通过后清除会话、岗位、验证器和账号识别资料，停止排期；按申请保留公开作品或下架。注销是匿名化流程，并非抹除所有历史互动和审计记录。

客服收件箱只向管理员与在岗客服开放。提交人只读写自己的工单；对应作品的作者仅能跟进该书的章节问题。章节作者和普通读者不能获取投递详情、分配列表或发送邮件。负责人离岗或账号停用时释放工单。站内回复和邮件分开确认：只允许发送给仍与绑定邮箱一致的已验证地址，地址变更后拒绝重试；邮件不附带截图或设备详情。禁止把工单内容、邮箱、恢复码或私稿写入审计详情和公共缓存。

服务端可用 `assertOwnerOrAdmin` 等助手，但拥有关系通常仍需根据 book.author_id、作品可见性、review/draft relationship 查询。

修改下列功能时显式验证：

- 编辑/删除别的作者作品；
- 回复、审核、查看未通过审核内容；
- 查看草稿、历史稿件、收件通知；
- 获取其他用户的关注、书架、进度；
- 支持工单和审核证明；
- 傍 authorId/listId/commentId 把对象归属换到别人的资源。

404、403、401 应按资源隐私与现有协议处理，不能通过更详细错误枚举私有对象存在性。

## 4. 公共缓存不是权限机制

公开内容可匿名 API/SSR 缓存；私有或带身份响应必须 `private,no-store`。建立或修改缓存 key 时至少考虑：

- URL、query 和语言/主题是否影响内容；
- 是否有 Cookie、Authorization、sessionId；
- 公开与作者私有视图分支是否共享 key；
- visibility/status 变化的缓存失效；
- Vary: Cookie 与 CDN 行为；
- HTML、`.data`、OpenGraph、RSS 和图片的独立缓存策略。

`frame-ancestors 'none'` 与 `X-Frame-Options: DENY` 为现有安全基线。控制中心不通过 iframe 使用站点，不应为“界面一屏展示”移除 CSP。

## 5. 上传和私有媒体

普通公开 `/uploads/` 可静态服务，但 `private` 路径被 API 静态处理拒绝。私有审核材料、支持截图等通过专用 route / media flow 检验身份和能力，辅以必要的短期授权。

处理上传时：

- 验证文件真实内容、扩展名、MIME、解码后尺寸和 size，而非只信客户端 Content-Type。
- 限制请求体、像素数、页面数和上传频率。
- 文件名/路径必须受控，不能用来源路径拼接或符号链接逃逸。
- 不把审核 URL 放进公开 book、评论、通知或页面 source。
- 删除/审核后清理引用与存储一致性。
- 代理不要无意将 `uploads/private` 当 immutable public asset提供。

## 6. 请求与网络安全

- `CORS_ORIGINS` 仅填真实部署来源，避免 `*` 与凭证松散配置。
- `TRUST_PROXY=true` 仅限受信反向代理，并正确传递 protocol、Host 与 client IP。
- 生产走 HTTPS；CSP、nosniff、Referrer、Permissions 等现有 headers 不应随意弱化。
- 限流是保护手段，并非权限替代。邮件、登录、支持、上传等单独考虑滥用成本。
- 日志序列化 requestId/path/status/latency，而非 token、密码、Cookie、Authorization、申诉正文、邮箱 challenge 和隐私图片。
- OpenAPI 示例使用虚构 ID 且不含真实 token；私有接口标权限。
- 用户 HTML/评论富文本不能未经解析和 allowlist 直接插入 DOM；站内 URL 外链要处理 opener/referrer。

## 7. 本地真实预览管理安全

控制中心默认仅监听 `127.0.0.1:6009`，管理 URL 的 token 放 URL fragment；控制界面脚本再用于 request header。普通 `GET` 读取状态，`POST` 校验：

- `x-hf-token`；
- 本地/同源 Origin，且必要时 LAN password；
- `Content-Type: application/json`；
- 允许的 action 和合法参数。

默认不使用 CORS，也不 indiscriminately 复用业务登录 cookie 来管理进程。LAN 启用需明确 bind 和独立密码；并非简单改 host 为 0.0.0.0。

管理 token 不进入人类聊天输出、Markdown、提交或截图。诊断导出应默认遮蔽 `anonCacheSecret`、`metricsToken`、`lanPassword`；匿名请求不能把 _control 当公开网站资源。

## 8. 数据和凭证边界

- 真实快照仅内容公开，不下载生产 private fields。
- HF 不能通过共享 `DB_FILE` 读到正式账号或业务快照来充当真实公开数据。
- 不把 seed 管理员和 demo 密码注入普通 readonly preview。
- 备份业务库之前确认所属环境；不在故障排查时复制到上传目录、docs 或公开 snapshot。
- 文档、handoff、测试日志和 Git diff 最后检查秘密与个人数据。

## 9. 权限相关变更最小测试

1. 匿名：公开可读，login required 正确拒绝。
2. reader：自己可以、非成员/非拥有者被拒绝。
3. author：自己的资源可以、他人/未发布内容不可越权。
4. admin：仅管理范围内允许；敏感证明与公开只读分开。
5. 缓存：匿名和登录、不同账号之间响应不交叉。
6. session：过期、撤销、登出和切换后旧请求不能复原。
7. storage：私有 URL、range/流式授权、错误 path/type。

测试优先级见[测试](testing.md)，上线前检查见[部署](deployment-and-recovery.md)。
