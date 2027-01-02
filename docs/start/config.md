# 配置、环境变量与密钥

配置分三套，作用域完全不同。修改前先确认目标属于哪一套。

| 类别 | 谁读取 | 事实来源 | 示例文件 |
|---|---|---|---|
| 业务 API 配置 | `server/` Node 进程 | `server/src/config.ts` | `server/.env.example` |
| SSR / 客户端配置 | SSR Node 进程 / Vite 构建 | `app/lib/api.server.ts`、`src/lib/api.ts`、`vite.config.ts`、`app/` | 根目录 `.env.example` |
| HF 本地预览配置 | `hf` CLI / 控制中心 | `scripts/hf/config.mjs` | 存于 `HF_HOME/config.json`，无固定 `.env` |

**重要前提**：Node 进程**不会自动读取 `.env` 文件**。两个 `.env.example` 只是给人看的清单。用 shell `export`、PowerShell `$env:`、Docker Compose、部署平台 Secret 注入，或者 HF profile 的 `customEnvFile` 显式传入，重启进程后才生效。

## 1. 业务 API 与 SSR 环境变量

### 数据、网络与地址

| 变量 | 默认值 | 说明 |
|---|---|---|
| `NODE_ENV` | `development` | 生产必须设为 `production`（影响 demo 账号拦截、限流与错误暴露等） |
| `HOST` / `PORT` | `0.0.0.0` / `8787` | API 监听地址与端口 |
| `DB_FILE` | `server/data/novelsite.db` | 业务 SQLite 路径；开发/测试必须显式指向独立目录 |
| `UPLOAD_DIR` | `server/data/uploads` | 上传媒体根目录（含私有媒体子目录）；与数据库成对备份 |
| `BACKUP_DIR` | DB 所在目录下 `backups` | 业务备份脚本写入目录 |
| `PUBLIC_SITE_URL` | `http://localhost:5173` | 对外站点 URL（canonical、sitemap、RSS） |
| `PUBLIC_API_URL` | `http://localhost:8787` | 对外公开 API 地址（OG、RSS 媒体链接） |
| `API_URL` | `http://127.0.0.1:8787` | **SSR 服务端进程内部**访问 API 的地址（`API_URL ?? PUBLIC_API_URL ?? http://127.0.0.1:8787`） |
| `API_URL_PUBLIC` | 未设置时回退 | 显式指定 SSR CSP `connect-src` 中的公开 API origin |
| `VITE_API_URL` | 空（相对路径） | 浏览器 API origin，**构建时**烘焙进前端 bundle；同源部署留空 |
| `CORS_ORIGINS` | 本地常用开发源逗号分隔 | 允许跨域来源白名单，生产不要配 `*` |
| `TRUST_PROXY` | `false` | 仅在确有受信反向代理并正确传 `X-Forwarded-*` 时设 `true` |

### 账号、会话、注册与邮件

| 变量 | 默认值 | 说明 |
|---|---|---|
| `SESSION_DAYS` | `30` | 登录会话有效期天数 |
| `RESEND_API_KEY` / `MAIL_FROM` | 空 | **两个都配置**才开启邮件（`mailEnabled=true`），用于邮箱验证、找回密码和客服外发 |
| `EMAIL_VERIFICATION_REQUIRED` | 留空 | `true`：强制注册与读者评论邮箱验证（未配邮件则拒绝注册并报 `MAIL_DISABLED`）；`false`：允许不绑定邮箱注册和评论；留空：跟随 `mailEnabled`。其他非空值会导致**启动时报错退出**，这是防配置笔误的刻意行为 |
| `TOTP_ENCRYPTION_KEY` | 空 | 2FA 验证器密钥（TOTP secret）的 AES-256-GCM 加密密钥，格式为 **32 字节的 Base64**（44 字符，含末尾 `=`）。只注入 API 进程。已绑定 2FA 后换错或丢失此密钥会导致无法解密验证器，绝不能直接轮换覆盖 |

邮箱策略的安全提示：邮箱换绑、找回密码、签发邀请码始终要求发信能力和邮箱验证，不受“允许无邮箱注册”影响。线上若 `NODE_ENV=production` 且希望未配邮件也能注册，确认 `EMAIL_VERIFICATION_REQUIRED` 没有被显式写成 `true`（可请求公开接口 `GET /api/v1/auth/options` 核对返回的 `mailEnabled` 和 `emailRequired`）。

### 限额、种子、运维与日志

| 变量 | 默认值 | 说明 |
|---|---|---|
| `AUTO_SEED` | 开发默认 `true` | 空库自动灌入演示数据；生产与真实预览必须 `false` |
| `ALLOW_DEMO_LOGIN` / `DEMO_PASSWORD` | `false` / `demo1234` | 演示账号登录开关，仅供测试装置；生产严禁开启 |
| `ALLOW_DEMO_NOTIFICATIONS` | 示例中 `true` | 演示通知辅助开关，仅测试环境用 |
| `BODY_LIMIT` | `8388608`（8 MiB） | 普通 JSON/表单请求体上限；认证类接口额外收紧到最多 16 KiB |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | `60000` / `240` | 全局读写限流窗口与次数；`/api/v1/auth/*` 另有更严的分接口上限（如 `register:10`、`login:20`） |
| `SSE_MAX_CONNECTIONS` | `5000` | SSE 连接数上限 |
| `DISABLE_JOBS` | `false` | 设为 `true` 关闭后台维护任务（测试隔离用，避免外部副作用） |
| `METRICS_TOKEN` | 空 | 保护 `/api/metrics`，生产应配置强随机 token |
| `ANON_CACHE_SECRET` | 空 | 匿名公开页面 nonce 等 HMAC 密钥；多实例共享同一密钥，生产应配置 |
| `SEO_ENABLED` | `true` | 设为 `false` 关闭 SEO 输出 |
| `LOG_LEVEL` | `debug` | 日志级别（`debug/info/warn/error`），生产建议 `info` 或 `warn` |
| `SEED_COMMENT_SCOPE` | `all` | seed 段评范围（`all` / `first`），仅 seed 用 |

测试脚本与基准测试常用环境变量（仅作用于对应测试进程）：
- `PREVIEW_HOST` / `PREVIEW_PORT` / `BASE_URL`：隔离预览监听与浏览器测试目标；脚本会校验 `__isolated_preview` 标记。
- `HAIFENG_LIBRARY`：给隔离测试预览或工具注入迁移文库路径（日常 `hf` 真实预览不以它替代受管快照）。
- `BROWSER_CHANNEL` / `BROWSER_PATH`：部分使用 `playwright-core` 的 smoke 脚本指定浏览器。
- `BENCHMARK_*`：`scripts/benchmark-ci.mjs` 并发、采样数与 P95/P99 阈值。只准压本地或明确授权的隔离环境。

## 2. HF 预览配置与 profile

HF 的配置保存在 `HF_HOME`（默认仓库下 `.haifeng/`）的 `config.json` 中，管理代码在 `scripts/hf/config.mjs`。

### 内置 profile

| profile | `runMode` | 用途 |
|---|---|---|
| `real-readonly`（默认） | `readonly` | 日常真实浏览，默认使用已验证官网快照 |
| `real-lab` | `writable` | 临时可写互动调试（互动仍只写运行副本） |
| `dev` | `writable` | 开发者自定义场景 |

日常用户不需要理解这三个名字，`hf` 默认用 `real-readonly` 即可。

### 路径与环境覆盖优先级

| 变量 | 作用 |
|---|---|
| `HF_HOME` | HF 所有状态（配置、快照、runs、日志、锁、`private/readers.sqlite`）的根目录；相对路径按仓库根解析 |
| `HF_PROFILE` | 临时选择本次命令使用的 profile |
| `HF_SNAPSHOT_DIR` / `HAIFENG_SNAPSHOT_DIR` | 快照根目录覆盖，优先级高于 `HAIFENG_LIBRARY` 和 `profile.snapshotDir` |
| `HF_COMMIT` | 无法从 git 读取 commit 时显式指定构建标识（打包/CI 用） |
| `HF_PREVIEW_ACCOUNTS` | 控制 `auth/options` 是否返回 `previewAccounts` 提示文案，不代表账号权限开关 |
| `HF_LOCK_TOKEN` | 内部后台同步进程锁传递用，正常用户不设置 |

### profile 常用字段与约束

- `ports.gateway / api / ssr`：默认 `6034 / 6035 / 6036`，三个端口必须互不重复；`controlPort` 默认 `6009`，也不能与前三个重复。
- `autoPorts`：默认 `false`；`true` 时端口冲突自动换可用端口。
- `openBrowser`：默认 `true`（人类 `hf` 入口）；`hf --agent` 始终不开浏览器。
- `runMode`：`readonly` 或 `writable`。
- `keepSnapshots`：默认 `2`（1–50），自动清理过期旧快照的数量上限。
- `buildMode`：`auto` / `force` / `never`。
- `syncConcurrency.pages / images`：默认 `4 / 4`（1–16）。
- 超时：HTTP 超时 `1000–120000` ms；重试 `0–10` 次。
- `customEnvFile`：自定义 env 文件路径，必须实际存在且可读，格式为 `KEY=value`（支持注释）。
- `lanEnabled` / `lanBind` / `lanPassword`：局域网开放控制中心。**默认关闭**；开启时 `lanBind` 不能写 `0.0.0.0`/`::` 且必须设置独立强密码。这不是生产部署推荐方式。
- 配置导出与脱敏：默认不导出 secret；`mask` 占位符只是显示用，保存时必须保留原值或输入真新值，不能把掩码字符串覆盖成真实密钥。

## 3. 密钥与路径管理纪律

- 不在 Git、Markdown、`docs/`、截图、Issue 或交付说明里写真实密钥、数据库文件、TOTP secret、邮件内容或 token。
- 不把生产 `DB_FILE` 或 `UPLOAD_DIR` 填进开发测试命令；复制别人给的命令前先检查路径。
- 备份业务库用 `pnpm server:backup`；业务库备份里**不包含** `TOTP_ENCRYPTION_KEY` 本身，密钥要单独通过密钥管理器保管并与数据库时间点对应。
- 拿不准当前生效配置时，先跑：
  ```sh
  hf status --agent
  hf doctor --agent
  ```
