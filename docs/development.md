# 开发手册

本文给首次接手的人一条可执行路径，并说明日常开发如何避免误碰生产数据。更细的分层阅读：[架构](architecture.md)、[前端](frontend.md)、[后端](backend.md)。

## 1. 环境

按当前仓库约定使用 Node.js 24 和 pnpm。先确认运行时与依赖锁定一致，不要在接手任务中顺便升级全部依赖。

```sh
node --version
pnpm install --frozen-lockfile
```

配置示例：

- 根目录 `.env.example`：SSR/API 访问地址、HF 控制中心和部署示例。
- `server/.env.example`：业务服务、数据库、限流、邮件、任务等。

这些示例不是自动加载环境变量的承诺。Node 进程实际只读取已注入的环境；通过 shell、服务管理器、容器、测试入口或工具配置明确传递。生产参考[配置](configuration.md)。

## 2. 三种运行方式不能混用

### A. 直接浏览真实网站（推荐日常使用）

```sh
hf
```

使用最近有效真实快照，启动或复用服务，打开 `http://127.0.0.1:6034`。默认不需要先启动 API、SSR，也不需要打开控制中心。详细规则见[真实预览](preview-and-snapshots.md)。

交互终端保留调试台，按 `Ctrl+P` 查找操作，`Ctrl+F` 搜日志，`Q` 退出并保留预览。`hf tui` 仅连接，`hf --plain` 输出后退出。完整操作见[CLI 与 Agent](cli-and-agent.md#终端调试台)。

未把仓库目录放进 PATH 时：

- Windows：`hf.cmd`，或直接双击 `启动海风文库.cmd`。
- POSIX 系统：`./hf`。

可选一次性链接 bin，之后从任意目录使用 `hf`：

```sh
npm link
```

全局命令的安装、PATH 和离线环境由本机决定；不能把 `npm link` 当作每次启动的硬依赖。

### B. 普通应用开发（需要本地业务数据）

设置独立开发库，再开两个终端：

```sh
# 在进程中明确 DB_FILE / UPLOAD_DIR，勿直接用生产路径
pnpm server:dev
pnpm dev
```

- API 默认 `8787`。
- React Router 开发应用默认 `5173`。
- 客户端 `VITE_API_URL` 留空表示相对原站地址；同域开发可通过开发代理访问 API。
- SSR 通过服务端 `API_URL` 访问 API，不能依赖浏览器地址。

开发默认值可能允许空库自动 seed。若你意图验证真实内容，普通`hf`流程会覆盖 `AUTO_SEED=false`；自行服务组合则应显式关闭自动 seed，并确认数据库内容，不能用“没有报错”证明数据来源真实。

### C. 显式隔离浏览器测试

```sh
pnpm preview:isolated
pnpm test:browser
```

`preview:isolated` 默认使用 `5724-5726`，在临时库启动测试服务，并可搭配 `HAIFENG_LIBRARY` 注入预置测试身份。它属于测试装置，会产生 fixtures 或测试互动；**不属于普通真实只读预览，不推广为日常 `hf`。** 见[测试矩阵](testing.md)。

## 3. 常用任务

```sh
pnpm typecheck
pnpm server:typecheck
pnpm lint
pnpm server:test
pnpm build
pnpm test:ssr
pnpm test:contrast
pnpm test:budget
pnpm test:performance
```

具体按影响范围执行，不盲目视为“全部测试都通过”。规则见[测试与验证](testing.md)。

## 4. 代码地图

| 任务 | 首选位置 | 还要检查 |
|---|---|---|
| 页面 URL、SEO、SSR 数据 | `app/routes.ts`、`app/routes/`、`app/lib/` | `src/pages/`、API 契约、元信息、错误状态 |
| 首页、书库、作品 | 对应 app route、`src/pages/`、`src/components/book/` | catalog service、BookCard、缓存 |
| 阅读器 | `app/routes/read.tsx`、`src/pages/ReaderPage.tsx` | `src/components/reader/`、阅读 hooks、章节服务、离线缓存 |
| 评论、通知、关注 | 社交组件/hooks、`server/src/routes/` 和 service | 权限、缓存失效、分页、SSE、测试 |
| 创作和导入 | `creator` / `studio`、`src/pages/` 编辑器 | creator/manuscript/import 服务、上传和作者校验 |
| 管理员后台 | `app/routes/admin.tsx`、对应客户端 panels | admin route/service、服务端权限和审核材料 |
| 通用 UI | `src/components/ui/`、`coss/`、`layout/` | 主题 token、键盘、移动端、reduced-motion |
| 新 API | shared contract、服务端 route/service | UI/SSR 调用者、鉴权、OpenAPI、服务端测试 |
| SQLite / 索引 | `server/src/db/`、业务 service | 读写一致性、缓存、查询计划、并发和备份 |
| 预览生命周期 | `scripts/hf-cli.mjs`、`scripts/hf/` | 快照、进程组、profile、Agent JSON、Windows |
| 部署与备份 | `deploy/`, Dockerfile、`server/scripts/backup.ts` | 同源反向代理、路径、环境、恢复演练 |

## 5. 一次修改的合理顺序

1. 先定位契约和数据归属，而不是先画页面。
2. 读现有同类型功能与测试，优先扩展现有抽象。
3. 若是后端接口，先列出 method/path、auth、输入输出、错误码和缓存影响。
4. 若是 SSR 页面，先确认 loader 数据与 HTTP 状态，再实现展示和交互。
5. 若是 DB 结构，保证旧库向前兼容；事务、索引和缓存失效成组考虑。
6. 交互变更同时检查桌面、移动、键盘、暗色/reduced-motion。
7. 先运行最贴近改动的检查，再补全类型和必要回归。
8. 更新公开命令、配置、契约或本文件受影响的部分。
9. 在交付里写实际证据和边界；重大阶段更新[交接](handoff.md)。

## 6. 建议保留的兼容性

- `pnpm preview`、`启动海风文库.cmd`、`pnpm hf up --agent` 等兼容入口共用 HF 核心，不另开生命周期实现。
- 中央 API 路径默认 `/api/v1/`；公开契约和客户端应同步升级，不悄悄换字段含义。
- 旧 URL `/works/:id`、`/authors/:id`、单参数 `/read/:chapterId` 由旧路由处理，未审阅兼容策略前不要删除。
- Browser storage 保存用户偏好和临时状态，服务端保存账号和正式业务记录；不要未经迁移就更换键和会话语义。

## 7. 接手时避免的操作

- 不为“快速启动”执行 `server:seed` 或 force seed，污染真实数据。
- 不直接修改 `server/data/novelsite.db` 来修 UI 数据。
- 不复制数据库的时候连带使用未知的 `-wal`/`-shm` 作为独立快照。
- 不手工维护第二份 OpenAPI endpoint 总表。
- 不在客户端遍历大量 API 来补 SSR 缺失数据；优先改善服务端请求或聚合接口。
- 不先运行宽泛删除、终止全部 Node 或全站格式化的命令。
- 不把已知问题写成待办清单后当作修复完成。

## 8. 结束一次工作的输出

简短报告：变更文件、行为变化、执行命令与结果、人工验证情况、未测试项、兼容性风险。将需要长期记住的决策放到 `docs/decisions/`，阶段状态放[交接](handoff.md)，不要把 Git 未提交 diff 当作文档。
