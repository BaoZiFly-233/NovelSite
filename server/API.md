# API 接入文档

Base URL：`http://localhost:8787`

所有业务接口前缀 `/api/v1`；运维与文档接口在 `/api` 下。

- 人类可读文档：`GET /api/docs`
- OpenAPI 3.1：`GET /api/openapi.json`
- 健康检查：`GET /api/health`

## 1. 响应格式

成功：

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

`meta` 仅分页接口返回。

错误：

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

常见 `code`：

| code | HTTP | 说明 |
| --- | --- | --- |
| `UNAUTHORIZED` | 401 | 缺少 / 失效令牌 |
| `FORBIDDEN` | 403 | 无权限 |
| `NOT_FOUND` | 404 | 资源不存在 |
| `RATE_LIMITED` | 429 | 触发限流 |
| `INVALID_CREDENTIALS` | 401 | 账号或密码错误 |
| `LEVEL_TOO_LOW` | 403 | 等级不足（评论 LV1、发动态 LV2） |
| `VALIDATION_ERROR` / `INVALID_*` | 400 | 参数错误 |
| `CONFLICT` / `*_TAKEN` | 409 | 冲突 |

每个响应带 `x-request-id`，服务端日志使用同一 ID，便于排查。

## 2. 鉴权

```http
Authorization: Bearer <token>
```

获取令牌：

```bash
curl -s -X POST http://localhost:8787/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"login":"banzhan","password":"demo1234"}'
```

返回：

```json
{
  "data": {
    "token": "…",
    "expiresAt": "2027-01-10T12:00:00.000Z",
    "user": { "id": "u_me", "name": "半盏清茶", "role": "reader", "exp": 1492, "level": 2 }
  }
}
```

- 令牌是服务端可撤销的随机会话令牌；数据库只存 SHA-256。
- `POST /auth/logout` 撤销当前会话。
- `GET /auth/sessions` 查看设备；`DELETE /auth/sessions/:id` 下线指定设备。
- SSE 无法设置 Header，使用 `?token=<token>`。

演示快捷登录（生产用 `ALLOW_DEMO_LOGIN=false` 关闭）：

```bash
curl -s -X POST http://localhost:8787/api/v1/auth/demo \
  -H 'content-type: application/json' \
  -d '{"handle":"banzhan"}'
```

## 3. 分页 / 排序 / 筛选

```
?page=1&pageSize=20
```

- `page` 从 1 开始，`pageSize` 最大 100。
- 兼容 `limit` 作为 `pageSize`。
- 书库排序：`hot | new | votes | rating | words | updated`。
- 评论排序：`hot | new`。
- 动态排序：`hot | new`。
- 书单排序：`hot | new | saves`。

## 4. 接口目录

### 认证

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/auth/register` | 注册并返回令牌 |
| POST | `/api/v1/auth/login` | 登录 |
| POST | `/api/v1/auth/logout` | 退出当前会话 |
| GET | `/api/v1/auth/me` | 当前用户（含资料、经验、等级） |
| POST | `/api/v1/auth/change-password` | 修改密码 |
| GET | `/api/v1/auth/sessions` | 登录设备 |
| DELETE | `/api/v1/auth/sessions/:id` | 下线指定设备 |
| POST | `/api/v1/auth/sessions/revoke-all` | 下线其它设备 |
| GET | `/api/v1/auth/check-handle` | 用户名可用性 |
| POST | `/api/v1/auth/demo` | 演示账号快捷登录 |

### 用户

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/users` | 用户列表（`q`、`role`、`sort`） |
| GET | `/api/v1/users/:id` | 用户主页（含统计、关注状态） |
| PATCH | `/api/v1/users/me` | 更新昵称 / 签名 / 色相 / 邮箱 |
| GET | `/api/v1/users/:id/stats` | 阅读、评论、获赞、粉丝统计 |
| GET | `/api/v1/users/:id/followers` | 粉丝 |
| GET | `/api/v1/users/:id/following` | 关注 |
| POST / DELETE | `/api/v1/users/:id/follow` | 关注 / 取关 |
| GET | `/api/v1/users/:id/books` | 作者作品 |
| GET | `/api/v1/users/:id/posts` | 用户动态 |
| GET | `/api/v1/users/:id/reviews` | 用户书评 |
| GET | `/api/v1/users/:id/booklists` | 用户书单 |
| GET | `/api/v1/users/:id/activity` | 最近活动时间线 |

### 书库 / 章节 / 排行 / 搜索

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/books` | 书库：`q`、`category`、`status`、`tags`、`featured`、`minWords`、`maxWords`、`sort` |
| GET | `/api/v1/books/:id` | 详情 + 统计 + 关联推荐 + 最近章节 |
| GET | `/api/v1/books/:id/chapters` | 目录（`order=asc/desc`） |
| GET | `/api/v1/books/:id/chapters/:index` | 按序号读章节 |
| GET | `/api/v1/chapters/:id` | 章节正文（记录历史 / 进度 / 阅读经验） |
| GET | `/api/v1/books/:id/reviews` | 书评 |
| GET | `/api/v1/books/:id/hot-comments` | 段评精选 |
| GET | `/api/v1/books/:id/similar` | 同类推荐 |
| GET | `/api/v1/books/:id/stats` | 作品数据 |
| GET | `/api/v1/books/:id/booklists` | 收录该书单 |
| POST | `/api/v1/books/:id/vote` | 投推荐票（按等级配额） |
| POST | `/api/v1/books/:id/like` | 赞赏 / 取消 |
| POST | `/api/v1/books/:id/urge` | 催更（每日 3 次） |
| GET | `/api/v1/chapters/:id/danmaku` | 弹幕 |
| POST | `/api/v1/chapters/:id/danmaku` | 发弹幕 |
| POST | `/api/v1/chapters/:id/rate` | 章节评价：`good/normal/bad` |
| GET | `/api/v1/rankings` | 榜单：`hot/rise/new/done/votes/likes/views` |
| GET | `/api/v1/rankings/users` | 经验榜 |
| GET | `/api/v1/categories` | 分类及作品数 |
| GET | `/api/v1/search` | 搜索：`q`、`type=books/posts/users/topics/all` |
| GET | `/api/v1/search/suggest` | 联想 |
| GET | `/api/v1/search/hot` | 热词 |
| GET | `/api/v1/home` | 首页聚合（缓存 10s） |
| GET | `/api/v1/random/book` | 随机一本书 |

### 评论（段评 / 章评 / 动态评论 / 书评回复）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/comments?targetType=&targetId=` | 默认两级树；`flat=1` 返回平铺 |
| GET | `/api/v1/comments/paragraph-stats/:chapterId` | 各段落评论数与热评 |
| POST | `/api/v1/comments` | 发表评论 / 回复 |
| DELETE | `/api/v1/comments/:id` | 删除自己的评论（版主可删任意） |
| POST | `/api/v1/comments/:id/like` | 点赞 / 取消 |

评论目标：

- `paragraph`：`targetId = ${chapterId}:${paraIndex}`，也可传 `chapterId` + `paraIndex`
- `chapter`：`targetId = chapterId`
- `post`：`targetId = postId`
- `review`：`targetId = reviewId`

创建段评：

```bash
curl -s -X POST http://localhost:8787/api/v1/comments \
  -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"targetType":"paragraph","chapterId":"b1-c1","paraIndex":3,"content":"这里有伏笔。"}'
```

### 动态 / 书评 / 书单 / 话题 / 举报

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/v1/posts` | 动态流 / 发动态（LV2） |
| GET / PATCH / DELETE | `/api/v1/posts/:id` | 详情 / 编辑 / 删除 |
| GET | `/api/v1/posts/:id/comments` | 动态评论 |
| POST | `/api/v1/posts/:id/like` | 点赞 |
| POST | `/api/v1/posts/:id/repost` | 转发 |
| GET / POST | `/api/v1/reviews` | 书评列表 / 发表 |
| PATCH / DELETE | `/api/v1/reviews/:id` | 编辑 / 删除 |
| POST | `/api/v1/reviews/:id/like` | 点赞 |
| GET / POST | `/api/v1/booklists` | 书单广场 / 创建 |
| GET / PATCH / DELETE | `/api/v1/booklists/:id` | 详情 / 编辑 / 删除 |
| POST | `/api/v1/booklists/:id/like` | 点赞 |
| POST | `/api/v1/booklists/:id/save` | 收藏 |
| POST | `/api/v1/booklists/:id/books` | 添加作品 `{ bookId }` |
| DELETE | `/api/v1/booklists/:id/books/:bookId` | 移除作品 |
| GET | `/api/v1/topics` | 话题 |
| GET | `/api/v1/topics/:name` | 话题详情 + 最新动态 |
| POST | `/api/v1/reports` | 举报 `{ targetType, targetId, reason, detail }` |
| GET | `/api/v1/reports/reasons` | 举报原因选项 |

### 我的（需登录）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/me/dashboard` | 个人主页概览 |
| GET | `/api/v1/me/shelf` | 书架 |
| POST / DELETE | `/api/v1/me/shelf/:bookId` | 加入 / 移出 |
| PATCH | `/api/v1/me/shelf/:bookId?pinned=1` | 置顶（最多 8 本） |
| GET / DELETE | `/api/v1/me/history` | 历史 / 清空 |
| GET | `/api/v1/me/progress` | 全部进度 |
| GET / PUT | `/api/v1/me/progress/:bookId` | 单本进度 |
| GET / POST | `/api/v1/me/bookmarks` | 书签 |
| DELETE | `/api/v1/me/bookmarks/:id` | 删除书签 |
| GET / POST | `/api/v1/me/notes` | 笔记 |
| PATCH / DELETE | `/api/v1/me/notes/:id` | 编辑 / 删除笔记 |
| POST | `/api/v1/me/reading-log` | 上报阅读分钟数 |
| GET | `/api/v1/me/reading-stats?days=30` | 阅读统计 / 连续天数 |
| GET / PUT | `/api/v1/me/settings` | 阅读器 / 界面设置 |
| GET | `/api/v1/me/level` | 等级、经验、每日/成长任务、经验明细 |
| GET | `/api/v1/me/tasks` | 任务列表 |
| POST | `/api/v1/me/checkin` | 签到 |
| GET | `/api/v1/me/vote-quota` | 今日推荐票额度 |
| GET | `/api/v1/me/votes` | 今日已投票 |
| GET | `/api/v1/me/urges` | 今日催更 |
| GET | `/api/v1/me/checkins` | 签到记录 |
| GET | `/api/v1/me/export` | 导出个人数据 JSON |
| POST | `/api/v1/me/delete` | 注销（需要密码） |

### 通知

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/notifications` | 列表：`type`、`unread=1` |
| GET | `/api/v1/notifications/counts` | 分类未读数 |
| GET | `/api/v1/notifications/stream` | SSE |
| GET / PUT | `/api/v1/notifications/prefs` | 偏好 / 免打扰 / 邮件摘要 |
| POST | `/api/v1/notifications/:id/read` | 单条已读 |
| POST | `/api/v1/notifications/read-all` | 全部已读（可按 `type`） |
| POST | `/api/v1/notifications/read-batch` | 批量已读 |
| DELETE | `/api/v1/notifications/read` | 清空已读 |
| DELETE | `/api/v1/notifications/:id` | 删除 |
| POST | `/api/v1/notifications/simulate` | 模拟互动（演示） |

### 创作中心

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/creator/books` | 我的作品（含私密 / 已删除） |
| GET | `/api/v1/creator/stats` | 数据看板 |
| GET | `/api/v1/creator/drafts` | 草稿列表 |
| GET / PUT / DELETE | `/api/v1/creator/drafts/:bookId` | 读取 / 自动保存 / 删除草稿 |
| POST | `/api/v1/books` | 创建作品 |
| PATCH / DELETE | `/api/v1/books/:id` | 编辑 / 软删除 |
| POST | `/api/v1/books/:id/chapters` | 发布章节（自动清草稿、通知收藏者） |
| PATCH / DELETE | `/api/v1/chapters/:id` | 编辑 / 删除章节 |

### 推广位 / 站点

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/site` | 站点信息、分类、公告、推广位说明、统计 |
| GET | `/api/v1/promos` | 推广位（`position`） |
| GET | `/api/v1/promo-slots` | 可申请推广位 |
| GET | `/api/v1/credits` | 共建者鸣谢 |
| GET | `/api/v1/announcements` | 公告 |
| POST | `/api/v1/promo-requests` | 提交申请 |
| GET | `/api/v1/me/promo-requests` | 我的申请 |
| GET | `/api/v1/me/promo-requests/:id` | 申请详情 |
| DELETE | `/api/v1/me/promo-requests/:id` | 撤回待审申请 |

### 上传

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/uploads` | `{ mimeType, data(base64) }`，≤4MB |
| GET | `/api/v1/uploads/limits` | 限制说明 |

返回 `{ url: "/uploads/…" }`，静态文件由同一服务提供。

### SEO / 订阅

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/robots.txt` | robots |
| GET | `/sitemap.xml` | 全站 sitemap |
| GET | `/rss.xml` | RSS 2.0 |
| GET | `/feed.json` | JSON Feed 1.1 |
| GET | `/seo/meta?path=/book/b1` | 路由 SEO 元数据 |
| GET | `/seo/render?path=/book/b1` | 爬虫完整 HTML |
| GET | `/og/site.svg` | 站点分享图 |
| GET | `/og/book/:id.svg` | 作品分享图 |

`/seo/render` 返回完整 HTML，包含 `<title>`、description、canonical、Open Graph、Twitter Card、schema.org JSON-LD 与正文。Nginx 动态渲染示例见 `deploy/nginx.conf.example`。

### 管理后台（`admin` / `editor`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/admin/overview` | 概览 / 待处理 |
| GET | `/api/v1/admin/users` | 用户管理 |
| PATCH | `/api/v1/admin/users/:id` | 角色 / 状态 / 经验 / 昵称 |
| GET | `/api/v1/admin/users/:id/sessions` | 设备 |
| POST | `/api/v1/admin/users/:id/revoke-sessions` | 强制下线 |
| GET | `/api/v1/admin/content?type=comments\|posts\|reviews` | 内容审核 |
| PATCH | `/api/v1/admin/content/:type/:id` | `{ action: hide/restore/delete, reason }` |
| GET / PATCH | `/api/v1/admin/reports[/:id]` | 举报处理 |
| GET / PATCH | `/api/v1/admin/promo-requests[/:id]` | 推广位审批 |
| GET / POST / PATCH / DELETE | `/api/v1/admin/announcements[/:id]` | 公告 |
| GET / POST / PATCH / DELETE | `/api/v1/admin/promos[/:id]` | 推广位 |
| POST | `/api/v1/admin/broadcast` | 按角色广播 |
| GET | `/api/v1/admin/audit-logs` | 审计日志 |
| GET | `/api/v1/admin/search-logs` | 搜索热词 |
| POST | `/api/v1/admin/maintenance/recount?full=1` | 重算结构计数；`full=1` 重建互动计数 |
| POST | `/api/v1/admin/maintenance/cleanup` | 清理过期数据 |
| GET | `/api/v1/admin/schema` | 表列表 + 完整性 |

## 5. 关键示例

### 首页

```bash
curl -s http://localhost:8787/api/v1/home
```

返回 `hero`、`promos`、`announcements`、`stats`、`featured`、`fresh`、`updated`、`done`、`rankings`、`hotComments`、`posts`、`categories`。

### 阅读章节

```bash
curl -s http://localhost:8787/api/v1/chapters/b1-c1 \
  -H "authorization: Bearer $TOKEN"
```

```json
{
  "data": {
    "chapter": {
      "id": "b1-c1",
      "index": 0,
      "title": "第一章 山中一日",
      "paragraphs": ["…"],
      "wordCount": 1832
    },
    "navigation": { "prev": null, "next": { "id": "b1-c2", "title": "第二章 铜铃吞月" }, "total": 142 },
    "stats": {
      "paragraphComments": [{ "index": 3, "count": 6 }],
      "chapterComments": 14,
      "danmaku": 21
    },
    "rating": { "good": 0, "normal": 0, "bad": 0, "mine": null },
    "progress": { "chapterIndex": 0, "percent": 0 }
  }
}
```

### 书架

```bash
curl -s -X POST http://localhost:8787/api/v1/me/shelf/b1 \
  -H "authorization: Bearer $TOKEN"
# { "data": { "inShelf": true } }
```

### 签到 / 等级

```bash
curl -s -X POST http://localhost:8787/api/v1/me/checkin \
  -H "authorization: Bearer $TOKEN"
# { "data": { "ok": true, "reward": 10, "streak": 7, "exp": 1502 } }

curl -s http://localhost:8787/api/v1/me/level \
  -H "authorization: Bearer $TOKEN"
```

### 通知 SSE

```js
const es = new EventSource(`http://localhost:8787/api/v1/notifications/stream?token=${token}`)
es.addEventListener('notification', (e) => {
  const n = JSON.parse(e.data)
  console.log(n.type, n.title, n.link)
})
```

## 6. 前端接入对照

现有前端 service → 后端接口：

| 前端 service / 动作 | 后端接口 |
| --- | --- |
| `user.service.ts` `login/register/logout` | `/auth/login`、`/auth/register`、`/auth/logout` |
| `useCurrentUser` / `useUser` | `GET /auth/me`、`GET /users/:id` |
| `updateProfile` | `PATCH /users/me` |
| `toggleFollow` | `POST /users/:id/follow` |
| `book.service.ts` `useBooks/searchBooks/rankBooks` | `GET /books`、`GET /search`、`GET /rankings` |
| `useBook/relatedBooks` | `GET /books/:id`、`GET /books/:id/similar` |
| `useChapters/useChapter` | `GET /books/:id/chapters`、`GET /chapters/:id` |
| `toggleShelf/recordHistory` | `POST /me/shelf/:id`、`GET/PUT /me/progress`、`GET /me/history` |
| `vote/toggleLike/urge` | `POST /books/:id/vote`、`/like`、`/urge` |
| `createBook/publishChapter/saveDraft` | `POST /books`、`POST /books/:id/chapters`、`PUT /creator/drafts/:id` |
| `social.service.ts` `toggleLikePost/createPost/repost` | `POST /posts`、`/posts/:id/like`、`/posts/:id/repost` |
| `addComment/deleteComment/toggleLikeComment` | `GET/POST /comments`、`DELETE /comments/:id`、`POST /comments/:id/like` |
| `addReview/toggleLikeReview` | `POST /reviews`、`POST /reviews/:id/like` |
| `createBookList/toggleLikeList/toggleSaveList` | `POST /booklists`、`/like`、`/save` |
| `reader.service.ts` 设置 / 进度 / 书签 / 笔记 / 弹幕 / 时长 | `/me/settings`、`/me/progress`、`/me/bookmarks`、`/me/notes`、`/chapters/:id/danmaku`、`/me/reading-log` |
| `level.service.ts` `checkIn/addExp/任务` | `/me/checkin`、`/me/level`、`/me/tasks` |
| `notification.service.ts` 列表 / 已读 / 偏好 / 模拟 | `/notifications*`、`/notifications/prefs`、`/notifications/simulate` |
| `ui.service.ts` 主题 / 搜索历史 | 主题可留在本地；搜索历史可用 `/search/hot` + 本地 |

接入建议：

1. 新增 `src/lib/api.ts` 封装 `fetch`、令牌注入、错误码 -> toast。
2. 登录成功后把 token 写入 `localStorage`，启动时 `GET /auth/me` 校验。
3. 保留 zustand 作为缓存层，把 service 方法改为异步接口调用；页面组件不用动。
4. 段评使用 `/comments?targetType=paragraph&targetId=chapterId:index` 与 `/comments/paragraph-stats/:chapterId`。
5. SSE 在 `AppShell` 挂载 EventSource，收到 `notification` 后刷新未读计数。
6. 阅读页每 30 秒 `POST /me/reading-log` 与 `PUT /me/progress/:bookId`，避免一次性写入。

## 7. 集成检查清单

- [ ] 修改 `DEMO_PASSWORD`，关闭 `ALLOW_DEMO_LOGIN`
- [ ] 配置 `CORS_ORIGINS` 为真实前端域名
- [ ] 设置 `METRICS_TOKEN`，仅内网访问 `/api/metrics`
- [ ] 反向代理关闭 SSE 缓冲
- [ ] 定时备份 `server/data/backups/`
- [ ] 日志接入采集（JSON 行）
- [ ] 监控 `/api/health`、`/api/ready`、5xx 比例、P99
