# 002. `hf` 直接预览与统一管理核心

- 状态：Accepted — 项目硬约束整理
- 范围：人类使用、Agent 自动化、进程生命周期

## 背景

如果每启动网站都先进管理后台，需要理解端口、profile、API/SSR 和 PID，就把管理能力放在普通使用的必经之路上。若控制中心与 Agent 分别实现自己的服务启动逻辑，会产生重复构建、竞争端口、不能互见状态和停不干净的问题。

## 决策

```text
hf                  直接打开真实网站
hf ui               可选可视化控制
hf --agent          轻量启动/复用，JSON，不打开浏览器
hf refresh          显式刷新数据
hf status/logs/down 统一状态、诊断和停止
```

`HfCore` 负责编排 profile、SnapshotManager、ServiceManager、RunStateStore 和 EventBus；Control/CLI/兼容旧入口只调用同一核心。这种外部角色分层不能变成三套生命周期实现。

## 界面与安全

- 真实网站默认 6034，control UI 独立默认 6009。
- 控制中心不 iframe 嵌入网站，避免为显示效果放宽安全 headers。
- token、同源、Content-Type 和访问范围由 control server 校验。
- 关闭 control UI 不等于终止 previews；`down` 始终根据托管 process/run state 工作。
- LAN、强制 build、delete runs、服务PID等不是普通首页必经学习项。

## 进程与幂等

- 相同 profile、同代码同模式且三服务健康时 `up` 复用，不重复构建重启。
- start/refresh/restart/switch/down 受各自 lifecycle lock 保护。
- 端口 conflict 给可执行 recovery，不能终止全部 Node。
- 中间 job/current/latest/active 用明确字段，避免 Agent 混淆“已同步”和“已切换”。

## 实施参考

- `scripts/hf-cli.mjs`、`scripts/hf/core.mjs`、`services.mjs`、`run-state.mjs`、`control-server.mjs`。
- [CLI 与 Agent](../cli-and-agent.md)、[配置](../configuration.md)。

## 验证要求

人类与 Agent 两条入口、幂等复用、403/Origin/token、控制 UI 关闭后 down、端口冲突、生命锁、异常退出、Windows process group、日志脱敏。用当时实际结果更新 handoff，而不是让此 ADR 宣称测试完成。
