# 排障手册

遇到问题时先做两件事：**确认当前操作的是哪份数据（快照 / 运行副本 / 业务开发库 / 隔离测试库）**，以及**查看结构化状态和错误码，不只凭页面文案判断**。

通用第一组命令（适用于 `hf` 管理的预览）：

```sh
hf status --agent
hf doctor --agent
hf logs --level error --agent
```

下面的排查顺序都是“先便宜、无损的检查，后重操作”。禁止把“删库、删 `node_modules`、杀光所有 Node 进程”当第一选择。

## 1. `hf` 命令找不到或打不开网站

- 确认当前目录在仓库根目录；Windows 用 `hf.cmd`，macOS/Linux 用 `./hf`。
- 确认 Node 版本为 24，并执行过 `pnpm install --frozen-lockfile`。
- 看 `hf status --agent` 返回的 `previewUrl`：如果之前端口冲突自动分配过端口，实际端口就不是默认 6034。
- 只是浏览器没自动弹出？服务可能已健康。检查 `status` 是否为 `running`，手动打开 `previewUrl`；不想要自动打开可设 `NO_OPEN=1`。

## 2. 提示没有快照、快照无效或封面打不开

| 现象 / 错误码 | 原因与处理 |
|---|---|
| `SNAPSHOT_NOT_FOUND` | 本机还没有受管快照。执行 `hf refresh --agent` 联网拉取。不要为了“先跑起来”去开 `AUTO_SEED` |
| 快照 `verified: false` / `SNAPSHOT_INVALID` | 运行 `hf logs --service sync --agent` 和 `hf doctor --agent` 看具体校验失败项（manifest、hash、计数、外键等）。重新 `hf refresh`；之前仍有有效旧快照可切回旧快照 |
| 封面原图在但 `-480.webp` 404 | 快照缺少列表缩略图。执行 `hf refresh` 生成含缩略图的新快照并切换。旧迁移归档库不满足当前校验要求 |
| 离线打不开 | 只有**已经验证过的本地快照**才能离线启动；本机从未成功同步过时离线无法凭空有真实数据，如实说明需要联网一次 |
| 刚 `refresh` 完页面还是旧数据 | 正常行为：`latestSnapshotId` 已更新，但 `activeSnapshotId` 还没切。再运行 `hf` 或在调试台 `/snapshot` 切换 |
| 预览里登录 401 | 默认预览请使用“注册本机账号”创建的本地读者账号；源站官网账号密码在这里登不上。如果 `HF_HOME/private/readers.sqlite` 丢失或不可写（报 `PREVIEW_ACCOUNTS_FAILED`），检查目录权限和磁盘空间 |

## 3. 端口占用（`PORT_IN_USE`）与生命周期锁（`LOCKED`）

- **端口占用**：
  1. 先 `hf status --agent` 看是不是本仓库已有受管预览在跑。
  2. 确认允许换端口时用 `hf --agent --auto-ports`（或调试台 `/open --auto-ports`）。
  3. 长期换端口可在 `hf ui` 高级配置里改 profile 的 `gateway/api/ssr` 和 `controlPort`（四个端口不能互相撞）。
  4. 不要执行 `taskkill /F /IM node.exe` 或 `pkill -9 node`，那会杀掉机器上无关的 Node 服务。
- **报锁冲突（退出码 4 / `LOCKED`）**：
  - 说明另一个同步、构建或重启正在跑。先 `hf status --agent` 和 `hf logs --service sync --agent` 确认它是否还活着。
  - 只有确认持有锁的进程早已异常死亡、状态残留后，才按 `run-state` 记录的具体 PID 核查；不要随手删掉正在被使用的锁文件。

## 4. 服务不健康或启动即退出（`SERVICE_FAILED`）

1. `hf status --agent` 看 `services` 里到底是 `api`、`ssr` 还是 `gateway` 不健康（三个状态要分开看，不能只看总状态）。
2. `hf logs --service api --level error --agent`（或换成失败的 `ssr` / `gateway`）。
3. 常见原因：
   - 改了代码但没构建，运行产物（`build/`）缺失或版本不一致；
   - 临时运行目录所在磁盘满了或无写权限；
   - 复制数据库时带着旧的 `-wal` / `-shm` 或上一次的锁状态；
   - 自定义环境变量指向了不可写路径或不存在的快照；
   - 端口监听成功但健康检查 HTTP 返回非 200（查启动超时或上游连接）。
4. 修复原因后再启动。不要写 `while true; do hf; done` 之类的盲目循环。

## 5. 刷新（同步官网快照）卡住或失败

- 先看 `hf status --agent`：如果顶层 `status` 是 `syncing`，再看 `hf logs --service sync --level info --agent` 判断卡在下载目录、正文、图片、导入还是校验阶段。
- 候选数据在 staging 目录处理，**不要手工把半成品目录改名成正式快照目录**。
- 同步失败保留上一份有效快照，正在运行的预览也不会因此坏掉；不要手改 `latest.json` 强行指向未验证目录。
- 不要把生产业务库复制到 HF 快照目录来“修复同步失败”。

## 6. 普通开发时 SSR 503 或页面取不到数据

- 检查 API 进程是否真的在跑（默认 `8787`），以及 `/api/health` 是否返回正常。
- SSR 访问 API 用的是 `API_URL`（默认 `http://127.0.0.1:8787`）。如果 API 改了 `PORT`，必须同步改 `API_URL` 并重启 SSR/dev 服务。
- `app/lib/api.server.ts` 有约 4 秒超时和 JSON envelope 校验：上游慢、网络不通或返回非预期结构，SSR 会返回 **503（服务不可用）**，这不等于“书或章节不存在”（404）。排障时看 API 响应体和日志里的 `requestId`，不要用宽泛 `try/catch` 把 503 吞成空列表。
- 修改了 `VITE_*` 变量后重启开发服务器或重新构建；修改了服务端环境变量后重启 API 或 SSR 进程。

## 7. 登录、缓存或跨标签页串数据

排查顺序：
1. 先用 curl/直接请求 API 看数据对不对，再对比浏览器页面：确定问题在数据库/API、SSR HTML/`.data` 缓存，还是前端状态。
2. 检查响应头：私有接口与带用户态页面必须是 `private, no-store`（或 `no-store`），公开缓存页面带正确的 `Vary: Cookie`。如果反向代理/CDN 忽略了 `Cache-Control` 或没转发 `Cookie` 到 API，会造成串号，先修代理配置而不是删应用缓存头。
3. 前端检查账号切换或退出后，旧账号的 library / notes / notifications / progress store 是否已清空；迟到的旧请求是否被 `sessionId` / revision 检查拦截（见 `src/lib/api.ts`）。
4. 检查 `src/lib/api.ts` 的 `x-session-id` 机制：返回 409 `SESSION_CHANGED` 说明另一个标签页换了账号，当前请求被正确拒绝以防覆盖新会话，刷新页面即可恢复一致。
5. 后端新增表或改了写入后若页面没刷新，检查该表是否在 `server/src/lib/cache.ts` / `db/client.ts` 的缓存失效映射里（见 [backend.md](../system/backend.md)）。

## 8. 样式、字体、动效或阅读器翻页异常

- **横向滚动条 / 挤压**：在 390px 移动宽度和桌面宽度下检查 `document.documentElement.scrollWidth`，重点看长书名、长英文 URL、无换行标签与目录项。
- **主题对比度差**：跑 `pnpm test:contrast` 核对 token，同时人工检查正文纸色、焦点环和状态提示文字（脚本不能代替全部视觉判断）。
- **动效关不掉 / 减少动态效果无效**：系统 `prefers-reduced-motion: reduce` 优先级高于站内开关；还要检查 JS 定时器（轮播自动播放）、WAAPI 动画和阅读器 `ReaderBuffer` 是否真正停掉，而不只是 CSS `duration: 0`。
- **阅读器翻页停在加载中 / 定位错段落**：
  - 确认 `[data-reader-live]` 是当前唯一活跃正文层；翻页交接期间旧层有 `[data-reader-outgoing]` 且带 `inert`，DOM 选择器若没限定 `[data-reader-live]` 会误读到旧层段落。
  - 位置测量依赖 `buffer.settled()` 与段落元素 `[data-reading-body]`；如果自定义组件把正文包进非预期容器，先核对 `use-reading-position.ts` 的选择器。
  - 定位书签跳了但没生效：检查是否带了合法的 `bookmarkId` 路由 state 与账号匹配（防直接复制链接给另一个账号误触发跳转）。
- **离线/预取不符合预期**：检查网络节流状态（3G/离线会跳过预取）以及 Service Worker 是否缓存了旧版本页面；测试时换隔离 Host 或清对应测试环境缓存。

## 9. 权限、上传与邮件问题

- **401 vs 403 vs 404**：
  - `401`：没登录、session 过期/撤销或 demo 账号在当前环境被禁。
  - `403`：已登录但没有权限（角色不符、不是资源拥有者、缺少岗位、自审、密码/二次验证未完成）。
  - `404`：资源不存在，或资源存在但为了不泄露私有对象存在性而统一按 404 返回（如别人的私有投稿）。改代码前先读对应 service 的约定。
- **私有插画/截图打不开**：私有媒体走专用鉴权接口，不在 `/uploads/` 静态直出范围。检查是否有 `/api/v1/art/:hash` 或流式票据 URL、当前账号是否为作者本人/有权编辑/已发布引用。
- **TOTP 验证器绑定报错或登录失败**：检查 `TOTP_ENCRYPTION_KEY` 是否为 32 字节 Base64 且与绑定时的密钥一致；服务器系统时间偏差过大会导致动态码校验偏移（代码窗口为 ±1 个周期）。
- **邮件不发或报 `MAIL_DISABLED`**：确认 `RESEND_API_KEY` 和 `MAIL_FROM` 都已设置且通过环境注入到了 API 进程。检查日志中的邮件服务错误码；测试中不要拿真实高频发信去刷对方服务商限制。

## 10. SQLite 锁、慢查询与数据恢复

- **`SQLITE_BUSY` / database is locked**：
  - 查是否有多个进程在写同一个 `DB_FILE`（例如开了两个 API，或测试连到了正在运行的开发库）。
  - 事务内是否做了网络请求（邮件、外部 HTTP）导致写锁被长时间占着？网络调用必须移到事务外或 `afterCommit`。
  - 默认 `busy_timeout` 是 5000ms，等满仍失败说明有长写事务或进程卡死。
- **慢查询**：看服务端日志里的脱敏慢 SQL 和查询指标，检查 `EXPLAIN QUERY PLAN` 和是否走了索引；不要把用户正文拼进日志。
- **恢复备份前**：必须确认 `DB_FILE` 指向正确、API 已停止写入（`--offline`），并阅读[部署与恢复](../workflow/deployment.md)的完整流程。脚本会自动做安全副本，但回滚数据库时还要同步回滚上传媒体和密钥版本，否则会留下坏引用或 2FA 失效。

## 11. 需要交接问题给别人时写什么

请提供这些信息（全部脱敏）：
- 实际运行的完整命令（隐去路径中的私有账号名和任何密钥参数）与退出码；
- 非敏感错误 JSON（`status`、`code`、`message`、`requestId`）；
- 环境（OS、Node 版本、开发模式还是 `hf` 预览）与数据类型（临时测试库 / 快照运行副本）；
- 复现步骤、预期结果与实际结果；
- 如果页面问题，附视口尺寸、主题、是否开启减少动态效果。
