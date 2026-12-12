# REST API v1 接入文档

- **默认本地地址**：`http://localhost:8787`
- **业务接口前缀**：`/api/v1`
- **在线交互文档**：`GET /api/docs` · **OpenAPI 3.1**：`GET /api/openapi.json`

## 一、通用协议

### 1.1 响应结构

成功响应：

```json
{
  "data": {},
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 128,
    "totalPages": 7,
    "hasMore": true
  }
}
```

> `meta` 仅在分页接口返回；分页查询参数支持 `?page=1&pageSize=20`（`pageSize` 上限 100，兼容 `limit`）。

错误响应（所有响应均附带 `x-request-id` 头便于日志追踪）：

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "请先登录",
    "details": {}
  },
  "requestId": "req_xxx"
}
```

常见错误码：

| `code` | HTTP | 说明 |
| --- | --- | --- |
| `UNAUTHORIZED` | 401 | 未登录、令牌无效或会话已过期 |
| `INVALID_CREDENTIALS` | 401 | 账号或密码错误 |
| `FORBIDDEN` | 403 | 无权限（非本人或非管理员） |
| `NOT_FOUND` / `*_NOT_FOUND` | 404 | 目标资源不存在 |
| `VALIDATION_ERROR` / `INVALID_*` | 400 | 参数校验失败 |
| `CONFLICT` / `*_TAKEN` / `ALREADY_*` | 409 | 唯一性冲突或状态已变更 |
| `PAYLOAD_TOO_LARGE` / `FILE_TOO_LARGE` | 413 | 请求体或上传文件超限 |
| `INVALID_MIME` / `INVALID_DATA` / `INVALID_IMAGE` | 400 | 图片类型不支持、base64 非法或文件头与 MIME 不符 |
| `SSE_CONNECTION_LIMIT` | 429 | 单用户超过 5 条连接或达到进程 SSE 总上限 |
| `RATE_LIMITED` / `EMAIL_COOLDOWN` | 429 | 触发频率限制或验证码冷却 |
| `MAIL_DISABLED` / `MAIL_FAILED` | 503 | 邮件服务未开启或发送失败 |

### 1.2 鉴权方式

```http
Authorization: Bearer <token>
```

- 令牌为服务端可撤销的随机会话令牌，登录/注册后由服务端返回 `token`、`expiresAt` 与 `user`。
- 认证类、用户资料与贴吧审核接口返回 `Cache-Control: no-store`。
- EventSource 先用 Bearer 调用 `POST /api/v1/notifications/stream-ticket`，返回 `{ ticket, expiresIn: 30 }`；随后通过 `?ticket=` 连接实时流。ticket 仅能消费一次，过期、重复消费或原会话注销均返回 401；URL 中的长期 `?token=` 已禁用。

## 二、接口总览

### 2.1 认证与账号安全（`/api/v1/auth`）

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | 公开 | 注册读者账号（支持可选邮箱 + 验证码） |
| `POST` | `/api/v1/auth/login` | 公开 | 账号/昵称/邮箱 + 密码登录 |
| `POST` | `/api/v1/auth/logout` | 需登录 | 退出当前会话 |
| `GET` | `/api/v1/auth/me` | 需登录 | 获取当前登录用户信息 |
| `GET` | `/api/v1/auth/check-handle` | 公开 | 检查登录账号是否可用（`?handle=`） |
| `GET` | `/api/v1/auth/options` | 公开 | 查询邮箱验证是否启用（`mailEnabled`） |
| `POST` | `/api/v1/auth/email-code` | 视用途 | 请求 6 位邮箱验证码（`purpose`: `register` / `bind` / `reset`） |
| `POST` | `/api/v1/auth/bind-email` | 需登录 | 验证并绑定/更换邮箱（更换需当前密码） |
| `POST` | `/api/v1/auth/change-password` | 需登录 | 修改密码（其他设备会话立即失效） |
| `POST` | `/api/v1/auth/reset-password` | 公开 | 通过已验证邮箱重置密码（全部设备下线） |
| `GET` | `/api/v1/auth/sessions` | 需登录 | 查看已登录设备列表 |
| `DELETE` | `/api/v1/auth/sessions/:id` | 需登录 | 下线指定设备 |
| `POST` | `/api/v1/auth/sessions/revoke-all` | 需登录 | 下线除当前设备外的全部会话 |
| `POST` | `/api/v1/auth/demo` | 仅非生产 | 演示账号快捷登录（生产不可用） |

### 2.2 用户与关系（`/api/v1/users`）

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/users` | 公开 | 用户列表与搜索（`q`、`role`、`sort=exp\|followers\|new`） |
| `GET` | `/api/v1/users/:id` | 公开 | 用户主页（含统计、关注状态及允许公开的贴吧认证信息） |
| `PATCH` | `/api/v1/users/me` | 需登录 | 更新昵称、签名、头像、色相、地区等资料 |
| `GET` | `/api/v1/users/:id/stats` | 公开 | 阅读、评论、获赞、粉丝统计 |
| `GET` | `/api/v1/users/:id/followers` | 公开 | 粉丝列表 |
| `GET` | `/api/v1/users/:id/following` | 公开 | 关注列表 |
| `POST` / `DELETE` | `/api/v1/users/:id/follow` | 需登录 | 关注 / 取消关注 |
| `GET` | `/api/v1/users/:id/books` | 公开 | 作者公开作品列表 |
| `GET` | `/api/v1/users/:id/reviews` | 公开 | 用户书评 |
| `GET` | `/api/v1/users/:id/booklists` | 公开 | 用户书单 |
| `GET` | `/api/v1/users/:id/comments` | 公开 | 用户发表的评论 |
| `GET` | `/api/v1/users/:id/activity` | 公开 | 最近活动时间线 |

### 2.3 书库、章节、排行与搜索

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/home` | 公开 | 首页聚合（轮播、推广位、公告、热评、榜单等，内置短缓存） |
| `GET` | `/api/v1/books` | 公开 | 书库筛选与分页（`q`、`category`、`status`、`tags`、`minWords`、`maxWords`、`sort`） |
| `GET` | `/api/v1/books/:id` | 公开 | 作品详情、统计、最新章节与同类推荐 |
| `GET` | `/api/v1/books/:id/chapters` | 公开 | 作品章节目录（`order=asc\|desc`） |
| `GET` | `/api/v1/books/:id/chapters/:index` | 公开 | 按章节序号读取正文（`track=false` 跳过阅读计数） |
| `GET` | `/api/v1/chapters/:id` | 公开 | 按章节 ID 读取正文、前后章导航、段评统计与章节评价 |
| `GET` | `/api/v1/chapters/:id/comments` | 公开 | 章节全部评论（章评 + 段评，供阅读页水合） |
| `GET` / `POST` | `/api/v1/chapters/:id/danmaku` | 读公开 / 写登录 | 读取或发送章节弹幕 |
| `POST` | `/api/v1/chapters/:id/rate` | 需登录 | 章节评价（`good` / `normal` / `bad`） |
| `GET` | `/api/v1/books/:id/reviews` | 公开 | 作品书评列表 |
| `GET` | `/api/v1/books/:id/hot-comments` | 公开 | 作品段评精选 |
| `GET` | `/api/v1/books/:id/similar` | 公开 | 同类作品推荐 |
| `GET` | `/api/v1/books/:id/stats` | 公开 | 作品详细统计 |
| `GET` | `/api/v1/books/:id/booklists` | 公开 | 收录该作品的书单 |
| `GET` | `/api/v1/rankings` | 公开 | 作品排行榜（`type=hot\|rise\|new\|done\|rating\|words`、`category`） |
| `GET` | `/api/v1/categories` | 公开 | 分类列表及各分类作品数 |
| `GET` | `/api/v1/search` | 公开 | 站内综合搜索（`q`、`type`） |
| `GET` | `/api/v1/search/suggest` | 公开 | 搜索联想 |
| `GET` | `/api/v1/search/hot` | 公开 | 热门搜索词 |
| `GET` | `/api/v1/random/book` | 公开 | 随机推荐一本作品 |

### 2.4 评论、书评、书单与举报

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/comments` | 公开 | 评论列表（`targetType=paragraph\|chapter\|review`，`targetId`，`sort=hot\|new`，`flat=1`） |
| `GET` | `/api/v1/comments/paragraph-stats/:chapterId` | 公开 | 章节各段落评论统计与热评 |
| `POST` | `/api/v1/comments` | 需登录 | 发表段评 / 章评 / 回复 |
| `DELETE` | `/api/v1/comments/:id` | 需登录 | 删除自己的评论（管理员可删任意） |
| `POST` | `/api/v1/comments/:id/like` | 需登录 | 点赞 / 取消点赞评论 |
| `GET` / `POST` | `/api/v1/reviews` | 读公开 / 写登录 | 书评列表 / 发表书评 |
| `PATCH` / `DELETE` | `/api/v1/reviews/:id` | 需登录 | 编辑 / 删除书评 |
| `POST` | `/api/v1/reviews/:id/like` | 需登录 | 点赞 / 取消点赞书评 |
| `GET` / `POST` | `/api/v1/booklists` | 读公开 / 写登录 | 主题书单列表 / 创建书单 |
| `GET` / `PATCH` / `DELETE` | `/api/v1/booklists/:id` | 读公开 / 写登录 | 书单详情 / 编辑 / 删除 |
| `POST` | `/api/v1/booklists/:id/like` | 需登录 | 点赞 / 取消点赞书单 |
| `POST` | `/api/v1/booklists/:id/save` | 需登录 | 收藏 / 取消收藏书单 |
| `POST` / `DELETE` | `/api/v1/booklists/:id/books[/:bookId]` | 需登录 | 向书单添加或移除作品 |
| `POST` | `/api/v1/reports` | 需登录 | 提交内容举报 |
| `GET` | `/api/v1/reports/reasons` | 公开 | 获取举报原因选项 |

### 2.5 我的数据与身份认证（`/api/v1/me`，全部需登录）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/me/library` | 聚合拉取书架、阅读历史、阅读进度、书签、笔记与阅读时长 |
| `GET` | `/api/v1/me/library/books` | 书架与历史展示所需的作品摘要 |
| `GET` | `/api/v1/me/interactions` | 聚合拉取当前用户的关注、点赞与书单收藏集合 |
| `GET` | `/api/v1/me/dashboard` | 个人主页概览 |
| `GET` / `POST` / `DELETE` / `PATCH` | `/api/v1/me/shelf[/:bookId]` | 书架列表 / 加入 / 移出 / 置顶（`?pinned=true\|false`） |
| `GET` / `DELETE` | `/api/v1/me/history` | 阅读历史 / 清空历史 |
| `GET` / `PUT` | `/api/v1/me/progress[/:bookId]` | 读取或更新阅读进度（含段落级阅读锚点 `paraIndex` / `paraOffset`） |
| `GET` / `POST` / `DELETE` | `/api/v1/me/bookmarks[/:id]` | 书签增删查 |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/me/notes[/:id]` | 划线笔记增删改查 |
| `POST` / `GET` | `/api/v1/me/reading-log` · `/me/reading-stats` | 上报阅读时长与查看统计 |
| `GET` / `PUT` | `/api/v1/me/settings` | 阅读器与界面偏好同步 |
| `GET` / `POST` | `/api/v1/me/author-application` | 查看或提交认证作者申请 |
| `GET` / `POST` | `/api/v1/me/tieba` | 查看或提交贴吧吧友认证 |
| `PATCH` | `/api/v1/me/tieba/visibility` | 调整贴吧认证资料在个人主页的公开项 |
| `GET` / `POST` | `/api/v1/me/export` · `/me/delete` | 导出个人数据 JSON / 注销账号（需密码） |

### 2.6 创作中心（需登录，发布需作者/管理员权限）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/creator/books` | 我的作品列表（含私密状态） |
| `GET` | `/api/v1/creator/stats` | 创作数据看板 |
| `GET` / `PUT` / `DELETE` | `/api/v1/creator/drafts[/:bookId]` | 章节草稿读取、自动保存与删除 |
| `POST` / `PATCH` / `DELETE` | `/api/v1/books[/:id]` | 创建、编辑（含封面）或软删除作品 |
| `POST` | `/api/v1/books/:id/chapters` | 发布新章节（支持 `requestId` 幂等防重提交，自动通知收藏者） |
| `PATCH` / `DELETE` | `/api/v1/chapters/:id` | 编辑或删除章节 |

### 2.7 通知与实时流（`/api/v1/notifications`，全部需登录）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/notifications` | 通知列表（支持 `type`、`unread=1`） |
| `GET` | `/api/v1/notifications/counts` | 分类未读数 |
| `GET` | `/api/v1/notifications/stream` | SSE 实时通知流（事件：`connected`、`notification`，25s 心跳） |
| `POST` | `/api/v1/notifications/stream-ticket` | Bearer 鉴权，签发 30 秒有效的一次性 ticket；单用户最多 5 条 SSE，进程上限由 `SSE_MAX_CONNECTIONS` 设置 |
| `GET` / `PUT` | `/api/v1/notifications/prefs` | 通知偏好与免打扰时段 |
| `POST` | `/api/v1/notifications/:id/read` · `/read-all` · `/read-batch` | 单条 / 全部 / 批量标为已读 |
| `DELETE` | `/api/v1/notifications/:id` · `/read` | 删除单条或清空已读通知 |

### 2.8 站点、推广位、上传与 SEO

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/site` · `/promos` · `/promo-slots` · `/credits` · `/announcements` | 公开 | 站点信息、推广位、鸣谢与公告 |
| `POST` / `GET` / `DELETE` | `/api/v1/promo-requests` · `/me/promo-requests[/:id]` | 需登录 | 提交、查看或撤回推广位申请 |
| `POST` / `GET` | `/api/v1/uploads` · `/uploads/limits` | 写登录 / 读公开 | 输入 PNG/JPEG/WebP/GIF（<= 4MB），统一输出去 EXIF 的 WebP；multipart `file` + 可选 `purpose=image\|cover\|avatar`，兼容 base64 JSON；封面响应含 `thumbnailUrl` |
| `GET` | `/robots.txt` · `/sitemap.xml` · `/rss.xml` · `/feed.json` | 公开 | 搜索引擎与订阅输出 |
| `GET` | `/og/site.png` · `/og/book/:id.png` · 对应 `.svg` | 公开 | 1200×630 PNG 分享图与兼容 SVG，ETag/304 |
| `GET` | `/sitemap-index.xml` · `/sitemap-:part.xml` | 公开 | 每片最多 10,000 URL，ETag/304 |
| `GET` | `/api/metrics[?format=prom]` | 运维鉴权 | JSON / Prometheus 指标，`x-metrics-token` 校验，两种格式均 no-store |
| `GET` | `/seo/meta` · `/seo/render` · `/seo/health` | 公开 | SEO 元数据与爬虫渲染兜底 |

### 2.9 管理后台（`/api/v1/admin`，需 `admin` 权限）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/admin/overview` | 站内统计与待审核概览 |
| `GET` / `PATCH` | `/api/v1/admin/author-applications[/:id]` | 查看与审核认证作者申请 |
| `GET` / `PATCH` | `/api/v1/admin/tieba-applications[/:id]` | 查看与审核贴吧吧友认证 |
| `GET` / `PATCH` | `/api/v1/admin/users[/:id]` | 用户搜索、角色/状态/经验调整 |
| `GET` / `POST` | `/api/v1/admin/users/:id/sessions` · `/revoke-sessions` | 查看会话与强制下线 |
| `GET` / `PATCH` | `/api/v1/admin/content[/:type/:id]` | 评论/书评/动态隐藏、恢复与删除 |
| `GET` / `PATCH` | `/api/v1/admin/reports[/:id]` | 举报处理与回执通知 |
| `GET` / `PATCH` | `/api/v1/admin/promo-requests[/:id]` | 推广位申请审批 |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/admin/announcements[/:id]` · `/promos[/:id]` | 公告与推广位管理 |
| `POST` | `/api/v1/admin/broadcast` | 按角色发送系统广播 |
| `GET` | `/api/v1/admin/audit-logs` · `/search-logs` · `/schema` | 审计日志、搜索热词与数据库完整性状态 |
| `POST` | `/api/v1/admin/maintenance/recount` · `/cleanup` | 重算统计计数与清理过期数据 |

## 三、前端服务层对接对照

前端通过 `src/lib/api.ts` 统一封装 `fetch`、超时控制、Bearer 注入、401 会话清理与 `ApiError` 解析，各 Zustand 服务已对接如下接口：

| 前端模块 | 对应后端接口 |
| --- | --- |
| `app/root.tsx` + `user.service.ts` | `POST /auth/login`、`POST /auth/register`、`POST /auth/logout`、`GET /auth/me`、`PATCH /users/me` |
| `book.service.ts` | `GET /me/library`、`POST/DELETE/PATCH /me/shelf/:bookId`、`DELETE /me/history`、`POST/PATCH /books`、`POST /books/:id/chapters` |
| `reader.service.ts` + `use-reading-position.ts` | `PUT /me/progress/:bookId`、`POST/DELETE /me/bookmarks`、`POST/DELETE /me/notes`、`POST /chapters/:id/danmaku`、`POST /chapters/:id/rate`、`POST /me/reading-log` |
| `social.service.ts` | `GET /me/interactions`、`POST /users/:id/follow`、`POST/DELETE /comments`、`POST /comments/:id/like`、`POST/DELETE /reviews`、`POST /reviews/:id/like`、`POST /booklists`、`POST /booklists/:id/like\|save` |
| `notification.service.ts` | `GET /notifications`、`GET/PUT /notifications/prefs`、`POST /notifications/:id/read`、`POST /notifications/read-all`、`DELETE /notifications/:id\|read` |
| `AccountSecurity.tsx` / `AuthorApplications.tsx` / `TiebaVerification.tsx` | `/auth/email-code`、`/auth/bind-email`、`/auth/change-password`、`/auth/reset-password`、`/me/author-application`、`/me/tieba*`、`/admin/*-applications*` |
