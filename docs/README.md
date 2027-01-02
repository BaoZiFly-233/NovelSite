# 文档地图

这里的文档按**工作场景**分四组，各部分职责不重叠，供维护者、协作者、外部贡献者以及 AI 助手共同使用，不需要从头读到尾。

## 第一次来，按这个顺序读

1. 看当前待办事项 → 根目录 [TODO](../TODO.md)。
2. 想让 Agent 安全接管开发 → 根目录 [AGENTS.md](../AGENTS.md)（硬约束 + 任务查表）。
3. 想在自己电脑上把网站跑起来 → [项目概览与运行方式](start/overview.md)。

## 目录结构

```text
docs/
├── start/        起步与运行：把网站跑起来、看真实数据、调配置、查报错
├── system/       系统与架构：改页面、接口、数据库、权限前查这里
├── workflow/     开发与交付：写代码规矩、测试矩阵、部署与备份恢复
├── decisions/    设计决策（ADR）：长期架构约束（只增不改）
└── screenshots/  界面截图资源（根 README 与 ui.md 引用，不要改名或删除）
```

### A. 起步与运行（`start/`）

| 文档 | 什么时候读 |
|---|---|
| [项目概览与运行方式](start/overview.md) | 刚接手项目；搞不清 `hf`、`pnpm dev`、`pnpm server:dev`、`pnpm preview:isolated` 的区别 |
| [真实预览与快照](start/preview.md) | 浏览公开内容、理解只读与运行副本、本机读者账号与快照切换 |
| [CLI、调试台与 Agent 接口](start/cli.md) | 使用 `hf` 命令、终端调试台、`hf ui` 控制中心，或解析 `--agent` JSON |
| [配置、环境变量与密钥](start/config.md) | 新增环境变量、配 `DB_FILE`/邮件/2FA 密钥、配 HF profile、端口或目录覆盖 |
| [排障手册](start/troubleshooting.md) | 端口占用、快照报错、SSR 503、登录串号、样式动效异常或 SQLite locked |

### B. 系统与架构（`system/`）

| 文档 | 什么时候读 |
|---|---|
| [系统架构与代码地图](system/architecture.md) | 理解 SSR、客户端、API、SQLite 和预览工具如何协作，代码该放哪一层 |
| [前端与 SSR](system/frontend.md) | 改路由 loader、页面渲染、公开缓存、会话恢复、阅读器翻页/位置或动效 |
| [后端与 API](system/backend.md) | 改 API 路由/服务、SQL 事务、缓存失效、SSE、上传与导入导出、后台任务 |
| [数据与契约](system/data.md) | 改表结构、草稿/修订/公开投影模型、岗位与书架表、源站增量同步、`shared/contracts` |
| [安全与权限](system/security.md) | 改登录、2FA、会话、角色与岗位、私有媒体、注销审核或任何权限判断 |
| [界面、内容导览与素材](system/ui.md) | 查页面入口、主题/字体/控件规范、可访问性要求、截图画廊和素材许可 |
| [动效实验室](system/motion-lab.md) | 选型或升级 UI 动效组件（Language Lit 等），跑 Storybook 对比 |

### C. 开发与交付（`workflow/`）

| 文档 | 什么时候读 |
|---|---|
| [开发规范与协作流程](workflow/development.md) | 开始一个任务、公开仓库脱敏、分支与 PR、写文档和准备交付 |
| [测试与验证](workflow/testing.md) | 决定这次改动要跑哪些检查、跑隔离浏览器测试、解释每项测试证明什么 |
| [部署、备份与恢复](workflow/deployment.md) | Docker/nginx 上线、业务库备份恢复、把源站新作品合入线上业务库、上线核验 |

### D. 设计决策（`decisions/`）

- [ADR 索引与写法](decisions/README.md)：跨模块、长期影响的决策为什么这样定。
- 永久待办与当前任务看根目录 [TODO](../TODO.md)，不写进 ADR 里冒充已拍板。

## 事实冲突时信谁？

文档是地图，不是法律。当文档与代码不一致时，按下面的顺序核实，并顺手修正文档：

1. **数据库结构与约束**：`server/src/db/schema.ts`、`server/src/db/client.ts` 与迁移测试。
2. **公开接口与权限**：`server/src/routes/*.ts` 的路由 meta、`server/src/lib/http.ts`、对应 `services/*.ts`，以及运行时 `/api/openapi.json`。
3. **跨端契约**：`shared/contracts/`、调用它的 `app/` 与 `src/`。
4. **预览与配置**：`scripts/hf/config.mjs`、`scripts/hf/core.mjs`、`scripts/hf/snapshots.mjs`、`server/src/config.ts`。
5. **测试断言**：`server/test/`、`scripts/*.test.mjs`、`scripts/*smoke.mjs`。
6. **文档与 TODO**：解释意图和边界；若写错了，直接改正。

## 维护文档的约定

- **一类事只在一个地方讲透**：例如所有环境变量只在 `start/config.md` 列全表，其他文档只链接不复制。
- **不写会过期的东西**：不写固定测试通过数、实时 PID、本机临时端口、控制 token、密码、Cookie 或私有审核内容。
- **面向公开读者与团队**：使用中性工程语言，面向所有贡献者公开，不写入私人对话内容、特定个人指向或内部沟通细节。多人协作、任务认领与 PR 规范见[开发规范与协作流程](workflow/development.md)。
- **ADR 不重写历史**：被推翻的决策写新 ADR 标 `Superseded`，旧 ADR 状态改为 `Superseded by NNN`（正文保留历史）。
- **链接全部用相对路径**：保证离线 clone 也能点击跳转；为可读性优先保持当前分类目录（`start/`、`system/`、`workflow/`），不随意再移动文件。
