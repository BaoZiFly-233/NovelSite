# 海风团文档中心

这里同时服务使用者与开发 Agent。根目录的 `README.md` 保留为项目图文展示；`AGENTS.md` 是开发任务默认入口。本文档负责导航，不重复各专题的完整步骤。

## 快速入口

- [准备环境与开始开发](development.md)
- [运行真实网站预览](preview-and-snapshots.md)
- [Agent 无界面操作网站](cli-and-agent.md)
- [新成员理解架构](architecture.md)
- [修改后应执行哪些检查](testing.md)
- [查看当前交接状态](handoff.md)
- [海风团 3.0 任务与验收](roadmap.md)
- [后续功能与验收清单](../TODO.md)

所有命令以当前代码实际支持为准。主命令是直接 `hf`，不是默认 `pnpm hf`；pnpm 用于依赖安装、开发和项目测试脚本。

## 一、读者与使用

- [真实预览与快照](preview-and-snapshots.md)：启动、同步、只读、离线、回滚、运行副本和控制中心。
- [CLI 与 Agent](cli-and-agent.md)：公开命令、JSON/JSONL、退出码和错误恢复。
- [配置](configuration.md)：profile、路径、端口、环境变量和密钥。
- [排障](troubleshooting.md)：端口、快照、服务、数据、构建、渲染、日志问题的处理。
- [UI 与内容](ui-and-content.md)：功能导览、界面规范、截图画廊与素材说明。

## 二、开发接手

- [架构与代码地图](architecture.md)
- [开发手册](development.md)
- [前端与 SSR](frontend.md)
- [动效实验室与社区组件对比](motion-lab.md)
- [后端与 API](backend.md)
- [数据、数据库与契约](data-and-contracts.md)
- [安全与权限](security-and-permissions.md)
- [测试与验证](testing.md)

## 三、运行、交付与维护

- [部署与恢复](deployment-and-recovery.md)
- [贡献流程](contributing.md)
- [当前交接](handoff.md)
- [设计决策索引](decisions/README.md)
- [ADR 模板](decisions/template.md)

## 四、事实来源

文档只解释概念、职责和流程；具体行为以下列文件为实现依据。冲突时先核实当前实现、当前测试和最终需求，不机械相信旧说明或聊天结论。

| 主题 | 事实来源 |
|---|---|
| 真实站点入口 | `hf`、`hf.cmd`、`scripts/hf-cli.mjs`、`package.json` |
| 快照与服务生命周期 | `scripts/hf/snapshots.mjs`、`services.mjs`、`core.mjs`、`run-state.mjs` |
| 预览配置与隐私 | `scripts/hf/config.mjs`、`control-server.mjs`、`errors.mjs` |
| OpenAPI 与业务路径 | 运行中的 `/api/openapi.json`、`server/src/routes/`、`server/src/services/` |
| SSR 路由和页面元信息 | `app/routes.ts`、`app/routes/`、`app/lib/` |
| 公共数据契约 | `shared/contracts/`、`src/types/`、服务端 route/service |
| SQLite 业务结构 | `server/src/db/schema.ts`、`client.ts`、相关服务与迁移逻辑 |
| UI、字体、动效和阅读器 | `src/index.css`、`src/components/`、`src/hooks/`、`app/root.tsx` |
| 配置与部署 | `server/src/config.ts`、两级 `.env.example`、`docker-compose.yml`、`deploy/` |
| 验证方式 | `package.json`、`server/test/`、`scripts/*smoke*` 与验证脚本 |
| 当前进度和未完成事项 | [交接](handoff.md)，不从已通过的旧检查反推新功能完成 |

## 五、常用任务路径

| 任务 | 最少阅读序列 |
|---|---|
| 修改作品详情 | 架构 → 前端 → 数据契约 → 对应 route/page/service/test |
| 修改阅读器 | 前端 → UI → 章节 reader contract → 阅读 hooks → 浏览器验证 |
| 新增 API | 后端 → 数据契约 → 权限 → 服务端测试 → OpenAPI |
| 修改数据库 | 数据契约 → schema/service → 备份边界 → 迁移和回归测试 |
| 修改启动器 | 真实预览 → CLI → 配置 → core/snapshot/runtime → Agent 验证 |
| 修复权限问题 | 安全权限 → 相关 API/UI → 正负权限测试 |
| 发布上线 | 配置 → 测试 → 部署恢复 → 备份和回滚清单 |

## 六、文档约定

每篇文档都尽量给出目的、边界、工作流和事实源码。命令分为以下类别：

- **人类入口**：打开真实网站或控制中心。
- **Agent 接口**：无交互 JSON/JSONL，适合稳定调用。
- **开发命令**：用于调试、构建和验证。
- **生产操作**：可能影响持久化业务数据，必须确认环境和备份。
- **内部实现**：不作为外部稳定契约，例如 `hf internal-sync`。

### 状态标签

- `已实现`：当前代码支持的流程，引用实际实现或验证。
- `兼容入口`：用于旧习惯或旧测试，最终共用同一核心。
- `实验/诊断`：按场景手动启用，不能默认进入普通用户流程。
- `规划/待测试`：不在已实现章节中冒充可用能力。

### 维护纪律

- 链接使用相对路径，支持离线检索。
- 不把完整 OpenAPI、schema DDL 或大段代码复制进 Markdown。
- 不把固定作品数、一次性的测试通过数、实时 PID、过期时间和本机路径写成永久事实。
- 不记录控制 token、Cookie、Authorization、密码、私有审核材料或生产备份。
- 功能与文档同一次修改更新；失败和未验证范围必须显式说明。

## 七、根 README 和截图

根 `README.md` 是产品展示入口，不承担架构说明。`docs/screenshots/` 是它引用的图片资源，不属于可删除的旧 Markdown 文档；更新传达信息时不要破坏这些资源路径。[完整界面与素材说明](ui-and-content.md) 另行维护。
