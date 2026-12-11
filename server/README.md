# ML 据点后端

面向「有男不玩ML · 原创作品据点」的独立后端，生产可用、零第三方运行时依赖：

- **Node 24 原生 TypeScript**：直接运行 `.ts`，不需要 tsx / ts-node / 构建步骤
- **SQLite（`node:sqlite`）**：WAL、外键、事务、索引、完整性检查
- **REST API v1**：153 个路由，覆盖认证、书库、章节、段评、动态、书评、书单、等级、通知、创作、推广位、审核后台
- **SSE 实时通知**、图片上传、审计日志、运行指标、备份恢复、Docker 部署
- **SEO**：sitemap / robots / RSS / JSON Feed / JSON-LD / 动态 meta / 爬虫完整 HTML / 动态 OG 图
- 演示内容从现有前端 `src/data` 读取，前端代码不改

## 快速开始

```bash
pnpm install
pnpm server:seed     # 灌入演示数据（约 13 秒）

# 终端 A：API
pnpm server          # http://localhost:8787

# 终端 B：React Router SSR
pnpm dev             # http://localhost:5173
pnpm build && pnpm start  # 生产 SSR http://localhost:3000

# 检查
pnpm typecheck
pnpm test:ssr
pnpm test:browser   # 需要本机 ego lite；不下载 Chromium
pnpm server:typecheck
pnpm server:test
```

启动后：

| 地址 | 说明 |
| --- | --- |
| `http://localhost:8787/api/docs` | 人类可读 API 文档 |
| `http://localhost:8787/api/openapi.json` | OpenAPI 3.1 |
| `http://localhost:8787/api/health` | 健康检查 |
| `http://localhost:8787/api/ready` | 数据就绪检查 |
| `http://localhost:8787/api/metrics` | 运行指标（生产需 `METRICS_TOKEN`） |

演示账号（密码均为 `demo1234`）：

| 账号 | 角色 | 用途 |
| --- | --- | --- |
| `banzhan` / `u_me` | 读者 | 默认个人数据（书架、历史、笔记、等级） |
| `admin` / `u_admin` | 管理员 | 后台审核、推广位、广播、审计 |
| `qingya` / `u_a1` | 作者 | 作者视角、作品管理 |

登录示例：

```bash
curl -s -X POST http://localhost:8787/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"login":"banzhan","password":"demo1234"}'
```

## 目录

```
server/
├─ seed-loader.mjs          # Node 原生 loader：解析前端 @/ 别名 + cn 桩
├─ tsconfig.json            # 后端严格类型检查
├─ .env.example             # 环境变量说明
├─ scripts/backup.ts        # 备份 / 恢复 / 清理
├─ test/api.test.ts         # 17 组端到端集成测试
└─ src/
   ├─ index.ts              # HTTP 服务、优雅退出、自动灌数、后台任务
   ├─ config.ts             # 环境配置
   ├─ types.ts              # 内部实体类型
   ├─ db/
   │  ├─ schema.ts          # 全部表结构 / 索引
   │  └─ client.ts          # 查询、事务、JSON 辅助
   ├─ lib/
   │  ├─ http.ts            # 路由、CORS、限流、错误、静态文件
   │  ├─ auth.ts            # scrypt 密码、会话、权限
   │  ├─ audit.ts           # 审计日志
   │  ├─ cache.ts           # TTL 缓存（首页聚合）
   │  ├─ jobs.ts            # 过期会话清理、热度刷新
   │  ├─ logger.ts          # 结构化日志
   │  ├─ metrics.ts         # 请求量 / 状态码 / P50 P90 P99
   │  ├─ params.ts          # 参数解析
   │  ├─ sse.ts             # 实时通知广播
   │  └─ utils.ts           # 时间 / 分页 / 序列化
   ├─ routes/
   │  ├─ index.ts           # 路由总装
   │  ├─ auth.routes.ts
   │  ├─ users.routes.ts
   │  ├─ catalog.routes.ts  # 书 / 章节 / 排行 / 搜索 / 创作
   │  ├─ social.routes.ts   # 评论 / 动态 / 书评 / 书单 / 话题 / 举报
   │  ├─ me.routes.ts       # 书架 / 历史 / 进度 / 书签 / 笔记 / 等级
   │  ├─ notifications.routes.ts
   │  ├─ admin.routes.ts
   │  └─ misc.routes.ts     # 站点、推广位、上传、健康、文档
   ├─ services/
   │  ├─ auth.service.ts
   │  ├─ user.service.ts
   │  ├─ catalog.service.ts
   │  ├─ social.service.ts
   │  ├─ creator.service.ts
   │  ├─ me.service.ts
   │  ├─ level.service.ts
   │  ├─ notification.service.ts
   │  ├─ promo.service.ts
   │  └─ admin.service.ts
   └─ seed/
      ├─ seed.ts            # 演示数据灌入
      └─ cn-stub.ts
```

## 演示数据规模

| 数据 | 数量 |
| --- | --- |
| 用户 | 27（读者 / 作者 / 编辑 / 志愿者 / 管理员） |
| 作品 | 32 |
| 章节 | 3,497 |
| 段落 | 44,112 |
| 段评 / 章评 / 动态评论 | 71,196 |
| 弹幕 | 64,646 |
| 动态 / 书评 / 书单 | 13 / 12 / 6 |
| 推广位 / 公告 / 话题 | 10 / 4 / 8 |

全部为虚构演示内容。`SEED_COMMENT_SCOPE=first` 可把段评压缩到每本书第一章，种子时间约 5 秒；默认 `all` 约 13 秒。

## 环境变量

复制 `server/.env.example` 到 `.env`（或直接导出环境变量）：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DB_FILE` | `server/data/novelsite.db` | SQLite 文件 |
| `UPLOAD_DIR` | `server/data/uploads` | 图片上传目录 |
| `CORS_ORIGINS` | `http://localhost:5173,...` | 逗号分隔；`*` 允许全部 |
| `PUBLIC_SITE_URL` | `http://localhost:5173` | 对外站点地址，用于 canonical / sitemap / RSS |
| `PUBLIC_API_URL` | `http://localhost:8787` | 对外 API 地址，用于 OG 图 / RSS 自引用 |
| `SEO_ENABLED` | `true` | 关闭 `/seo/*` 输出 |
| `SESSION_DAYS` | `30` | 会话有效期 |
| `DEMO_PASSWORD` | `demo1234` | 演示账号密码 |
| `AUTO_SEED` | `true` | 空库自动灌数 |
| `ALLOW_DEMO_LOGIN` | `false` | `/auth/demo` 快捷调试；生产保持关闭 |
| `ALLOW_DEMO_NOTIFICATIONS` | `true` | `/notifications/simulate` |
| `BODY_LIMIT` | `8MB` | JSON 请求体上限 |
| `RATE_LIMIT_WINDOW_MS` | `60000` | 限流窗口 |
| `RATE_LIMIT_MAX` | `240` | 每窗口每 IP 请求数 |
| `METRICS_TOKEN` | 空 | 生产环境 `/api/metrics` 必填 |
| `DISABLE_JOBS` | `false` | 关闭后台维护任务 |
| `SEED_COMMENT_SCOPE` | `all` | `all` / `first` |
| `LOG_LEVEL` | dev `debug` / prod `info` | 日志级别 |

## 鉴权与安全

- 密码：`scrypt` + 随机盐，`timingSafeEqual` 校验。
- 会话：32 字节随机令牌，数据库只存 SHA-256 哈希；支持多设备、单设备下线、全部下线、管理员强制下线。
- 权限层级：`reader` / `author` / `editor` / `admin`；敏感操作要求 `admin` 或 `editor`。
- 所有 SQL 使用参数化查询；上传路径做前缀校验，防目录穿越。
- 请求体大小限制、按 IP 读写分离限流、CORS 白名单、`nosniff` / `no-referrer` 安全头。
- 审核、封禁、广播、内容处置、推广位审批全部写审计日志。
- 生产环境请务必修改 `DEMO_PASSWORD`、关闭 `ALLOW_DEMO_LOGIN`，并设置 `METRICS_TOKEN`。

## 后台能力

- 概览：用户 / 内容 / 互动统计，DAU、待处理举报、待审推广位。
- 用户：搜索、角色与状态调整、经验调整、查看与强制下线会话。
- 内容：评论 / 动态 / 书评审核，隐藏、恢复、删除（自动通知作者）。
- 举报：处理、驳回、复核中，回执通知举报人。
- 推广位：审批申请；通过后自动生成站内推广位。
- 公告 / 推广位：增删改查、启停、排序、时间窗。
- 广播：按角色群发系统通知。
- 运维：重算结构计数与字数（`?full=1` 才会以互动明细重建点赞 / 推荐票 / 收藏 / 关注）、清理过期会话 / 搜索日志、数据库完整性检查。

## SEO

后端已提供完整的 SEO 输出层，前端代码仍未改动：

| 地址 | 内容 |
| --- | --- |
| `/robots.txt` | 允许索引、屏蔽私人页面、声明 sitemap |
| `/sitemap.xml` | 首页 / 书库 / 排行 / 社区 / 推广 + 32 部作品 + 3,497 章 + 作者页，约 3,546 条 URL |
| `/rss.xml` | RSS 2.0 最近 30 章 |
| `/feed.json` | JSON Feed 1.1 |
| `/seo/meta?path=/book/b1` | 路由对应的 title / description / canonical / robots / JSON-LD（调试用） |
| `/seo/render?path=/book/b1` | 给爬虫的**完整 HTML**（书名、简介、目录、书评、正文段落、内链） |
| `/og/site.svg` | 站点社交分享图 |
| `/og/book/:id.svg` | 按作品色相动态生成的分享图 |

### 前端 SSR 与后端兜底

前端已经迁移到 **React Router 7 Framework Mode + SSR**：`/`、`/browse`、`/book/:id`、`/read/:bookId/:chapterId`、`/ranking`、`/community`、`/u/:id` 等页面都会在服务端输出完整 HTML 与 meta。

后端 `/seo/render`、`/sitemap.xml`、`/robots.txt`、`/rss.xml`、`/feed.json`、`/og/*.svg` 继续保留，用于：

- 旧部署 / 静态托管时的爬虫兜底
- sitemap、RSS、分享图等非页面资源
- `?path=` 形式的独立渲染调试

生产环境建议直接用 `web` SSR 服务处理页面，Nginx 配置见 [`deploy/nginx.conf.example`](../deploy/nginx.conf.example) 和 [`deploy/nginx.docker.conf`](../deploy/nginx.docker.conf)。

- 生产环境必须设置 `PUBLIC_SITE_URL` 为真实前端域名、`PUBLIC_API_URL` 为真实 API 域名。
- `og:image` 当前使用动态 SVG；微信 / Twitter 等平台对 SVG 支持有限，正式运营建议把书籍封面换成 PNG / WebP，并在 `books.cover_url` 填真实图片地址（会优先使用）。
- SSR 已完成；后续可继续做 SSG/ISR（热门书页预生成）、图片 CDN 与真实封面 PNG/WebP。

## 实时通知（SSE）

```js
const es = new EventSource(`${API}/api/v1/notifications/stream?token=${token}`)
es.addEventListener('notification', (e) => {
  const notification = JSON.parse(e.data)
  // 更新未读角标 / toast
})
```

事件名：`connected`（连接成功）、`notification`（新通知）。服务端每 25 秒发送心跳注释。

## 数据库与备份

```bash
pnpm server:backup                    # VACUUM INTO 一致性快照
pnpm server:backup --list             # 查看备份
pnpm server:backup --prune 14         # 只保留最近 14 天
pnpm server:backup --restore <file>   # 恢复（会先保留当前库副本）
```

备份默认位于 `server/data/backups/`（可用 `BACKUP_DIR` 覆盖）。SQLite 已开启 WAL，建议同时在系统层定期复制备份目录。

## 部署

### Docker Compose

```bash
cp .env.example .env
# 修改 .env：DEMO_PASSWORD / METRICS_TOKEN / ALLOW_DEMO_LOGIN=false / CORS_ORIGINS
docker compose up -d --build
docker compose logs -f api web nginx
```

Compose 会启动三个容器：`api`（8787）、`web`（SSR，3000）、`nginx`（8080）。数据保存在命名卷 `ml-data`。

- 对外入口：<http://localhost:8080>
- SSR 服务：`web:3000`
- API / 上传 / sitemap / RSS / OG：`nginx` 转发到 `api:8787`

### 裸机 / systemd

```bash
git clone <repo> /opt/ml-jvdi
cd /opt/ml-jvdi
pnpm install
pnpm server:seed
pnpm build

# 终端 A：API
NODE_ENV=production PORT=8787 node --import ./server/seed-loader.mjs ./server/src/index.ts

# 终端 B：SSR
NODE_ENV=production PORT=3000 API_URL=http://127.0.0.1:8787 pnpm start
```

建议前面放 Nginx / Caddy 终结 TLS，并将 `/api/v1/notifications/stream` 设为 `proxy_buffering off`。完整配置见 [`deploy/nginx.conf.example`](../deploy/nginx.conf.example)。

### 健康检查

```bash
curl -fsS http://127.0.0.1:8787/api/health
curl -fsS http://127.0.0.1:8787/api/ready
curl -fsS -H "x-metrics-token: $METRICS_TOKEN" http://127.0.0.1:8787/api/metrics
```

## 测试

`server/test/api.test.ts` 会：

1. 在临时目录创建独立 SQLite；
2. 以 `SEED_COMMENT_SCOPE=first` 灌入数据；
3. 启动真实 HTTP 服务；
4. 覆盖 17 组场景：健康检查、书库、章节、搜索、登录、评论、书架、书签、笔记、动态、书评、书单、创作、通知、权限、推广位、OpenAPI、404、SEO（sitemap / RSS / 动态 HTML / OG）。

```bash
pnpm server:test
pnpm test:ssr     # 构建后启动 SSR 产物，检查首页 / 书库 / 书籍 / 章节 / 社区 HTML

# 真浏览器测试：需要先启动 API + dev server，并安装 ego lite
pnpm dev
pnpm test:browser
```

## 已知取舍 / 后续可扩展

- 单进程 SQLite：适合中小型站点。若要水平扩展，可把 `db/client.ts` 换成 Postgres 适配层，缓存换 Redis。
- 浏览器测试使用本机 ego lite（`EGO_LITE_PATH`），不下载 Chromium；CI 默认只跑 SSR 冒烟与后端测试。
- 图片上传为 base64 JSON + 本地磁盘：生产可换 S3 / OSS，接口形态不变。
- 前端登录已接 `/auth/login`，上传使用真实会话 token；`ALLOW_DEMO_LOGIN` 仅保留给 `/auth/demo` 调试接口，默认关闭。
- 邮件（找回密码、订阅摘要）未接 SMTP：`notification_prefs.email_digest` 已预留。
- 站内搜索使用 SQLite `LIKE`：数据量再大时接 FTS5 或 Meilisearch。
- 演示数据中的 B 站等级图标仍由前端加载，后端只提供经验与等级元数据。

## 前端接入

前端已迁移到 React Router 7 Framework Mode + SSR。核心页面的书籍 / 章节 / 社区 / 用户数据由 loader 从后端 API 读取；书架、点赞等交互仍使用 `src/services` 的 localStorage。登录、上传、资料保存已经接真实后端。完整字段对照与调用示例见 [API.md](./API.md)。
