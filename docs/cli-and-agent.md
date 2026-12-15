# CLI 与 Agent 接口

## 1. 入口

正常用户直接运行 `hf`。仓库根目录也提供 POSIX 的 `./hf` 和 Windows 的 `hf.cmd`。兼容 `pnpm hf ...`，但日常使用无此前缀要求。

```sh
hf --help
```

帮助所列能力是公开操作面的来源。HTTP 控制接口需要本地 token 与同源保护，Agent 不应绕过 CLI 自己拼管理 HTTP 调用。

## 2. 两个模式

### 人类模式

```sh
hf
```

启动/复用真实预览并打开浏览器。使用 `NO_OPEN=1` 或 `--no-open` 可只启动不弹浏览器。已有相同 profile、代码和健康服务时复用。

```sh
hf ui
```

在浏览器打开本地控制中心，管理不是默认启动网站的前置流程。

### Agent 模式

```sh
hf --agent
```

使用当前活动 profile 启动或复用真实预览，不打开浏览器并输出 JSON。它不启动控制中心、不等待用户确认、也不以动画和 readline 询问替代失败。

进程内仍可能按代码和 profile 执行构建创建所需的运行副本，须以 HTTP 健康结果而不是“进程存在”视为可用。

## 3. 公开操作

| 操作 | Agent 命令 | 主要语义 |
|---|---|---|
| 启动/复用 | `hf --agent` | 使用当前有效快照，返回 ready；不强制联网 |
| 刷新数据 | `hf --agent --refresh` 或 `hf refresh --agent` | `up --refresh` 兼容旧入口会构建并切换运行；独立 `refresh` 只发布新快照 |
| 状态 | `hf status --agent` | 返回快照、pending 快照和服务概况 |
| 日志 | `hf logs --agent` | 可选筛选，JSONL 每行一条 |
| 跟踪日志 | `hf logs --follow --agent` | 持续输出，适合单独调试；并非稳定业务任务常驻 |
| 停止 | `hf down --agent` | 停止受管进程、清理运行副本，保留有效快照 |
| 诊断 | `hf doctor --agent` | 配置、快照、构建、端口等诊断 |

建议稳定自动化用：

```sh
hf --agent
hf refresh --agent
hf status --agent
hf logs --service api --agent
hf down --agent
```

其他选项：`--profile <name>` 为一次调用选择配置；`--auto-ports` 允许启动冲突时自动分配；`--force-build` 强制重建。选项的实际效果应通过 `hf --help` 和相应 core 代码确认，不能误当每种操作都有全部开关。

### `refresh` 与 `up --refresh` 的关键区别

- `hf refresh --agent`：同步并原子发布最新快照，正在运行的旧预览保持原 ID，返回 `newSnapshotReady: true`、`restarted: false`。
- `hf up --refresh --agent`：旧兼容流程，在 `runUp` 内先同步，然后启动/`forceRestart` 运行服务，因此会切到新快照。
- 需要 Agent 显式完成“刷新且当前进程切换”时可使用上述兼容入口，其完整语义以实际 `up` payload 为准；普通日常不用每轮同步。

`hf sync` 目前也存在但不是推荐的新稳定自动化主接口；`internal-sync` 是管理器 spawning 后台 child 的内部协议，直接调用可能涉及锁 token，不要拿来替代 `refresh`。

## 4. 输出契约

### stdout 与 stderr

- 正常 `--agent` up/status/refresh/doctor 输出整体 JSON，不夹带人类欢迎文字。
- `logs --agent` 输出 JSONL，不是一份数组或跨行 pretty JSON。
- HF 受管错误以 `agent` 输出 JSON。命令内部 `internal-sync` 错误走 stderr，普通外部命令的 Agent 错误走 stdout。
- 调用方须同时检查**退出码、JSON 解析和 `status`**，不能以 stdout 非空视为成功。
- 忽略多余字段；按版本兼容处理新增字段，不把整段字符串日志直接当协议值。

### 启动成功：必要字段

`hf --agent` 的 `agentUpPayload` 提供：

- `schemaVersion: 1`
- `status: 'ready'`
- `alreadyRunning`：此次是否复用健康服务
- `profile`、`snapshotId`、`origin`
- `previewUrl`、`apiUrl`
- `services.api|ssr|gateway`，每项有 `status`、`port`、`pid`
- `runtime.readOnly`、`runtime.runId`

`alreadyRunning: true` 只表示服务复用，不表示“刚同步完”。PID 和端口是实时诊断信息，不是客户端永久配置。

### 状态

`hf status --agent` 顶层状态为：

| 值 | 含义 |
|---|---|
| `running` | 三个服务都 healthy |
| `notRunning` | 没有健康运行中的 HF 运行实例 |
| `syncing` | 快照同步任务活跃 |
| `building` | 生命周期构建/切换锁活跃并有已记录运行实例 |
| `error` | 已记录运行实例但至少一个服务 PID/健康异常 |

注意：stopped/degraded/healthy 是控制中心 `getStatusDetailed` 的另一层总体展示字段；不要把它与轻量 Agent `agentStatus` 顶层字段规则混写。

`status` 还包括：

- `snapshot`：当前选择快照，含 source/verification 等不同详细层中的信息，Agent 小结构含 ID、origin、verified 和 counts。
- `latestSnapshotId`：已发布最新指针对应的快照。
- `activeSnapshotId`：当前运行快照；未运行时可能为 null。
- `pendingSnapshot`：有新数据但旧预览保留时的 ID 与 diff。
- `services`、`previewUrl`、`apiUrl`、`profile`。

### 独立刷新结果

`hf refresh --agent` 返回 `snapshotId`、`previousSnapshotId`、`diff`、`previewUrl`、`activeSnapshotId`、`restarted`、`newSnapshotReady`、`alreadyRunning`、健康状态和服务状态等。

重点：`alreadyRunning` 这里指存在运行服务，**不意味着正在使用刚发布的快照**；要看 `activeSnapshotId`。使用控制界面切换，或明确选择旧 `up --refresh` 的生命周期。

### 日志

```sh
hf logs --agent
hf logs --service api --agent
hf logs --service sync --level error --agent
hf logs --request-id <id> --limit 200 --agent
```

服务为 `api|ssr|gateway|sync|control`。不指定默认 limit 为 100，当前 CLI 上限语义由参数和 store 决定；follow 时需由调用者设置超时或正确终止。普通日志查询成功但没有匹配记录时，可以是空输出，不等于这个服务不存在。

每行可能包含 `time`、`service`、`level`、`message`、`requestId` 等结构性信息。日志是诊断材料，不应携带 Authorization、Cookie、token 或请求体；发现泄漏应作为缺陷处理。

## 5. 退出码与恢复

| 退出码 | 分类 |
|---|---|
| 0 | 操作成功或查询完成 |
| 2 | 配置、快照、请求、权限或环境失败 |
| 3 | 服务启动失败、内部或未预期异常 |
| 4 | 生命周期锁已由其他操作占用 |

Agent 不要重复执行写操作来“试探锁”。锁冲突先查询状态，再决定等待或重试。

错误形状为：

```json
{
  "status": "error",
  "code": "PORT_IN_USE",
  "message": "...",
  "recovery": {
    "command": "hf --agent --auto-ports",
    "message": "..."
  },
  "details": {}
}
```

`recovery` 可能是 `{ command }`、`{ command, message }` 或不存在；`details` 是可选调试字段。建议常见处理：

| code | 处理方向 |
|---|---|
| `SNAPSHOT_NOT_FOUND` | 显式同步 `hf refresh --agent`，不要 seed |
| `SNAPSHOT_INVALID` | 查看 verification/errors，重验或回滚已验证版本 |
| `PORT_IN_USE` | 使用自动端口或处理指定占用进程，勿杀所有 Node |
| `CONFIG_INVALID` | 检查 profile 字段、路径、端口和 max/min 约束 |
| `LOCKED` | 查询状态，等待既有同步/重启完成 |
| `SERVICE_FAILED` | 查询日志细节与健康状况，改用原始原始 trigger 诊断 |
| `SYNC_FAILED` | 检查 sync 日志；有效旧快照一般可继续用，不丢旧产物 |

`recovery.command` 应由调用者结合当前场景解释，不默认跨机器、无确认地执行破坏性操作。

## 6. 推荐调用顺序

### 启动并测试站点

```sh
hf --agent
pnpm test:ssr
# 或按目标页面进行客户端验证
```

SSR smoke 利用已有的启动环境还是自行启动由其脚本决定，必须读脚本与 env，不默认它会复用 HF。

### 检查异步刷新

```sh
hf refresh --agent
hf status --agent
```

区分“last sync failure”、“running”、“pending”和“active health”。需要手动进一步切换时优先 control UI，不能凭 `latest` 写入就宣称阅读页已换新数据。

### 停止与排错

```sh
hf logs --level error --agent
hf doctor --agent
hf down --agent
```

不需要先打开控制中心才能停止；关闭 UI，管理进程也要按各自生命周期理解。
