# 配置、Profile 与环境变量

## 1. 三套配置不要混淆

1. **HF 本地预览配置**：`HF_HOME`（默认仓库 `.haifeng`）的 `config.json`，包含 active profile 和 profiles。
2. **业务服务配置**：`server/src/config.ts` 从进程环境读取，`server/.env.example` 列举常用变量。
3. **SSR / 客户端配置**：根 `.env.example`、`vite.config.ts`、`app/` 与 `src/lib/api.ts`。其中 `PUBLIC_*` 是公开地址，`VITE_*` 是构建期浏览器设置。

**两个 `.env.example` 都是示例，不代表 Node 自动加载所有同名变量。** 用 shell、容器、VS 任务或 HF 自定义 env 注入实际值，并检查服务监听配置。

## 2. HF profile

默认 active profile：`real-readonly`。内置：

| profile | runMode | 面向 |
|---|---|---|
| `real-readonly` | readonly | 默认真实浏览 |
| `real-lab` | writable | 临时互动测试 |
| `dev` | writable | 开发场景，可进一步配置 hot reload 等 |

用户界面应优先说明“真实只读/临时调试”。开发者使用自定义 profile 时不要让最后一公里操作变成全部人必选。

选择一次调用的 profile：

```sh
HF_PROFILE=real-lab hf --agent
# 或使用相应 --profile 参数
```

配置核心:`scripts/hf/config.mjs`。`normalizeConfig` 将缺项合并到默认 profile，并在存在 `HF_PROFILE` 时选择对应 profile；任何不存在的 profile 应给出明确配置错误。

### 路径与覆盖

| 变量/配置 | 作用 |
|---|---|
| `HF_HOME` | RunState、日志、配置、私有预览账号、runs、锁与默认 snapshots 的运行根；相对仓库根解析 |
| `HF_PREVIEW_ACCOUNTS` | `hf` 随运行 ID 注入 API，默认预览 `local`，其余 `temporary`。仅供 `auth/options` 返回可选的 `previewAccounts` 提示，不决定权限。 |
| `HF_SNAPSHOT_DIR` | 最高优先的快照目录覆盖 |
| `HAIFENG_SNAPSHOT_DIR` | 同样用于快照目录覆盖 |
| `HAIFENG_LIBRARY` | 旧兼容导入库目录或 library.db 路径；若指向文件所在 dir 则使用其父目录 |
| `profile.snapshotDir` | 未被上述环境覆盖时，profile 快照位置 |
| `HF_PROFILE` | 选择配置中的 activeProfile |
| `HF_COMMIT` | git 不可用时显式提供代码标识 |
| `HF_LOCK_TOKEN` | 后台同步内部使用，不作为正常用户配置 |

Windows 旧快照可位于 `%LOCALAPPDATA%/NovelSite/Haifeng`，其他平台旧路径为 `~/.local/share/NovelSite/Haifeng`；不存在时默认使用 `HF_HOME` 下的 snapshots。

真实预览只从官网联网同步，不接受 `HF_SYNC_SOURCE_DIR` 本地源替代。真实预览的 SSR 请求本次启动的本机 API，只有 `dev` 可覆盖 `advanced.apiUrl`。

`HF_SNAPSHOT_DIR`、`HAIFENG_SNAPSHOT_DIR` 优先于 `HAIFENG_LIBRARY` 和 `profile.snapshotDir`。这里的覆盖规则不是声称任意 CLI 都能改写所有 profile 字段。`--auto-ports` 和 `--force-build` 是启动调用的显式动作覆盖。

## 3. 基本 profile 字段

| 字段 | 默认/限制 |
|---|---|
| `ports.gateway/api/ssr` | 6034/6035/6036；三者不可重复，需合法 TCP 端口 |
| `controlPort` | 6009；不能与预览服务端口重复 |
| `autoPorts` | false；遇到冲突是否自动分配可用端口 |
| `openBrowser` | true；人类入口是否打开网站 |
| `allowOffline` | true；普通默认使用最近合法本地制品 |
| `buildMode` | `auto` / `force` / `never` |
| `logLevel` | `debug` / `info` / `warn` / `error` |
| `runMode` | `readonly` / `writable` |
| `keepSnapshots` | 2，允许范围 1-50 |
| `syncConcurrency.pages/images` | 4/4，各自 1-16 |

高级 profile 包括 API/公开站点、CORS、TRUST_PROXY、HTTP 超时与重试、hot reload、自定义 env file、日志/快照保留天数、`lan*`、匿名 cache secret、metrics token 等。

- HTTP timeout 范围 1000–120000 ms，重试 0–10。
- 快照与日志保留天数为 1–3650。
- `customEnvFile` 必须指向实际存在的可读文件；内容仅解析 `KEY=value`，注释与合法 env key 规则以 `ConfigStore.readEnvFile` 为准。
- `lanEnabled` 时 `lanBind` 不可为 `0.0.0.0`/`::`，且独立密码不能为空。
- 导入导出不默认包含 secret；export 仅在显式 `includeSecrets` 时包含指定 secret 字段。分享配置前仍需逐一检查整个 JSON 和自定义 env 路径指向内容。
- mask placeholder 不能覆盖保存原 secret；若密钥确实要变更，应真实输入新值而非掩码。

## 4. 业务服务环境变量

| 变量 | 作用/默认 |
|---|---|
| `NODE_ENV` | development 默认；生产设 production |
| `HOST` / `PORT` | `0.0.0.0` / `8787` |
| `DB_FILE` / `UPLOAD_DIR` | 业务 SQLite 与上传目录，必须可写且持久化 |
| `BACKUP_DIR` | 默认 DB 所在目录下 backups；备份脚本读取 |
| `PUBLIC_SITE_URL` | canonical、sitemap、RSS 和公开站点 URL |
| `PUBLIC_API_URL` | 公开 API、OG/RSS 资源地址 |
| `API_URL` | SSR server 内部 fetch URL；默认 127.0.0.1:8787 |
| `API_URL_PUBLIC` | SSR CSP connect-src 显式公开 API origin 覆盖 |
| `VITE_API_URL` | 浏览器 API origin；同源部署留空，构建时注入 |
| `CORS_ORIGINS` | 逗号分隔允许来源；默认值见 config，生产不使用宽泛 `*` |
| `SESSION_DAYS` | 登录会话天数，默认 30 |
| `TOTP_ENCRYPTION_KEY` | 验证器密钥加密用的独立随机密钥。32 个随机字节的标准 Base64（含末尾填充），仅注入 API 进程。缺失或格式错误时不能绑定或解密动态码，已启用的账号不会降级为仅密码登录。 |
| `TRUST_PROXY` | 仅在可信反向代理下 true，影响代理 IP 等信任 |
| `BODY_LIMIT` | 请求体默认 8 MiB |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | 限流窗口 60s / 240 默认 |
| `SSE_MAX_CONNECTIONS` | SSE 连接上限，默认 5000 并有数值约束 |
| `DISABLE_JOBS` | true 可关闭后台维护任务，测试环境使用谨慎 |
| `RESEND_API_KEY` / `MAIL_FROM` | 两项都配置时开启邮件验证和密码找回 |
| `EMAIL_VERIFICATION_REQUIRED` | 留空跟随邮件配置。设为 `false` 可仅凭账号、昵称、密码注册及评论。设为 `true` 强制注册和读者评论验证，发信未配置时暂停注册。其他非空值阻止启动。 |
| `METRICS_TOKEN` | 保护指标端点的令牌，由 metrics route 检查 |
| `ANON_CACHE_SECRET` | 匿名公开页面 nonce HMAC，多实例生产应共享随机值 |
| `SEO_ENABLED` | 默认 true |
| `AUTO_SEED` | 开发空库默认 true；生产和真实测试库必须关闭 |
| `ALLOW_DEMO_LOGIN` / `DEMO_PASSWORD` | 仅显式测试/演示装置使用；生产与真实预览默认禁用 |
| `LOG_LEVEL` | logger 阈值；开发/生产按可诊断且少泄露原则设置 |

生产至少认真设置：`DB_FILE`、`UPLOAD_DIR`、`BACKUP_DIR`、`PUBLIC_*`、内部 `API_URL`、`CORS_ORIGINS`、`AUTO_SEED=false`、邮件、匿名 cache secret、metrics token。

不要为“通过运行”设置 `ALLOW_DEMO_LOGIN=true` 或共享公开默认演示密码。

## 5. 测试、基准与其它脚本变量

- `HAIFENG_LIBRARY`、`PREVIEW_PORT`、`PREVIEW_HOST`：仅用于隔离测试预览。主机默认 `127.0.0.1`，也可选 `127.0.0.2` 隔离日常预览的 Cookie；运行浏览器回归时 `BASE_URL` 必须匹配。
- `BASE_URL`、`SMOKE_TASK_NAME`：浏览器 smoke 目标与任务筛选；以具体脚本 usage 为准。
- `BENCHMARK_*`：请求并发、次数、百分位阈值、budget 等测量配置。
- `NO_OPEN`：人类入口不打开浏览器，Agent flag 本身已禁止打开网站。

基准只应在专用、可重复环境执行。不要在生产用户路径上对写接口做高并发 benchmark。

## 6. 密钥与路径管理

验证器加密密钥按环境生成，所有同一业务库的 API 实例必须使用同一版本。使用密钥管理器保管并独立备份，禁止放入源代码、前端变量、快照或数据库备份包。恢复时先取回与数据库匹配的版本。没有完成密文迁移并验证前，不可直接替换密钥。邮件验证策略只影响注册与读者评论，邮箱换绑、密码找回、客服邮件仍需可用发信配置和相应验证。

- 不将环境 secret 提交到 `.env`、profile、截图、Agent log、handoff 或 ADR。
- 导出配置或一键诊断前确认其中没有完整密钥和私有审核资料。
- 目录不支持可写、不可读、文件与目录类型混淆或磁盘不足时，profile 能提前给出部分验证，但仍需实际启动验证。
- Path 解析需辨明“相对仓库根”与“相对 DB 或 server 脚本”的差异。
- 不建议全局共享同一个 `HF_HOME` 来运行多个不可信 profile；锁、进程和日志按该 store 归属管理。

配置疑问先执行：

```sh
hf status --agent
hf doctor --agent
```

公开 profile 在 status/config snapshot 中提供掩码，不等于进程内真实配置也变成掩码。
