# CLI、调试台与 Agent 接口

这篇是 `hf` 的命令手册，面向**人类日常使用**和**自动化脚本 / Agent 调用**两类读者。实现入口为 `scripts/hf-cli.mjs` 与 `scripts/hf/`（共享同一个 `HfCore`，不存在三套启动逻辑）。

## 1. 入口形式

- 已加入 PATH：`hf`。
- 仓库根目录直接运行：Windows 用 `hf.cmd`（或双击 `启动海风文库.cmd`），macOS/Linux 用 `./hf`。
- 兼容旧命令 `pnpm hf ...` 和 `pnpm preview`，但文档示例默认使用无前缀的 `hf`。
- 查看当前版本支持的完整参数：`hf --help`。

## 2. 人类模式：直接开网站与调试台

```sh
hf
```

在交互式终端中，`hf` 会启动或复用健康预览、自动打开浏览器，并停留在**终端调试台**（TUI）。

| 需求 | 命令或方式 |
|---|---|
| 启动网站并留在调试台 | `hf` |
| 启动网站但不开浏览器 | `hf --no-open`（或环境变量 `NO_OPEN=1`） |
| 只连接已在运行的调试台 | `hf tui`（不会自动重启服务） |
| 输出一次文本结果后退出，不留 TUI | `hf --plain`（兼容 `hf up`） |
| 非交互管道环境 | 自动按纯文本处理，不进入交互界面 |
| 打开浏览器可视化控制中心 | `hf ui`（默认 `http://127.0.0.1:6009/#token=...`） |

### 调试台常用操作

输入 `/` 开始输入命令，`Tab` 补全，`Esc` 返回，`?` 查看帮助，`Ctrl+P` 打开命令面板，`Ctrl+F` 搜索日志。破坏性动作（重启、重建、切快照、停服）会要求按 `Y` 确认，`N` 或 `Esc` 取消。

| 操作 | 命令 |
|---|---|
| 看健康状态 / 全面诊断 | `/status`、`/doctor` |
| 筛选日志 | `/logs`、`/logs error`、`/logs api warn`、`/logs id:<requestId>` |
| 重启某个服务或全部 | `/restart api`、`/restart ssr`、`/restart gateway`、`/restart` |
| 强制重新构建并重启 | `/build` |
| 联网同步新快照（保留旧预览） | `/refresh` |
| 查看并切换已验证快照 | `/snapshot`（上下选择有效快照后回车） |
| 停止预览并清理运行副本 | `/stop`（`latest` 快照本身保留） |
| 退出调试台但保留后台服务 | `Q`、`/quit` 或 `Ctrl+C` |

### 浏览器控制中心（`hf ui`）边界

- 只是本地辅助管理界面，关闭浏览器标签页**不会**停止正在运行的预览服务。
- 关掉控制中心 server 进程也不会杀掉已独立运行的 API/SSR/gateway；`hf down` 始终按受管进程状态工作。
- 网站与控制中心的 `frame-ancestors` 安全隔离是刻意的，控制中心**不会**用 iframe 嵌入预览网站，也不要为了好看去改 CSP。
- 管理 URL 的 token 在 URL `#fragment` 中；不要把带 token 的完整控制链接写进文档、截图、日志或公开讨论内容。

## 3. Agent 模式：JSON / JSONL 协议

给脚本或 Agent 用，所有命令加 `--agent`：

```sh
hf --agent                        # 启动或复用预览（不联网拉新数据、不开浏览器、无交互）
hf refresh --agent                # 联网同步并发布新快照（默认不重启当前运行实例）
hf status --agent                 # 查询状态
hf logs --service api --agent     # 查询日志（JSONL，每行一个 JSON 对象）
hf down --agent                   # 停止受管进程并清理运行副本
hf doctor --agent                 # 诊断
```

实用选项（具体是否适用于每个子命令以 `hf --help` 为准）：
- `--profile <name>`：本次调用使用指定 profile（如 `HF_PROFILE=real-lab`）。
- `--auto-ports`：默认端口被占用时自动分配空闲端口。
- `--force-build`：强制重新构建再启动。

### 调用纪律（务必遵守）

1. **同时检查三样东西**：进程退出码、stdout 能否被 `JSON.parse` 解析、`status` 字段是否为 `'ready'`（查询类看对应状态）。stdout 非空不代表成功。
2. **`logs --agent` 是 JSONL 不是 JSON 数组**：逐行解析；某次筛选结果为 0 条时输出可以为空，这是正常成功。
3. **`--follow` 日志流会常驻**：脚本调用要设置超时或主动终止，别把它当一次性命令死等。

### 启动返回的关键字段（`hf --agent`）

- `status: 'ready'`、`schemaVersion: 1`
- `alreadyRunning`：本次是否复用了已经健康的实例（复用不代表数据刚刷新）
- `snapshotId`、`origin`、`profile`
- `previewUrl`、`apiUrl`
- `services.api / ssr / gateway`（各自含 `status`、`port`、`pid`）
- `runtime.readOnly`、`runtime.runId`

### 状态查询（`hf status --agent`）顶层 `status` 取值

| 值 | 含义 |
|---|---|
| `running` | API、SSR、Gateway 三个服务都健康 |
| `notRunning` | 没有健康的受管运行实例 |
| `syncing` | 有快照同步任务正在执行 |
| `building` | 生命周期锁中有构建/切换任务 |
| `error` | 有登记的运行实例，但至少一个服务 PID 或健康检查异常 |

配合判断快照切换进度：
- `latestSnapshotId`：最新发布的快照 ID。
- `activeSnapshotId`：当前正在运行的快照 ID。
- `pendingSnapshot`：已同步好但还没切换过去的快照与差异摘要。

### `refresh` 和 `up --refresh` 的区别（容易踩坑）

- `hf refresh --agent`：只同步、校验并发布新快照。**返回 `newSnapshotReady: true`、`restarted: false` 时，正在运行的预览还在用旧快照**。想让运行实例切过去，再执行一次 `hf --agent` 或在调试台 `/snapshot` 切换。
- `hf up --refresh --agent`：兼容入口，会在同一个 `up` 流程里先同步再启动/重启运行服务，因此会直接切到新快照。

`hf internal-sync` 是管理器 spawn 子进程用的内部协议（涉及锁 token），不要直接当外部接口调用。

### 日志查询

```sh
hf logs --agent --limit 200
hf logs --service api --level error --agent
hf logs --request-id <id> --agent
hf logs --follow --agent
```

`--service` 支持 `api | ssr | gateway | sync | control`。日志中不应包含 Cookie、Authorization、token 或请求体；发现泄漏应按安全缺陷处理，不要在公开 issue 里转发敏感日志。

## 4. 退出码与错误 JSON

| 退出码 | 含义 | 典型处理 |
|---|---|---|
| `0` | 成功或查询完成 | — |
| `2` | 配置、快照、权限、端口或环境失败 | 按返回的 `code` 处理 |
| `3` | 服务启动失败或未预期异常 | 看 `hf logs` 与 `hf doctor` |
| `4` | 生命周期锁被其他操作占用 | **不要死循环重试写操作**；先 `hf status --agent` 看是不是正在同步/构建 |

典型错误结构：

```json
{
  "status": "error",
  "code": "PORT_IN_USE",
  "message": "……",
  "recovery": { "command": "hf --agent --auto-ports", "message": "……" },
  "details": {}
}
```

常见 `code` 速查：

| code | 怎么处理 |
|---|---|
| `SNAPSHOT_NOT_FOUND` | 显式执行 `hf refresh --agent`；不要 seed |
| `SNAPSHOT_INVALID` | 看验证错误与 sync 日志；修复来源或重拉，必要时切回上一份已验证快照 |
| `PORT_IN_USE` | 加 `--auto-ports` 或确认指定占用进程；禁止 kill 全部 Node |
| `CONFIG_INVALID` | 检查 profile 字段、端口范围和自定义 env 文件路径 |
| `LOCKED` | 先查 `status`；等待正在进行的同步/重启完成（退出码 4） |
| `SERVICE_FAILED` | 读取对应服务错误日志与 `hf doctor`，修复原因后再启动 |
| `SYNC_FAILED` | 看 `sync` 日志；原有有效快照和运行中的预览一般不受影响，不要删它们 |
