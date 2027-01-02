# AGENTS.md · Agent 工作入口

先读这一页就够了。不要试图一次读完 `docs/`：按下文“任务查表”只读相关专题，再用当前代码核实文档。

## 技术栈与入口

React 19 + React Router 7 SSR（`app/`、`src/`）+ 原生 Node HTTP API（`server/`）+ SQLite（`node:sqlite`）+ `hf` 预览工具链（`scripts/hf/`）。

任务看板与待评审决策统一维护在根目录 [`TODO.md`](TODO.md)；多人协作与 PR 流程见 [`docs/workflow/development.md`](docs/workflow/development.md)。

## 十条硬约束（违反任何一条都算做错）

1. **真实预览走 `hf` 直接打开网站。** Windows 可用 `hf.cmd`，POSIX 用 `./hf`。`hf ui` 才是控制中心。不把打开浏览器当作启停服务的前提。
2. **不用演示数据兜底。** 普通 `hf` 预览只用已验证的真实公开快照；没有有效快照就明确失败并提示 `hf refresh`。绝不自动 seed、塞 fixtures 或混入 demo 作品。
3. **区分预览与测试装置。** `scripts/isolated-preview.mjs`（`pnpm preview:isolated`）是隔离测试入口，会建测试身份或 fixtures，只用于测试，绝不代表普通预览行为。
4. **不碰生产数据与凭证。** 不擅自读写生产数据库、上传目录或密钥。开发和测试必须显式指定独立的临时 `DB_FILE` 与 `UPLOAD_DIR`。
5. **不用整库替换更新业务内容。** 把源站公开作品合入已有业务库，使用 `pnpm server:sync`（先只读预演，再停写 `--apply --offline`），保留本地账号与互动。
6. **权限在服务端校验。** 基础角色 `reader | author | admin` 之外，还有岗位 `editor | managing_editor | support | operations`（`staff_duties`）。岗位不会把 `users.role` 改成 admin；禁止自审；内部备注、私稿、私有图片绝不外泄。
7. **改后端契约先看两侧消费者。** 同时检查 `shared/contracts/`、服务端 route/service、SSR（`app/`）和客户端（`src/`）的读取方；私有接口必须 `private, no-store`。
8. **私有内容不进公开面。** 不进入公共 bundle、匿名缓存、截图、OpenAPI 示例、日志或文档。读者个人阅读时长/历史默认属于私有数据。
9. **交互与安全基线不让步。** 键盘可用、焦点可恢复、尊重 `prefers-reduced-motion`；不放宽 `frame-ancestors 'none'` 来 iframe 嵌入控制中心；不用 `window.confirm` 代替现有确认弹窗。
10. **不搞破坏式解法。** 不杀全部 Node 进程、不删库重置、不跳过/删除测试、不关闭鉴权、不用 `any` 或 `catch { return [] }` 掩盖错误、不顺手全仓格式化或升级全部依赖。

## 常用命令

```sh
# 人类 / 日常看真实网站（默认只读快照）
hf                              # 启动或复用预览并打开网站
hf --agent                      # 无浏览器、输出 JSON（同时检查退出码与 JSON status）
hf status --agent
hf logs --level error --agent
hf refresh --agent              # 显式联网同步新快照（不自动切换正在跑的预览）
hf down --agent                 # 停止受管预览
hf doctor --agent

# 应用开发（显式设置独立 DB_FILE 与 UPLOAD_DIR 后，开两个终端）
pnpm server:dev                 # API，默认 8787
pnpm dev                        # React Router 开发服务器，默认 5173

# 提交前按影响范围执行的检查
pnpm typecheck                  # 前端 / SSR / 共享契约类型
pnpm server:typecheck           # 后端类型
pnpm lint                       # oxlint
pnpm server:test                # 服务端测试（临时库）
pnpm build                      # 生产构建（test:budget 前必须先 build）
pnpm test:ssr                   # SSR 冒烟
pnpm test:hf                    # HF 工具链测试
```

完整测试矩阵和隔离浏览器测试方法见 [`docs/workflow/testing.md`](docs/workflow/testing.md)。

## 按任务查文档

| 任务类型 | 先读 | 主要源码入口 |
|---|---|---|
| 理解全局与目录 | [项目概览](docs/start/overview.md)、[系统架构](docs/system/architecture.md) | `app/`、`src/`、`server/`、`scripts/hf/` |
| 真实预览、快照、本机读者账号 | [真实预览](docs/start/preview.md)、[CLI 与 Agent](docs/start/cli.md) | `scripts/hf/` |
| 环境变量、profile、密钥 | [配置](docs/start/config.md) | `server/src/config.ts`、`scripts/hf/config.mjs`、`.env.example`、`server/.env.example` |
| SSR 页面、阅读器、翻页动效 | [前端与 SSR](docs/system/frontend.md) | `app/routes/`、`app/lib/`、`src/pages/ReaderPage.tsx`、`src/components/reader/`、`src/motion/` |
| 改 API、缓存、SSE、导入导出 | [后端与 API](docs/system/backend.md) | `server/src/routes/`、`server/src/services/` |
| 改表结构、审核发布、源站同步 | [数据与契约](docs/system/data.md) | `server/src/db/`、`shared/contracts/`、`scripts/hf/content-sync.mjs` |
| 登录、2FA、岗位、私有内容、注销 | [安全与权限](docs/system/security.md) | `server/src/lib/auth.ts`、`staff.service.ts`、`factor.service.ts`、`closure.service.ts` |
| UI 规范、控件、主题、截图 | [界面与内容](docs/system/ui.md)、[动效实验室](docs/system/motion-lab.md) | `src/components/ui/`、`src/index.css`、`src/config/` |
| 写作、投稿、审核、编辑工作台 | [数据与契约](docs/system/data.md)、[安全与权限](docs/system/security.md)、[TODO](TODO.md) | `submission.service.ts`、`editorial.service.ts`、`publication.service.ts`、`app/routes/editor.tsx` |
| 开发流程、分支与提交 | [开发规范](docs/workflow/development.md) | — |
| 跑哪些测试、怎么隔离 | [测试与验证](docs/workflow/testing.md) | `server/test/`、`scripts/*smoke*`、`package.json` |
| 部署、备份、恢复、上线 | [部署与恢复](docs/workflow/deployment.md) | `Dockerfile*`、`docker-compose.yml`、`deploy/`、`server/scripts/backup.ts` |
| 启动报错、数据不对、渲染异常 | [排障](docs/start/troubleshooting.md) | 先跑 `hf status --agent`、`hf doctor --agent` |
| 了解长期架构决策 | [ADR 索引](docs/decisions/README.md) | `docs/decisions/` |

## 修改与交付纪律

1. **先查任务认领与批次方向**：开始任务前检查 `TODO.md`、Issue 与 PR 列表，确认无人正在实现同一模块。优先推进 `TODO.md` 的「优先处理」部分；需要新增超出清单范围的改动时先在公开 Issue / PR 中讨论。
2. **优先扩展已有模块**：不新建第二套路由、数据层、生命周期、API 版本或鉴权方案。
3. **数据库变更向前兼容**：新表/新列用 `IF NOT EXISTS` / `ensureColumn` 模式；不在运行中 SQLite 事务里等待网络请求；考虑旧库升级、缓存失效和回滚顺序（一般先 API 后前端，回滚先前端后 API）。
4. **文档跟着代码走**：改了公开命令、环境变量、权限、契约或目录职责，同步修改对应专题。不要在文档里写死测试通过数量、PID、本机临时端口或任何密钥。
5. **“通过”必须来自本次实跑**：区分类型/lint、单测、服务端集成、构建与 SSR smoke、浏览器交互、人工/真机验收。没跑的项目明确写“未验证”及原因。
6. **交付说明简洁完整**：列出改动文件、行为变化、数据与兼容影响、实际运行的命令与结果、未验证部分、下一步。
7. **公开仓库脱敏与协作口吻**：本仓库公开可见且由多人通过 PR 协作。文档、commit、代码注释和 PR 描述均面向全体贡献者撰写，只写工程事实与公开 Issue/PR 引用；不写入私人沟通记录、对话摘录、面向特定个人的对话式称呼、私下信息来源描述或未脱敏路径与凭证。
8. **优先通过 PR 合并**：除非维护者明确指定直接推送，否则从 `master` 拉分支提交 PR 并等 CI 通过后再合并。
