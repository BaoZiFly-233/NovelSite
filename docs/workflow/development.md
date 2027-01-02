# 开发规范与协作流程

本文说明从认领任务、分支协作、PR 评审到文档同步与交付的完整规矩，适用于所有维护者、协作者、外部 PR 贡献者以及 AI 助手。

## 1. 公开仓库与多人协作前提

### 公开可见与信息脱敏

本仓库在 GitHub 公开可见，任何提交进仓库的内容（代码、注释、Markdown 文档、commit message、PR 标题与描述、测试数据、截图）都会公开给所有人。因此必须遵守：

- **不写入私人语境**：不粘贴私人聊天记录、沟通软件截图或对话摘录；不描述个人关系或私人分工；不用面向特定个人的对话式称呼，也不把私下交流作为结论来源写在正文里。
- **协作结论落在公开载体**：方案讨论和设计理由写进公开的 Issue 或 PR 描述/评论中。文档里需要引用历史结论时，引用公开 Issue 编号或 PR 链接，不引用私下聊天记录。
- **凭证与路径脱敏**：绝不提交真实密码、API Key、token、Cookie、TOTP secret、用户邮箱列表、生产数据库或未脱敏用户数据。文档示例中的路径使用通用占位（如 `/tmp/novelsite-dev`、`/path/to/data`）或示例域名（`example.com`），不写真实个人目录名。
- **测试截图与 fixture**：只用隔离环境的虚构测试账号和公开/测试内容，不含私人通知、邮箱地址或审核内部备注。

### 分支、PR 与合并规则

不论是有仓库写权限的协作者还是 fork 后提交的外部贡献者，默认统一走 **Pull Request** 流程（不直接在 `master` 上做大段未经评审的改动）：

1. **同步基线**：从最新 `origin/master`（或 fork 同步后的 `main`/`master`）切出主题分支，命名如 `feat/<short-name>`、`fix/<short-name>`、`docs/<short-name>`。
2. **认领防撞车**：从根目录 [TODO](../../TODO.md) 选任务（优先第一批）。开工前查该条目及 Issue/PR 列表是否已有人在做；有则先沟通分工或领取其他子任务，不要平行重写同一模块。优先认领清单「优先处理」部分的任务，新增其他需求建议先提公开 Issue 讨论。
3. **小步聚焦**：一个 PR 解决一个明确问题（一个 bug、一个功能切片或一次文档调整），不夹带全仓格式化、换行符重排或无关依赖升级。
4. **提交前本地验证**：跑与改动匹配的测试和 `typecheck`/`lint`（选择矩阵见 [testing.md](testing.md)）。
5. **发起 PR**：推送到分支后向 `master` 发起 PR。标题简洁并带范围（如 `fix(editorial): ...`），正文包含：
   - 改动内容与动机（写工程问题本身，不写私人对话背景）；
   - 关联的 TODO 编号、Issue 编号（如有）；
   - 数据库/配置/契约变更与回滚顺序；
   - 文档更新说明；
   - 本次实际运行的检查命令和结果，以及明确列出的未验证项。
6. **CI 门禁**：仓库 `.github/workflows/ci.yml` 会在 PR 和 `master` push 时自动运行：
   - `pnpm lint`
   - `pnpm test:contrast`
   - `pnpm typecheck` 与 `pnpm server:typecheck`
   - `pnpm build`、`pnpm test:ssr`、`pnpm test:budget`
   - `pnpm test:performance`
   - `pnpm server:test`
   - `pnpm test:hf`

   合并前这些 CI 检查必须通过（不通过 `--admin` 强推绕过）。涉及浏览器交互、阅读器动效、权限或邮件/审核流程的改动，还需要在 PR 中附上对应专项测试或人工验证记录。
7. **评审与合并**：由维护者或其他评审者在 PR 中提出 review 意见；分歧在 PR 讨论中解决。评审和 CI 都通过后由维护者合并（或按仓库权限约定合并）。合并后在 `TODO.md` 勾选对应任务（也可在实现 PR 中同步勾选并附证据说明，减少二次 PR）。

## 2. 动手前先回答的 6 个问题

1. **任务边界确认了吗？** 先看根目录 [TODO](../../TODO.md)，优先认领「优先处理」部分的任务，确认改动范围与验收标准。
2. **改的是哪份数据？** 本地开发临时库、隔离测试库、HF 运行副本，还是业务生产库？（正常开发只允许前三种。）
3. **契约会影响谁？** 改了 `shared/contracts/` 或服务端响应字段时，列出 `server/`、SSR `app/`、客户端 `src/` 两侧所有消费文件。
4. **权限在哪一层拦？** 服务端哪个 route meta / service 函数检查登录、角色、岗位和资源归属？前端隐藏按钮永远只是体验优化。
5. **兼容与回滚怎么做？** 旧数据库能不能平滑升级？新 API 和旧前端混跑会不会报错？回滚先退哪一端？
6. **最小验证集是什么？** 对照 [测试矩阵](testing.md) 选出本次必须跑的命令，写代码前先想好验收断言。

## 3. 本地 Git 提交习惯

- 开始任务前先看 `git status --short --branch`：工作区有别人或未提交的改动时，先弄清楚归属，不要覆盖或顺手 `git checkout .` 清掉。同步线上前若有未提交改动，用 stash 或先提交保护，快进后再恢复并处理冲突。
- **小步、聚焦的 commit**：一个 commit 只做一件事（例如“修复漫画修订接口”与“重构目录样式”分开提交），方便 review 和单独 revert。不要夹带全仓格式化、无关文件换行符变化或未使用的依赖升级。
- commit message 建议用简洁英文或项目惯用格式（`<type>(<scope>): <summary>`，如 `fix(editorial): allow comic chapter revisions`），正文可简述行为变化与兼容影响。不要在 commit message 里写密码、token、私有链接或内部凭据。
- 分支：小改动在功能分支开发（如 `fix/xxx`），合回 `master` 前跑对应测试；若团队约定直推 `master`，也先本地确认测试和构建通过再 push（推送前询问或确认当前任务授权）。

## 4. 修改原则

- **扩展现有抽象，不另起炉灶**：
  - 新页面挂到现有路由体系（`app/routes.ts`），API 挂到现有分域路由文件或对应的领域路由（同一领域不新建平行路由文件）。
  - 业务逻辑放 `server/src/services/`，不要从 `src/` 或 `app/` 直接拼 HTTP 处理细节。
  - 组件、弹窗确认、toast 样式复用 `src/components/ui/` 现有件。
- **代码风格**：
  - 遵循周边代码的 TypeScript / ESM 写法（`import ... from '...'`、函数式 React、hooks）；不为了省事引入 `any`、`@ts-ignore` 或 `eslint-disable` 大片跳过规则。
  - 不在 `catch` 里直接 `return []` 或静默忽略错误来掩盖接口失败；用户操作失败给可恢复提示，后台失败写带 `requestId` 的错误日志。
  - 常量集中管理：超时、分页上限、文案长度限制放共享契约或服务常量，不散落魔法数字。
- **不随意加依赖**：加包前确认现有依赖（`fflate`、`otpauth`、Base UI、Embla、zustand 等）是否已经能做。加依赖要考虑 Windows 兼容性、原生编译、包体积预算（`test:budget`）、许可证和锁文件更新（`pnpm install` 更新 `pnpm-lock.yaml`，不用 npm/yarn 混装）。

## 5. 数据、接口与 UI 修改细则

### 后端 / 数据库

- SQL 全部参数化；新查询评估索引与分页，不造成 N+1。
- 新表/新列用幂等方式加入初始化流程（`IF NOT EXISTS` / `ensureColumn`），写迁移测试（旧库带数据升级）。
- 多步写保持一致的放进同一个同步 `transaction()`；事务中不 `await` 网络；外部通知/邮件走 `afterCommit` 或事务后逻辑。
- 新表写入若影响公开页面，确认缓存失效映射覆盖；私有接口确保 `private, no-store`。
- 权限判断读 `server/src/lib/auth.ts` 与 `staff.service.ts`：区分 `role`、`staff_duties`、资源 `owner_id`；审核场景记住“禁止自审、初审复审不同人、内部备注隔离”。
- 改了上传或导入导出限制，同步更新 [backend.md](../system/backend.md) 与用户可见的错误提示。

### 契约 / SSR / 客户端

- 共享枚举、类型和纯函数规则放 `shared/contracts/`，不要在后端、SSR、前端各抄一份不一致的状态文案（例如章节退修状态名只改一处）。
- SSR loader 改动同时测：正常 200、不存在 404、上游失败 503、登录 Cookie 不泄漏到公共缓存。
- 客户端请求失败处理保留用户已输入内容（例如笔记想法、退修理由、章节正文），提供重试或复制草稿入口。
- 发布顺序默认“**先 API、后前端**”；回滚顺序默认“**先前端、后 API**”。如果新前端强依赖新 API 字段而旧 API 还没上线，会让线上报错，写进 PR/commit 说明。

### UI / 交互

- 补齐 loading、empty、error 三态与禁用态；确认弹窗用应用内组件。
- 键盘路径、Esc 与焦点恢复、图标 `aria-label`、390px 窄屏不横向溢出、light/dark 对比度、`prefers-reduced-motion`。
- 遵守 [frontend.md](../system/frontend.md) 的动效单 owner 原则和阅读器 `[data-reader-live]` 隔离规则。

## 6. 什么时候同步更新文档

代码改了公开行为，文档必须同一次改，不留到以后。按下面表找对应文件（都在 `docs/` 下）：

| 改动内容 | 同步改哪篇 |
|---|---|
| 环境变量、profile、密钥、默认端口 | `configuration.md` + 根 `.env.example` 或 `server/.env.example` |
| `hf` CLI 参数、调试台操作、JSON 字段、退出码 | `start/cli.md`（及 `scripts/hf/` 对应测试） |
| 快照校验规则、只读/调试模式、本机读者账号机制 | `start/preview.md` |
| 启动步骤、三种运行方式区别 | `development.md` |
| 目录分层、模块职责、路由分组、部署拓扑 | `architecture.md` |
| SSR 缓存策略、会话恢复、阅读器架构、动效机制 | `frontend.md` |
| API 约定、事务/幂等规则、导入导出格式与限制、SSE/后台任务 | `backend.md` |
| 表结构职责、修订/公开模型、状态机、同步规则、契约规则 | `system/data.md` |
| 角色/岗位能力、2FA/可信设备/注销规则、私有媒体规则 | `system/security.md` |
| 页面入口、控件体系、主题/动效规范、截图或素材许可 | `system/ui.md` |
| 测试命令、测试矩阵、隔离测试要求 | `testing.md`（同步核对 `package.json`） |
| 部署配置、nginx、备份恢复命令、同步步骤 | `workflow/deployment.md` |
| 排障症状与处理方法 | `troubleshooting.md` |
| 任务进度或路线方向调整 | 根目录 `TODO.md`（验收通过后勾选完成项；方向调整随对应实现或讨论 PR 评审更新） |
| 跨模块长期决策（新约束、废弃旧约束） | 新增 `docs/decisions/NNN-*.md` 并更新 `decisions/README.md` |

**文档里不要写**：实时 PID、一次性的测试通过数、本机临时端口占用情况、控制 token、密码、Cookie、私有审核内容、真实用户邮箱、私人聊天记录或指向特定个人的内部沟通背景。

## 7. 交付说明模板

完成任务后在 PR 描述或交付说明中按这个结构简要汇报：

```text
改动内容：做了什么行为变化，解决了哪个问题（对应 TODO.md 中的任务名称）。
修改文件：列出主要文件路径。
数据与兼容：是否涉及 schema/配置/契约变化、迁移与回滚顺序。
文档更新：同步了哪些 docs。
实际运行检查：逐条列出本次真正执行过的命令与结果（通过/失败/警告数）。
未验证部分：没跑的测试、需要人工/真机/目标环境验证的事项及原因。
已知问题与下一步：若有遗留，写清复现方式和影响范围。
```

没跑过的检查绝对不能写“通过”。
