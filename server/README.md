# ML 据点后端手册

面向「有男不玩ML · 原创作品据点」的独立后端服务，聚焦**高可靠性、低运维成本与清晰可演进的分层架构**：

- **Node 24 原生 TypeScript**：直接运行 `.ts`，无需打包构建步骤；图片解码、WebP 转码与 OG PNG 使用 sharp，部署前需安装生产依赖。
- **SQLite（`node:sqlite`）**：WAL 模式、外键约束、显式事务、索引与一致性热备。
- **REST API v1**：覆盖认证、邮箱验证、用户、书库、章节、段评、书评、书单、阅读进度与锚点、书签/笔记/弹幕、通知与 SSE、创作中心、作者/吧友审核、推广位、管理后台与运维接口。
- **内置 SEO 输出**：`/robots.txt`、`/sitemap.xml`、`/rss.xml`、`/feed.json`、动态 OG 图与爬虫渲染兜底。

> 性能优化与架构演进规划请一并阅读 [`../docs/architecture-plan.md`](../docs/architecture-plan.md)。

## 一、快速开始

```bash
pnpm install
pnpm server:seed       # 灌入演示数据（约 13 秒；SEED_COMMENT_SCOPE=first 约 5 秒）
pnpm server            # 启动 API 服务（http://localhost:8787）
pnpm server:dev        # 监听文件变更自动重启（开发用）

# 校验与测试
pnpm server:typecheck  # 严格 TypeScript 检查
pnpm server:test       # 端到端集成测试（自动创建临时 SQLite）
```

常用运维与文档端点：

| 路径 | 用途 |
| --- | --- |
| `GET /api/docs` | 自动生成的在线可读 API 文档 |
| `GET /api/openapi.json` | OpenAPI 3.1 规范文档 |
| `GET /api/health` | 存活与数据库连接检查 |
| `GET /api/ready` | 数据就绪检查（书库与用户非空） |
| `GET /api/metrics` | 进程内存、QPS、状态码与 P50/P90/P99 延迟（生产需 `METRICS_TOKEN`） |
| `GET /api/metrics?format=prom` | Prometheus 文本指标，鉴权与 JSON 相同；包含 WAL、慢 SQL、SQLite 争用、缓存与 SSE |

上传接收 PNG/JPEG/WebP/GIF，校验文件头和实际解码，统一输出移除 EXIF 的 WebP。`purpose=cover` 输出 960×1440 主图和 480×720 缩略图，`avatar` 输出 256×256，默认 `image` 最长边不超过 1920。`upload_assets` 按内容哈希去重并记录引用状态，每小时核对头像、封面和推广图引用，超过 7 天未引用才清理。现有旧文件保持可读；存储通过 `StorageAdapter` 隔离，目前配置为本地目录，S3/R2/OSS 适配与凭证属于后续部署工作。

SEO 文本、SVG 与 1200×630 PNG 分享图统一缓存 10 分钟并支持 ETag/304，作品和相关内容写入会失效 `seo:` 前缀。`/sitemap-index.xml` 与 `/sitemap-N.xml` 提供每片 10,000 URL 的分片，超过阈值时 `/sitemap.xml` 自动返回索引。PNG 渲染需要服务器中文字体，Dockerfile 安装 Noto CJK；裸机应安装同等字体。

## 二、目录结构

```text
server/
├─ seed-loader.mjs            # Node 原生 loader：解析前端 @/ 别名（供 seed 复用演示数据）
├─ tsconfig.json              # 后端独立严格类型检查配置
├─ scripts/backup.ts          # SQLite VACUUM INTO 热备 / 列表 / 清理 / 恢复
├─ test/
│  ├─ api.test.ts             # 全链路 HTTP 端到端集成测试
│  └─ email.test.ts           # 邮箱验证码、绑定与找回密码测试
└─ src/
   ├─ index.ts                # HTTP 服务入口、优雅停机、自动灌数、后台任务调度
   ├─ config.ts               # 环境变量集中解析
   ├─ types.ts                # 核心数据库行与领域类型
   ├─ db/
   │  ├─ schema.ts            # 表结构、外键、唯一约束与索引定义
   │  └─ client.ts            # SQLite 连接、查询、事务与轻量向前迁移
   ├─ lib/
   │  ├─ http.ts              # 轻量路由器、CORS、分层限流、统一错误处理、静态文件
   │  ├─ auth.ts              # scrypt 密码哈希、SHA-256 会话校验与权限断言
   │  ├─ account.ts           # 账号/昵称/邮箱唯一性与规范校验
   │  ├─ audit.ts             # 管理与安全操作审计日志
   │  ├─ cache.ts             # 进程内 TTL 缓存
   │  ├─ jobs.ts              # 过期会话清理、搜索日志清理、热度定时刷新
   │  ├─ logger.ts            # JSON 结构化日志
   │  ├─ metrics.ts           # 请求量与分位延迟统计
   │  ├─ params.ts            # 请求参数与分页解析
   │  ├─ sse.ts               # SSE 实时通知广播与心跳
   │  └─ utils.ts             # 时间、ID、分页元数据辅助
   ├─ routes/                 # 按业务域拆分的路由注册（auth/users/catalog/social/me/notifications/admin/seo/misc）
   ├─ services/               # 领域服务（含 email / author-application / tieba / seo 等）
   └─ seed/                   # 演示数据灌入脚本
```

## 三、环境变量配置

根目录 `.env.example` 提供完整模板，生产环境务必按需覆写：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | 生产设为 `production`（自动禁用演示登录、演示账号与自动灌数） |
| `HOST` / `PORT` | `0.0.0.0` / `8787` | 监听地址与端口 |
| `DB_FILE` | `server/data/novelsite.db` | SQLite 数据文件路径 |
| `UPLOAD_DIR` | `server/data/uploads` | 用户上传图片存储目录 |
| `CORS_ORIGINS` | 本地 5173/3000 | 逗号分隔的允许前端来源；生产填写真实域名 |
| `PUBLIC_SITE_URL` | `http://localhost:5173` | 对外前端域名（canonical / sitemap / RSS） |
| `PUBLIC_API_URL` | `http://localhost:8787` | 对外 API 域名（OG 图 / 上传资源 / RSS 自引用） |
| `TRUST_PROXY` | `false` | **仅在 API 位于内网且前方由可信代理覆写 `X-Real-IP` 时设为 `true`** |
| `SESSION_DAYS` | `30` | 登录会话有效期（天） |
| `RESEND_API_KEY` | 空 | Resend 发信 API Key（与 `MAIL_FROM` 同时配置即启用邮箱验证） |
| `MAIL_FROM` | 空 | 已验证发件人，如 `海风团 <accounts@example.com>` |
| `BODY_LIMIT` | `8388608` (8MB) | 普通请求体上限（认证类接口额外限制为 16KB） |
| `RATE_LIMIT_WINDOW_MS` | `60000` | 限流时间窗口（毫秒） |
| `RATE_LIMIT_MAX` | `240` | 每窗口每 IP 请求上限（认证接口有更严独立阈值） |
| `SSE_MAX_CONNECTIONS` | `5000` | 单进程 SSE 连接总上限；单用户固定最多 5 条，超限返回 429 |
| `METRICS_TOKEN` | 空 | 生产环境访问 `/api/metrics` 必填请求头 `x-metrics-token` |
| `SEO_ENABLED` | `true` | 是否开启 `/seo/*` 输出 |
| `AUTO_SEED` | `true`（仅非生产） | 空库启动时是否自动灌入演示数据 |
| `ALLOW_DEMO_LOGIN` | `false` | 是否允许 `/api/v1/auth/demo`（生产强制关闭） |
| `DEMO_PASSWORD` | `demo1234` | 开发演示账号密码 |
| `DISABLE_JOBS` | `false` | 是否关闭后台定时任务 |
| `LOG_LEVEL` | dev `debug` / prod `info` | 日志输出级别 |

## 四、安全、鉴权与审计

1. **密码与会话**：
   - 使用 Node 内置 `scrypt` + 16 字节随机盐 + `timingSafeEqual` 常量时间比对。
   - 登录后签发 32 字节随机令牌，数据库仅保存 `SHA-256` 哈希；支持多设备管理、单设备下线、全部下线与管理员强制下线。
   - 生产环境自动屏蔽所有内置演示账号登录与会话（`isDisabledDemo`）。
2. **邮箱验证（Resend）**：
   - 注册、绑定、重置密码使用相互隔离的 6 位随机验证码，HMAC-SHA256 摘要落库，10 分钟过期、60 秒冷却、连续输错 5 次自动作废。
   - 仅已通过验证的邮箱（`verified_emails`）可用于重置密码，重置成功后自动吊销该账号全部会话。
3. **权限与审核**：
   - 角色体系：`reader` / `author` / `admin`。敏感写操作严格校验资源归属或管理员权限。
   - 作者认证申请（`author_applications`）、吧友认证（`tieba_reviews` + `tieba_visibility`）、推广位申请、内容审核、封禁与广播全部写入 `audit_logs`。
4. **请求防护**：
   - 全部 SQL 使用参数化查询；静态文件路径做规范化前缀校验防目录穿越。
   - 读写分离限流 + 认证接口独立高频限流；所有响应附带 `x-request-id`、`x-content-type-options: nosniff`、`referrer-policy: no-referrer`，认证与隐私接口强制 `cache-control: no-store`。
   - 限流表最多保留 50,000 个键，容量耗尽时拒绝新键，过期后回收；保留现有键的限额，防止通过挤出条目绕过限流。
   - 图片上传仅支持 PNG / JPEG / WebP / GIF，校验 base64 与文件头，拒绝 SVG 和声明类型不符的文件。
   - SSE 继承统一 CORS，断开时回收连接与心跳；停机时先停止接收连接并结束 SSE，等待在途请求完成后关闭 SQLite。

## 五、数据库运维与备份恢复

SQLite 运行于 WAL 模式，备份脚本使用 `VACUUM INTO` 生成在线一致性快照（不阻塞正常读写）：

API 连接启用 `busy_timeout=5000`、`synchronous=NORMAL`、64MB 页缓存、内存临时表与 256MB mmap，并使用最多 500 条的 LRU 预编译语句缓存。

```bash
pnpm server:backup                    # 生成带时间戳的备份文件
pnpm server:backup --list             # 列出已有备份
pnpm server:backup --prune 14         # 清理 14 天前的旧备份
pnpm server:backup --verify-all --restore-drill  # 校验所有备份并在临时目录恢复、比较各表行数
pnpm server:backup --restore <file> --offline   # 停止 API 后恢复，先生成当前库一致性快照
```

生产建议：
- 配置系统级定时任务（cron / systemd timer）每日执行备份与清理，并将 `server/data/backups/` 同步至异地存储。
- 升级前务必先执行一次手动备份；定期抽检备份文件完整性。

可部署的 systemd 单元位于 `deploy/novelsite-backup.{service,timer}` 与 `deploy/novelsite-backup-verify.{service,timer}`：每天 03:15 备份并保留 14 天，每周日 04:15 校验和恢复演练。将项目路径、服务用户和 `.env` 调整为实际值后安装并启用 timer。`deploy/backup.sh` 支持可选的 `BACKUP_REMOTE`（已配置的 rclone 目标），使用 `rclone copy` 同步异地对象存储。单元文件尚需在生产 Linux 主机启用；本地测试不会修改系统任务。

浏览量在进程内按章节聚合，每 15 秒事务刷盘；优雅停机再次刷盘，进程崩溃可能丢失最后一个周期的浏览计数。阅读历史与进度仍即时持久化。后台每小时执行被动 WAL checkpoint，每日 03 点执行一次 `PRAGMA optimize`。

作品列表使用批量作者/标签/个人态装配，全文索引使用 FTS5 trigram，三个及以上字符的查询走索引，一至两个字符保留转义后的 LIKE。书籍和标签触发器维护索引，首次升级回填旧数据。匿名首页/排行/分类/站点/书籍详情支持有界 TTL 缓存和 ETag/304；个人态在响应阶段独立装配并标记 `private, no-store`。写入通过数据访问层按内容前缀失效缓存。超过 20ms 的查询输出不含参数值的脱敏慢 SQL 日志。

## 六、生产部署

### 方式 A：Docker Compose（推荐）

仓库内置 `docker-compose.yml`，编排 `api`（8787）、`web`（SSR 3000）与 `nginx`（8080）三个容器，数据持久化在命名卷 `ml-data`：

```bash
cp .env.example .env
# 按需修改 CORS_ORIGINS / PUBLIC_SITE_URL / PUBLIC_API_URL / METRICS_TOKEN / RESEND_API_KEY / MAIL_FROM
docker compose up -d --build
docker compose logs -f api web nginx
```

### 方式 B：裸机 + systemd + Nginx

```bash
pnpm install --frozen-lockfile
pnpm build

# API 服务
NODE_ENV=production PORT=8787 TRUST_PROXY=true node --import ./server/seed-loader.mjs ./server/src/index.ts

# SSR 前端服务
NODE_ENV=production PORT=3000 API_URL=http://127.0.0.1:8787 PUBLIC_SITE_URL=https://your-domain.com pnpm start
```

Nginx 配置参考 [`../deploy/nginx.conf.example`](../deploy/nginx.conf.example) 与 [`../deploy/nginx.docker.conf`](../deploy/nginx.docker.conf)。关键注意事项：
- 配置文件应包含在 Nginx 的 `http` 上下文中（含 `map`、`limit_req_zone`、`limit_conn_zone`）；已开启 gzip、sendfile 和网关限流。默认官方镜像不带 Brotli 模块，因此使用 gzip。
- `/uploads/` 由 Nginx 以 `immutable` 长缓存直出；Docker 只读挂载数据卷，裸机需调整 alias 的绝对路径。仅 PNG/JPEG/WebP/GIF 以图片 MIME 输出，其他扩展名作为二进制并启用 nosniff。
- `/api/v1/notifications/stream` 必须关闭代理缓冲（`proxy_buffering off; proxy_cache off;`）并延长 `proxy_read_timeout`。
- 生产外层终结 TLS（HTTPS），并仅将可信代理覆写后的 `X-Real-IP` 传给内网 API。

在隔离 API 上可运行 `BENCHMARK_URL=http://127.0.0.1:8787 node scripts/api-benchmark.mjs`，输出首页、书库、预加载章节的本机 HTTP P50/P95/P99、吞吐和错误数。结果仅代表指定数据与并发条件；生产 SLO 仍需真实硬件与负载验证。

### 上线前自检清单

- [ ] `NODE_ENV=production`，`AUTO_SEED=false`，`ALLOW_DEMO_LOGIN=false`
- [ ] `CORS_ORIGINS`、`PUBLIC_SITE_URL`、`PUBLIC_API_URL` 均已指向正式 HTTPS 域名
- [ ] 已设置强随机 `METRICS_TOKEN`，且 `/api/metrics` 不对公网暴露
- [ ] 如启用邮箱验证，已用真实邮箱完整验证「注册 / 绑定 / 改绑 / 找回密码」送达链路
- [ ] 已配置定时备份与异地同步，且 `/api/health`、`/api/ready` 已接入存活监控
