# 部署、备份与恢复

这篇针对**正式业务部署**（持久化用户与作品数据），与本地 `hf` 真实预览严格分开：`hf` 的快照与运行副本不是生产备份手段，生产回滚也用不到 `hf rollback`。

## 1. 生产拓扑与组件

```text
公网 HTTPS
   ↓
nginx（对外入口，TLS 终止或前置 CDN 后终止）
 ├─ /                     → web 服务（React Router SSR，容器内 :3000）
 │                            └─ SSR 内部请求 API_URL → api 服务（:8787）
 ├─ /api/...              → api 服务（:8787）
 ├─ /seo/... /og /rss /sitemap → api 服务
 └─ /uploads/...（仅公开路径） → 持久化上传卷 / api 静态处理
```

仓库提供的部署文件：
- `Dockerfile`（API 镜像）、`Dockerfile.web`（Web SSR 镜像）
- `docker-compose.yml`（编排 `api`、`web`、`nginx`，示例通过 nginx 的 `8080` 端口暴露）
- `deploy/nginx.docker.conf`（容器内反代示例）、`deploy/nginx.conf.example`（裸机/外部反代参考）
- `deploy/backup.sh`、`server/scripts/backup.ts`（备份脚本）

## 2. 部署前必须核对的环境变量

先运行 `docker compose config` 检查展开后的配置是否符合预期，不要在没看生成结果前直接 `up`。

API 与 Web 必须核对：

- **安全开关**：`NODE_ENV=production`、`AUTO_SEED=false`、`ALLOW_DEMO_LOGIN=false`。
- **持久化路径**：`DB_FILE` 和 `UPLOAD_DIR` 指向挂载的持久卷（数据不能因为重建容器丢失）。Compose 示例中 `ml-data` 卷存业务数据，确认卷挂载在正确容器与路径上。
- **地址类变量**：
  - `PUBLIC_SITE_URL`（外部用户访问的 canonical 地址，如 `https://example.com`）；
  - `PUBLIC_API_URL`（公开可见的 API 地址，同源部署通常与站点同域）；
  - Web 容器内部访问 API 的 `API_URL`（如 `http://api:8787`，不能填 `localhost` 指望跨容器找到 api）；
  - 前端浏览器调 API 的 `VITE_API_URL`：同源反代部署时留空（相对路径 `/api/v1`），注意它是**构建时**参数，改它要重新 build web 镜像；
  - `CORS_ORIGINS`：填真实站点来源，不用 `*`。
- **限流与代理信任**：`TRUST_PROXY=true` 只在请求确实经过受信 nginx/反代并正确传 `X-Forwarded-For` 时开启。
- **密钥（通过 Secret 管理器注入，不进镜像层和仓库）**：
  - `ANON_CACHE_SECRET`：足够随机的字符串（多实例必须相同）。
  - `METRICS_TOKEN`：保护 `/api/metrics`。
  - `TOTP_ENCRYPTION_KEY`：32 字节随机数的 Base64 编码（可用 `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` 生成）。生成后**单独安全备份**；多实例共享同一值。
  - 邮件：`RESEND_API_KEY` 与 `MAIL_FROM`（两个都配才启用邮件）。
  - 邮箱验证策略：`EMAIL_VERIFICATION_REQUIRED`（留空跟随邮件配置，`true` 强制验证，`false` 允许无邮箱注册；上线后通过公开接口 `/api/v1/auth/options` 返回的 `mailEnabled` / `emailRequired` 再核对一次）。
- **生产时区与系统时间**：服务器开启 NTP 时间同步（TOTP 动态码和定时发布依赖准确时间）。

## 3. 反向代理（nginx）红线

`deploy/nginx.docker.conf` 已包含常用转发配置。自己改配置时守住这几条：

1. **SSE 必须关缓冲**：通知流 location 使用 HTTP/1.1、`proxy_set_header Connection ""`、`proxy_buffering off`、`proxy_cache off` 和较长 `proxy_read_timeout`（示例为 1h）。
2. **私有上传绝不静态直出**：`/uploads/private/` 或任何私有媒体路径不能由 nginx 当公开静态文件直接返回。私有图片/附件必须回源到 API 鉴权接口。
3. **认证与私有页面不缓存**：不要在 nginx 给 `/api/` 或带 Cookie 页面配全局 `proxy_cache`；保留应用层 `Cache-Control` 与 `Vary: Cookie`。
4. **安全头不在代理层剥掉**：`Content-Security-Policy`（含 nonce/hash 与 `frame-ancestors 'none'`）、`X-Frame-Options`、`X-Content-Type-Options` 由应用设置，nginx 不要覆盖成宽松版本。
5. **限制与超时匹配**：`client_max_body_size` 与应用 `BODY_LIMIT` / 导入限制对齐（但认证接口应用层另有 16 KiB 限制）；代理读超时不要短于正常接口耗时。
6. **内部端口与 HF 控制端口不暴露**：公网只开放 80/443；API `8787`、SSR `3000`、尤其 HF 控制中心 `6009` 不对公网开放。`/api/metrics` 建议仅内网或带 token 可访问。

## 4. 业务数据库与上传目录备份

业务备份与恢复脚本的事实来源是 `server/scripts/backup.ts`（`pnpm server:backup`）。

### 创建与校验备份

```sh
# 创建一致性备份（VACUUM INTO 生成独立 .db，并跑完整性/外键检查）
pnpm server:backup

# 查看已有备份列表
pnpm server:backup --list

# 校验某份备份并做恢复演练（恢复到临时库验证表数据，不碰当前库）
pnpm server:backup --verify <备份文件名> --restore-drill

# 校验所有备份并逐一恢复演练
pnpm server:backup --verify-all --restore-drill

# 按保留天数清理旧备份（总是跳过最新一份）
pnpm server:backup --prune 14
```

- 备份默认写到 `BACKUP_DIR`（未配时默认 DB 所在目录下的 `backups/`），文件名带时间戳和进程标识。
- **`--restore-drill` 只证明 SQLite 文件能恢复**，不代表上传媒体目录、环境变量、`TOTP_ENCRYPTION_KEY`、nginx 配置和应用版本能配套恢复。

### 完整的同一时间点备份

生产数据由四部分组成，必须当成一套东西保护：
1. SQLite 业务库（含 WAL 一致性）；
2. `UPLOAD_DIR`（含 `private/` 子目录里的私有审核图、漫画页、工单附件）；
3. 密钥与配置（尤其是 `TOTP_ENCRYPTION_KEY`、邮件密钥、`ANON_CACHE_SECRET`，单独在密钥管理器保存版本）；
4. 应用版本（Git commit 或 Docker 镜像 tag，以及对应的 `build/` 产物）。

如果要求严格“同一时刻”备份，在写入低峰暂停写服务（或停容器）后一起打包 DB 与 `UPLOAD_DIR`；运行中分开 rsync 数据库和媒体容易出现“数据库引用了还没拷过去的图片”或孤儿媒体。至少异地保留一份副本。

## 5. 业务数据库恢复（高影响操作）

**执行前逐项确认**：
- 操作对象是业务数据库（`DB_FILE`），不是 HF 的 `library.db` 快照。
- **API 写入已完全停止**（停 API 容器或服务，确保没有第二个进程在写该 SQLite 文件）。
- 已确认目标备份文件完整，并记录当前故障状态 DB 的存放位置（不要直接销毁事故现场）。
- 数据库、上传目录与密钥的版本互相匹配（例如回滚到一个还没启用新 2FA 加密格式的数据库版本时，新 `TOTP_ENCRYPTION_KEY` 要配套）。

执行步骤：

```sh
# 1. 先做备份验证与恢复演练（安全，不改现库）
pnpm server:backup --verify <备份文件名> --restore-drill

# 2. 停掉写入服务后执行离线恢复（必须带 --offline）
pnpm server:backup --restore <备份文件名> --offline

# 3. 同步恢复对应时间点的 UPLOAD_DIR 内容与核对密钥版本，再启动 API / Web
```

脚本内置保护：
- 必须显式 `--offline`，源文件不能与目标 `DB_FILE` 相同；
- 恢复前先校验源文件完整性；
- 若当前库已存在，会自动先保存一份 `before-restore` 安全副本（用于后悔时把恢复期间的新写入找回）；
- 若发现残留 `-wal`/`-shm` 文件会提示确认服务已停止。

恢复并启动后不要只看“容器 Running”，按下面验证：health 正常、作品与章节可打开、封面与上传图片能显示、旧 session 行为符合预期、2FA 能登录、未发布草稿与审核单可见范围正确。恢复期间（安全副本之后）产生的新数据若需要找回，参考 `server/test/editorial-migration.test.ts` 的合并核对思路单独导出增量，不要直接覆盖回去。

## 公开内容增量导入

当线上业务库需要获得源站最新公开作品，**禁止**把 HF 快照的 `library.db` 直接复制覆盖到 `DB_FILE`（那会清掉所有本地账号、评论、书架和创作记录）。正确做法是用增量同步命令。

事实来源：`scripts/haifeng-sync.mjs`（`pnpm server:sync`）与 `scripts/hf/content-sync.mjs`。

### 前置准备

1. 确认有最新且已验证的**受管快照目录**（含 `manifest.json`、来源与数据库哈希；可用预览环境 `hf refresh --agent` 生成后取得路径，但该目录不是业务库）。
2. 备份当前业务数据库和 `UPLOAD_DIR`，并在**离线副本**上先演练一遍。
3. 所有命令显式指定目标 `DB_FILE` 与 `UPLOAD_DIR`（脚本要求指定独立路径并核对标记，避免误写错库）。

### 三步流程

```sh
# 步骤 1：只读预演（不写数据库），核对新增、接管、更新、媒体与 conflicts
DB_FILE=/path/to/target.db UPLOAD_DIR=/path/to/uploads pnpm server:sync <受管快照目录>

# 步骤 2：停止业务写入后，离线应用（--apply --offline 缺一不可）
DB_FILE=/path/to/target.db UPLOAD_DIR=/path/to/uploads pnpm server:sync <受管快照目录> --apply --offline

# 步骤 3：再次跑只读预演确认幂等无重复，重启服务并抽查作品与封面
```

### 冲突与同步边界（务必人工看 `conflicts`）

`content_sources` 表记录来源站、类型（author/book/chapter）、来源 UUID、本地 ID 和内容摘要。同步器遇到下列情况会**保留本地数据并报告冲突**（而不是强行覆盖）：
- 来源作者对应位置已被本地可登录账号占用、或被本地修改过资料（`author_conflict` / `author_modified`）；
- 作品归属作者与导入时记录不一致（`owner_changed`），或本地章节比来源多/少（本地自建章节、章节被删除）、来源缺少原书（`missing_from_source`）；
- 本地修订过章节/导引/人物信息导致摘要不符（`chapters_missing`、`guide_missing` 等）；
- 本地章节或人物 ID 与其他来源冲突。

进程退出码非 0 代表执行失败：保留现场，用备份恢复，修好后重跑。即使退出码为 0，也要逐条看报告里的 `conflicts` 决定是否人工处理。若同步进程被强杀，可能残留少量未写入数据库引用的新上传媒体文件（孤儿文件），可在备份核对后清理，不影响已有数据。

## 6. 滚动更新与 schema 回滚兼容

当前后端是**单进程共享一个 SQLite 连接**的架构，不要直接把 API 副本数改成多实例水平扩展（多进程写同一 SQLite 文件会引发写锁竞争、进程内缓存不一致和重复定时任务）。

升级前检查 schema 与状态值变化：
- 例如投稿状态 CHECK 约束升级（`editorial_submissions` 的合法 `status` 列表）、新表（岗位、回收指针、验证器等）或新触发器，旧版代码不一定认识新状态。
- 切换顺序建议：
  1. 在离线业务库副本上跑新版初始化与 `PRAGMA foreign_key_check`；对照 `server/test/editorial-migration.test.ts` 检查旧数据升级。
  2. 生成数据库 + 上传目录 + 密钥版本的同一时间点备份，执行过 `--restore-drill`。
  3. 构建并推送新镜像，先在隔离预发布环境验证登录、私稿权限、双审发布、上传与通知。
  4. 暂停写入（或短暂维护窗口）→ 切换新 API/Web → 做健康与冒烟核验。
- 回滚顺序：先回退 Web 前端到旧版（避免旧前端调新 API 找不到字段，或新前端调已回滚的旧 API 字段缺失），再回退 API。若数据库已被新版写入旧版无法读取的状态/结构，必须走离线备份恢复（会回到备份时间点），不能混跑新旧 API。
- 可参考 `server/test/editorial-migration.test.ts`：它验证了升级前备份 → 新版本写入 → 离线回退旧库 → 从 `before-restore` 安全副本找回新写入数据的闭环。

## 7. 目标环境验收与恢复演练（当前仍需执行）

隔离自动化已经覆盖大部分业务逻辑，但以下事项必须在真实目标/预发布环境实测（对应根目录 `TODO.md` 第一批的上线验收任务）：

1. **真实邮件**：实际发信与收信（注册验证码、找回密码、换绑邮箱、客服回复邮件），检查 SPF/DKIM/垃圾箱情况、链接域名可点击；模拟断网或服务端 5xx 时的重试逻辑。换绑后确认旧邮箱邮件不可重试。
2. **代理与 SSE**：通过正式域名 HTTPS 访问，确认 SSE 通知实时到达（不被 nginx/CDN 缓冲成批量延迟），断开重连能补齐；私有图片 URL 直接未登录访问返回 401/403 而不是 200 图片。
3. **2FA 密钥与轮换**：用生产的 `TOTP_ENCRYPTION_KEY` 绑定真实验证器测试登录、恢复码与可信设备；制定密钥备份与灾难恢复流程（丢失该密钥会导致所有已绑定 2FA 用户无法通过验证器登录，只能走恢复码/管理员流程）。
4. **跨浏览器与移动真机**：Firefox、WebKit/Safari 以及 iOS/Android 真机验证阅读器、漫画、键盘/触摸焦点、减少动态效果。
5. **峰值与混合负载**：用明确授权的压测窗口在预发布跑 `pnpm test:performance` 或更高并发脚本，观察 SQLite busy、CPU、内存与连接数。
6. **整套恢复演练**：从异地备份取出 DB、`UPLOAD_DIR`（含 private）、密钥版本和镜像版本，在干净机器或干净隔离卷完整恢复并启动，模拟“原服务器彻底损坏”场景验证业务能跑通。演练不通过，不能认为备份策略已就绪。

## 8. 上线核验清单

每次正式发布逐项核对（结果记录在当次交付/变更单，不把敏感值写进仓库）：

- [ ] `GET /api/health` 正常；首页、书库、作品页、小说章、漫画话 SSR 状态码为 200；不存在地址返回 404。
- [ ] `/api/docs` 与 `/api/openapi.json` 按预期可访问或受控；`/api/metrics` 匿名访问被拒绝。
- [ ] `/api/v1/auth/options` 的 `mailEnabled` 与 `emailRequired` 与运营策略一致；注册（有/无邮箱按策略）、登录、退出、2FA 验证与找回密码走通。
- [ ] 写后立即读：改资料/发评论/审核通过后，公开详情页和首页缓存及时刷新；匿名浏览器看不到另一个账号的私有书架/消息（无 CDN 串缓存）。
- [ ] SSE 实时到达；未登录直接请求私有图片/审核插画 URL 返回 401/403；`/uploads/private/...` 返回 404/403。
- [ ] 导入导出、定时发布与后台清理任务运行正常；日志里没有 Cookie、Authorization、密码、密钥或邮件正文。
- [ ] 备份目录可写，最近一次备份完成 `verify`；最近一次“DB + 媒体 + 密钥 + 镜像”整套恢复演练在可接受周期内执行过并有记录。
