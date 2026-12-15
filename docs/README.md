# 海风团使用与维护手册

[页面截图](../README.md) · [路由](../app/routes.ts) · [站点配置](../src/config/site.ts) · [服务端配置](../server/src/config.ts)

## 真实预览与控制中心

使用 Node.js 24 和 pnpm。在仓库根目录安装依赖后，直接运行统一入口：

```sh
pnpm install --frozen-lockfile
hf
```

`hf`（以及 `pnpm hf`、双击 `启动海风文库.cmd`、旧的 `pnpm preview`）只做一件事：读取最近一次验证成功的海风团真实公开快照，复用或启动 API / SSR / 网关，健康通过后直接打开真实网站 <http://127.0.0.1:6034>。同快照、同代码不会重复构建、重新导入或重启服务；只有首次启动或代码变化时才构建启动。没有真实快照时明确提示先执行 `hf refresh`，绝不使用 demo、seed 或 fixtures 数据兜底。

- 真实只读模式：直接查看 `https://haifengtuan.com` 的公开作品、作者、章节、封面、插画、漫画与可公开导引信息；不修改快照，不创建本地演示账号。
- 临时调试模式：在同一份真实快照的临时运行副本中注册/登录并测试收藏、评论等互动；所有修改只写临时副本，重启或删除副本即可恢复，不插入演示作品。可在控制中心「高级与诊断 → 配置方案」中切换。
- 快照目录默认使用 `%LOCALAPPDATA%/NovelSite/Haifeng`（可复用已有迁移文库），可用 `HF_HOME` 指定运行目录（默认仓库 `.haifeng/`）、`HF_SNAPSHOT_DIR` / `HAIFENG_SNAPSHOT_DIR` 指定快照目录。预览不会复制 `library.db-wal` / `library.db-shm`。
- 所有普通入口共享同一套生命周期核心：`scripts/hf/` 下的 snapshot / runtime / state / events / doctor；不再维护第二套启动逻辑。

### 控制中心与高级诊断

```sh
pnpm hf ui      # 或 hf ui
```

打开管理界面 <http://127.0.0.1:6009/#token=...>。首页只保留真实预览状态、最近更新作品封面和最多四个一级动作：打开网站、刷新真实数据、复制预览地址、重启预览。端口/PID/健康检查 URL、快照历史/切换/回滚、服务启停/强制重建、日志筛选/下载、诊断、配置与密钥、删除临时运行副本等全部收进「高级与诊断」。

- 控制中心默认只监听 `127.0.0.1:6009`，首次生成随机控制令牌，放在 URL fragment，不写入日志；GET 只读，POST 必须校验 `x-hf-token`、同源 `Origin`、`Content-Type: application/json` 与操作类型；不启用 CORS，与预览端口隔离，不使用 iframe。
- 关闭控制中心标签页或结束控制中心进程不会停止后台预览服务；再次执行 `hf ui` 可重新打开控制中心。控制中心关闭后仍可运行 `hf down --agent` 停止服务并清理临时运行目录。
- LAN 默认关闭；若需启用，必须在配置中明确指定非 `0.0.0.0` 的监听地址并设置独立访问密码。

### 快照同步与验证

```sh
hf refresh             # 人看到“新快照已就绪”和差异；旧预览继续可用
hf refresh --agent     # JSON 输出新快照、差异与预览地址
```

每轮同步在独立 staging 中完成：下载候选数据 → 转换独立 `library.db` → 完整验证 → 写入 `manifest.json` → 通过临时文件 + 原子重命名更新 `latest.json`。中途失败、断网或进程终止不会改变当前有效快照。校验包含 SQLite `integrity_check` / `foreign_key_check`、来源 `https://haifengtuan.com`、作品/章节 UUID 与归属顺序、作品/章节/图片计数、漫画页与段落/插图对应关系、图片存在与 SHA-256 及尺寸、未解析段落、`librarySha256`、`schemaVersion`、seed/fixture 与互动/会话/账号凭证混入检查。

默认保留最近两个验证成功的受管快照；网络失败继续使用最近有效快照。刷新运行中的旧预览保持可用，不自动刷新页面或重启服务；新快照就绪后由用户主动在控制中心「切换并重启预览」或重启预览启用。`latest.json` 是唯一最新指针，不使用目录最后修改时间代替；失败可回滚上一份有效快照。离线或断网时仍可使用本地已验证快照。

### Agent 轻量入口

Agent 只使用稳定 JSON / JSONL，不打开浏览器、不询问交互、服务后台运行：

```sh
hf --agent              # 启动或复用全部服务；已运行时 alreadyRunning: true，不重复构建/重启
hf refresh --agent      # 同步、校验、原子切换 latest、确认旧预览健康并返回新快照 ID、差异和预览 URL
hf status --agent       # running / notRunning / syncing / building / error，含快照、服务端口 PID 与 URL
hf logs --agent         # 默认最近错误 + 最后 100 行 JSONL，可按 --service / --level / --request-id 过滤
hf logs --service api --follow --agent
hf down --agent         # 仅停止受管进程组、清理临时运行副本，保留有效快照
hf doctor --agent       # 与控制中心一键诊断共用同一检查结果函数
```

兼容旧入口：`pnpm hf up --agent`、`pnpm hf up --refresh --agent`、`pnpm preview`、`启动海风文库.cmd` 均转调同一核心。退出码固定：`0` 成功，`2` 配置/快照/环境错误，`3` 服务启动或进程异常，`4` 生命周期操作锁冲突；错误 JSON 包含 `status`、`code`、`message`、`recovery`（含可执行 `command`）。

## 开发与数据归属

开发时参考[环境变量示例](../.env.example)和[服务端示例](../server/.env.example)，给 `DB_FILE`、`UPLOAD_DIR` 指定独立开发目录。分别运行 `pnpm server:dev` 和 `pnpm dev`。默认 API 端口为 `8787`，开发站点使用 `5173`。

| 位置 | 责任 |
| --- | --- |
| `app/` | React Router 7 路由、SSR 数据获取、元信息及错误响应 |
| `src/pages/`、`src/components/` | 页面布局、COSS 与 shadcn/ui 组件、交互及无障碍状态 |
| `src/lib/`、`src/services/` | API 客户端、路由动效、界面状态、账号切换和本机偏好 |
| `shared/contracts/` | 前后端共用的数据结构和校验规则 |
| `server/src/` | HTTP 路由、身份与权限、业务服务、SQLite、上传和后台任务 |

游客可阅读，公开注册获得读者身份。读者在创作中心提交创作计划，管理员在 `/admin` 审核。退回后可修改重申。认证作者可以管理本人的作品、草稿和章节。吧友认证与作者权限独立，审核截图只供审核人员查阅。

登录后的身份、投稿结果、收藏、阅读进度、书签、笔记、互动和通知以服务端记录为准。浏览器保存界面和阅读偏好、游客进度及按账号隔离的未发布草稿。离线阅读仅覆盖已缓存的公开章节。新增预取逻辑时，应在实际进入章节后再记录阅读。

### 交互约定

- 首页与书库以作品为主。站务、设置与创作页面复用统一标题、控件和主题色。正文排版跟随阅读器设置。
- 导航使用 `RouteLink`。浏览器原生页面转场不可用时由 Web Animations API 补充。翻章仅过渡正文。动效默认开启，关闭后同步停用自动播放及查看器转场。
- 首页和分类书库的封面与书名均进入详情。在详情页点击封面可查看大图。图片查看器按需加载 PhotoSwipe，支持滚轮、双指缩放与键盘退出。漫画默认单页阅读，关闭大图时同步当前页。
- 管理员可在「设置 → 站点展示」调整首页文案、季节或节日主题、公告显示及自动轮播。发布后对所有访客生效，不改变个人阅读偏好。

## API 与部署

服务启动后可查阅[接口目录](http://127.0.0.1:8787/api/docs)和 [OpenAPI](http://127.0.0.1:8787/api/openapi.json)。业务路径以 `/api/v1/` 开头，覆盖账号、作品、章节、互动、个人资料、创作及管理。浏览器通过统一客户端处理 Cookie 会话和错误。书架加入使用 `POST`，移出使用 `DELETE`，重复请求保持目标状态。

| 配置 | 用途 |
| --- | --- |
| `PUBLIC_SITE_URL`、`PUBLIC_API_URL`、`CORS_ORIGINS` | 对外站点与 API 地址、允许访问的来源 |
| `API_URL`、`VITE_API_URL` | SSR 访问 API 的内部地址与客户端构建时的地址。浏览器同源部署时后者留空 |
| `DB_FILE`、`UPLOAD_DIR`、`BACKUP_DIR` | SQLite 文件、媒体目录、备份目录，需要可写且持久化 |
| `RESEND_API_KEY`、`MAIL_FROM` | 邮箱验证与密码找回的邮件服务 |
| `METRICS_TOKEN`、`TRUST_PROXY`、`SSE_MAX_CONNECTIONS` | 监控授权、反向代理信任和事件流连接上限 |
| `ANON_CACHE_SECRET` | 匿名公开页面稳定 nonce 的 HMAC 密钥，多实例部署需共用同一随机值 |

生产环境设置 `NODE_ENV=production`、`AUTO_SEED=false`。密钥由部署环境注入。可使用 [Docker Compose](../docker-compose.yml) 启动，或执行 `pnpm build` 后分别运行 `pnpm server` 和 `pnpm start`。通过 HTTPS 同源代理 API 与 SSR，仅在受控代理后启用 `TRUST_PROXY`。通知 SSE 路径关闭代理缓冲，上传目录与数据库目录分开。检查 `/api/health`、受保护的 `/api/metrics`、邮件投递与通知连接。

## 备份与恢复

1. 运行 `pnpm server:backup` 创建数据库备份，使用 `pnpm server:backup --list` 查看。另行备份上传目录，保留对应时间点的异地副本。
2. 用 `pnpm server:backup --verify <文件名> --restore-drill` 在临时目录演练恢复。定期运行 `pnpm server:backup --verify-all --restore-drill` 检查全部备份。
3. 需要正式恢复时，先停止 API，确认目标库与备份文件，再执行 `pnpm server:backup --restore <文件名> --offline`。恢复匹配的媒体文件，重启后验证登录、目录、章节、封面及书架。

## 发布前检查

```sh
pnpm typecheck
pnpm server:typecheck
pnpm lint
pnpm server:test
pnpm build
pnpm test:ssr
pnpm test:contrast
pnpm test:budget
```

浏览器回归需要 ego-browser。在未设置 `HAIFENG_LIBRARY` 和 `PREVIEW_PORT` 的终端中运行 `pnpm preview:isolated`，另开终端执行 `pnpm test:browser`。该套件使用 `5724` 端口及固定测试书目，会创建临时账号和互动记录。完成后停止测试服务。

## 素材与许可

页面截图使用公开文库与临时预览身份。作品正文、插画、封面与标识的权利归各自权利人所有。霞鹜臻楷随附 [OFL 许可](../public/brand/LXGWZhenKai-OFL.txt)。贴吧表情由 [Waline Emojis](https://github.com/walinejs/emojis/tree/main/tieba) 整理，版权归原作者所有，随附 [GPL-3.0 许可](../public/tieba/LICENSE)。
