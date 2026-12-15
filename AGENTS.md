# 项目 Agent 工作入口

本文件是开发任务的默认入口，不是功能规格大全。先确定类型，再只读必要专题与源码。

## 一、不可违反的基本约束

1. **普通真实预览使用 `hf`，直接打开网站。** `hf ui` 才进入控制中心。
2. **不以演示数据兜底。** 普通预览不得为了“能打开”而自动 seed、插入 fixtures 或混入 demo 作品。没有有效真实快照时明确失败，提示 `hf refresh`。
3. 默认真实只读；临时调试写入运行副本。`scripts/isolated-preview.mjs` 是专门的测试入口，可能创建固定测试身份，不能当作普通预览流程。
4. 不擅自读写生产数据库、上传目录或任何凭证。开发和测试应显式设置独立的 `DB_FILE`、`UPLOAD_DIR`。
5. 不以重置数据库、杀光 Node 进程、忽略类型检查、删除测试或放开鉴权来解决问题。
6. 修改后端契约将同时影响 SSR 和客户端；先读 `shared/contracts/` 两侧消费者。
7. 私有内容不得进入公共 bundle、匿名缓存、截图、OpenAPI 示例或日志。
8. 控制中心和真实网站分离。不得为了 iframe 嵌入而放宽现有 `frame-ancestors 'none'`。
9. 动效、弹层、阅读器和编辑器须保持键盘可用，并尊重 `prefers-reduced-motion`。
10. 不为局部任务进行无关的 UI 重构、框架迁移或大规模依赖更换。

## 二、按任务查文档

| 要做什么 | 先读 |
|---|---|
| 理解模块关系或接手项目 | [架构](docs/architecture.md)，[开发手册](docs/development.md) |
| 修改 SSR、页面、阅读器、交互 | [前端](docs/frontend.md)，[UI 与内容](docs/ui-and-content.md) |
| 修改 API、服务、缓存、SSE | [后端](docs/backend.md)，[数据与契约](docs/data-and-contracts.md) |
| 修改账号、作者、私有内容或管理员权限 | [安全与权限](docs/security-and-permissions.md) |
| 修改真实预览、同步、运行副本 | [真实预览与快照](docs/preview-and-snapshots.md)，[CLI 与 Agent](docs/cli-and-agent.md) |
| 新增环境变量、profile 或端口 | [配置](docs/configuration.md) |
| 部署、备份与恢复 | [部署与恢复](docs/deployment-and-recovery.md) |
| 排查启动、数据、渲染问题 | [排障](docs/troubleshooting.md) |
| 决定检查范围或解释失败 | [测试与验证](docs/testing.md) |
| 结束阶段开发或转给别人 | [交接](docs/handoff.md)，[贡献流程](docs/contributing.md) |

[文档索引](docs/README.md) 还列出了事实来源和专题之间的关系。

## 三、常用入口

由仓库提供直接 `hf` 入口；根目录不要求输入 `pnpm hf`。未设置全局命令时，Windows 可使用 `hf.cmd`，POSIX 环境使用 `./hf`。

```sh
hf                              # 启动/复用真实预览并打开网站
hf --agent                      # 无浏览器、无交互，输出 JSON
hf ui                           # 可选控制中心
hf refresh --agent              # 显式联网刷新真实公开数据
hf status --agent               # 状态查询
hf logs --agent                 # JSONL 日志
hf down --agent                 # 停止受管服务
hf doctor --agent               # 诊断
```

Agent 不把浏览器操作作为启停服务的前提。不要把 `internal-sync` 当稳定公开接口。

开发应用（不用 `hf` 时）：

```sh
pnpm install --frozen-lockfile
pnpm server:dev
pnpm dev
```

两者需要独立终端；并明确配置开发用的数据目录。

## 四、修改流程

1. 阅读相关文档、源码和现有测试；用当前代码确认文档是否仍然成立。
2. 先明确目标数据区、契约兼容性和可回滚路径。
3. 优先修改现有模块，避免产生第二套生命周期、路由、接口或数据层。
4. 保持 diff 聚焦；不夹带无关重排、格式化或旧演示数据。
5. 依据 [测试矩阵](docs/testing.md) 执行实际验证。
6. 涉及公开命令、配置、协议、架构或工作流时同步文档。
7. 交付时列出修改文件、实际运行过的检查、尚未验证部分、已知问题和下一步。

## 五、声明结果时的纪律

- “通过”必须来自本次实际运行，不引用聊天历史或旧测试数量。
- 区分 lint/typecheck、单元与集成测试、SSR smoke、浏览器交互和人工验收。
- `pnpm server:test` 不能证明 UI 和 SSR 正常；成功 launch 也不等同数据正确。
- Agent 命令失败应按退出码与 JSON `code` 判断，不能只搜日志文字。
- 发现问题但尚未修复时，写明复现步骤和影响范围；不得标成已完成。
- 不在文档中记录实时 PID、控制 token、密码、Cookie 或本机临时占用端口。

## 六、仓库关键位置

- `app/`：React Router 7 SSR 路由、服务端请求、缓存与安全响应。
- `src/`：客户端页面、组件、交互 hooks、API 客户端、主题和动效。
- `server/src/`：Node HTTP API、业务服务、SQLite、鉴权、任务和监控。
- `shared/contracts/`：跨端契约及内容规则。
- `scripts/hf-cli.mjs`、`scripts/hf/`：唯一真实预览管理核心。
- `server/test/`、`scripts/*smoke*`：现有测试和行为验证。
- `docs/`：专题说明、运行手册、设计决策和阶段交接。
