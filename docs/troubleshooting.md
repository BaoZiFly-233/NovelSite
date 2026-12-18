# 排障手册

先用最小信息的诊断，不要先删数据库、node_modules、快照或杀死全部 Node。本文按症状给出顺序；实际命令结果决定下一步。

## 1. `hf` 找不到或没有打开网站

1. 在仓库根目录运行。
2. Windows 使用 `hf.cmd`，POSIX 使用 `./hf`；需要任意目录 `hf`，再把仓库 launcher 放进 PATH 或一次性 `npm link`。
3. 确认 Node.js 24 可用与 `pnpm install --frozen-lockfile` 已完成。
4. 仅不希望打开浏览器可设 `NO_OPEN=1` 或 `--no-open`，这不妨碍手动访问返回 URL。
5. 用 Agent 结果看真正服务：

```sh
hf --agent
hf status --agent
```

正常主入口不使用 `pnpm hf`，但兼容命令存在。

## 2. 没有快照 / 数据报错

| 现象 | 处理 |
|---|---|
| `SNAPSHOT_NOT_FOUND` | 执行 `hf refresh --agent`，让其同步来源；不要自动 seed |
| 封面原图正常但 `-480.webp` 为 404 | 运行 `hf refresh` 后重新执行 `hf`。校验会检查封面缩略图，旧迁移库不能用于预览。 |
| 预览登录返回 401 | 默认预览请先注册本机账号，使用登录账号和独立密码；官网身份不会同步。旧版已清理的临时账号需重新注册。 |
| `PREVIEW_ACCOUNTS_FAILED` | 保留原运行目录与 `HF_HOME/private`，检查目录权限和磁盘空间后重试。 |
| snapshot `verified:false` | 查看 errors，检查 manifest、origin、counts、图片/hash、数据库和外键 |
| 网络断但快照已验证 | 使用 `hf --agent` 走已有快照，不重复 refresh |
| 源站暂时无效且无快照 | 明确告诉用户需要公开真实数据，不用 fixtures 或数据库代替 |
| 新数据完成但页面仍旧 | 检查 `latestSnapshotId` 和 `activeSnapshotId`；new snapshot 已 ready 但未切换是支持的过渡状态 |
| 旧预览还在但 sync failed | 检查 sync log；不删除旧有效版本或 hand-mutate latest |

```sh
hf doctor --agent
hf logs --service sync --level error --agent
```

旧迁移快照仅供归档，普通预览始终要求已发布并验证通过的官网快照。

## 3. 端口占用

- `up` 报错时记录 `PID` 是诊断，不要立即结束该进程。
- 确认是否是旧的受管 HF 实例，可用 `hf status --agent`。
- 明确允许时用 `hf --agent --auto-ports`。
- 或在高级 profile 更改 gateway/api/ssr 三个互不相同的端口，controlPort 也不能与其重复。
- 当前运行服务的实际 previewUrl 比记忆中的 6034 更可靠。
- 不要为释放端口执行“关闭所有 Node/npm/pnpm”命令，会破坏其他服务。

## 4. 服务不健康或一直启动失败

```sh
hf status --agent
hf logs --level error --agent
hf logs --service api --agent
hf logs --service ssr --agent
hf doctor --agent
```

依次区分：

- `runningCount` 与 `healthyCount` 是否不同；
- build artifacts 缺失或代码变化；
- DB/UPLOAD_DIR 不可写；
- runtime/state/lock 中已是旧退出 PID；
- 是否触发另一个 lifecycle lock；
- 是否没有真实快照、bad origin 或 images 不完整。

`SERVICE_FAILED` 看码前 service log，而不是盲目循环 up。`LOCKED` 等正在完成的 refresh/restart/switch；长时间停留才结合 PID/lock 状态诊断，避免手删一个正在工作的锁。

## 5. 刷新卡住、损坏或互斥

- `status=syncing` 时看 job stage、startedAt 和 sync log；catalog/download/images/import/validate/switch 中到底停哪一段。
- 等待在 staging/候选目录中处理，不要手动把 candidate 改名为最新有效目录。
- child 异常退出可留有 failed status；不能只看保留的 stage=download 就判断还在工作。
- 无效 snapshot 有 errors，优先重新同步或选上一 validated；**绝不把生产业务库复制到 HF snapshots 来填数字**。
- 相同 repo/Home 下不要启动两个无协调的手工 internal-sync。

## 6. SSR 不能获取数据 / 直接打开是 503

普通开发：

- 检查 API 是在默认 8787 还是自定义端口。
- `API_URL` 是 Node SSR 访问 location，不能填浏览器相对地址。
- Vite 开发代理覆盖 `/api`、`/uploads` 和 `/og`；自定义部署需要对应反代规则或公开 Vite/API config。
- `PUBLIC_SITE_URL`、`PUBLIC_API_URL` 被用于公开链接和 SSR 回退，不要混淆内部 API origin。

`app/lib/api.server.ts` 有超时以及 envelope 验证；错误请求 status 不一定表示某个真实书/章节不存在。503 应检查上游和网络，"章节不存在" 需 404 和归属检查时区分，不能用 try/catch 全吞。

## 7. 缓存、登录或跨标签数据错乱

检查顺序：

1. API 是否仍返回旧数据，还是 SSR page / `.data` 缓存旧数据。
2. response 是否为正确的 public 或 private `Cache-Control`，是否有 `Vary: Cookie`。
3. 终端/代理是否错误地将 private response 缓存或忽略 cookie。
4. 登录、登出、切换账号是否可触发清除旧 client state。
5. 归还的 response 是否在当前 session revision，不要把旧 fetch 强制写回去。
6. 业务 `run()` 写入是否命中现有缓存失效表映射；新增表需更新失效策略。
7. 匿名/登录 URL 是否包含会影响展示的 query，cache key/CSP 是否匹配真实生成结果。

不要通过全站 no-store 掩盖未经理解的 key 错误；也不要给收藏、消息或私有草稿设置匿名缓存。

## 8. 字体、布局和动效异常

### SSR / 网络字体

- 检查 root links、路由字体加载、server build head 是否有重复字体。
- 使用 modern woff2 原则和 fontsource transform，而不是重新把 legacy woff 全部开启。
- 网络实际请求必须和构建 preload CSS/资源对应。
- prefetch/预加载资源是否真的使用，以及打印 fail fonts 而非只看字体仓库 count。

### UI / 浏览器

- 检查 390px 移动与 desktop 两种布局的 scrollWidth。
- 检查 loading、empty、error、超长中文标题和全部主题。
- reduced-motion 问题还需验证 JS autoplay、carousel viewer 与路由过场状态，不是补一行 media query 就够。
- 空壳长时间不 hydration 先查 API session 恢复、listeners 和未取消的 Promises，而非强制 `styled` visibility 掩盖错误。
- 重复 panel/过场检查 create/close 对称条件及动画完成信号。

浏览器测试参考[测试](testing.md)；需要页面实际 interaction 时按现有 `ego-browser` 入口驱动，不能仅执行 fetch HTML 就称 UI 验收完成。

## 9. API、权限和上传

- 401/403 先区分认证、角色、对象拥有人和业务状态，别只是重试登录。
- session revoked/expired、用户 inactive 与 demo 禁用有独立逻辑。
- 私有上传不可依赖 URL 匿名访问，查看 private media helper、stream ticket 和权限路径。
- 上传失败区分 Content-Type、真实解码、像素/尺寸、空间、scope 和 path，勿放开安全检查。
- 邮件失败检查 `RESEND_API_KEY`/`MAIL_FROM` 和 email service 具体行为；测试不用真实长期凭据。

## 10. SQLite 与备份

- Database locked：先知道是否存在多个 writer、长 transaction 或未停止 API；busy_timeout 不是无限授权。
- 慢 SQL：检查 plan、selectivity、N+1 和网络重复，记录脱敏 SQL；不要附全文私密内容到 issue。
- SQLite restore：确认 DB_FILE、源文件、离线、WAL/SHM；使用 `--verify`/`--restore-drill` 创建证据，流程见[部署恢复](deployment-and-recovery.md)。
- 数据差异：区分业务数据库、HF library、temporary run、浏览器 cache，先确认自己查询的是哪一份。

## 11. 验证未发现的问题如何交接

记录：实际命令/URL、环境、预期/实际、相关 snapshot 和 runId 的非敏感部分、requestId、最近一步任何错误 JSON。不要共享管理 URL fragment、Authorization、Cookie、邮件或私有图片。

现有错误已经有 `status/code/message/recovery` 时保留其语义，不用“unknown error”替换为无价值信息。交接格式见[handoff](handoff.md)。
