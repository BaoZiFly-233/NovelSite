# 项目概览与运行方式

本文说明三个基础问题：**项目由哪几部分组成、三种运行方式有什么区别、改代码从哪里下手。**

## 1. 项目由四部分组成

| 部分 | 目录 | 干什么 |
|---|---|---|
| Web 应用（SSR + 客户端） | `app/`、`src/` | React Router 7 SSR 页面、阅读器、工作台、社区与设置界面 |
| 业务 API | `server/` | 原生 `node:http` 服务、SQLite 数据库、鉴权、投稿审核、通知、客服、后台任务 |
| 共享契约 | `shared/contracts/` | 前后端共用的类型、状态枚举、校验与排序规则 |
| 真实预览工具（HF） | `scripts/hf/`、`scripts/hf-cli.mjs` | 从官网同步公开内容生成只读快照，管理本地预览的 API、SSR、网关三个进程 |

注意：后端**不是 Express**，是 `server/src/lib/http.ts` 自己实现的轻量路由与中间件上下文；数据库驱动是 Node 内置 `node:sqlite` 的 `DatabaseSync`，不是 Prisma/ORM。不要按 Express 或 ORM 的习惯猜写法。

## 2. 三种运行方式，别混用

| 方式 | 入口命令 | 数据来源 | 能不能写 | 适合场景 |
|---|---|---|---|---|
| **真实预览（默认推荐）** | `hf`（或 `hf.cmd`、`./hf`） | 已验证的官网公开快照 `library.db` | 网站对访客默认只读真实作品；本机读者互动只写临时运行副本 | 看真实网站长什么样、用真实作品测阅读体验 |
| **应用开发** | `pnpm server:dev` + `pnpm dev`（两个终端） | 进程环境中显式指定的开发用 `DB_FILE` | 可写开发库（默认空库会 `AUTO_SEED` 生成开发样例） | 改代码、热更新调试页面和接口 |
| **隔离测试预览** | `pnpm preview:isolated` | 临时数据库，可带测试 fixtures | 专门用来写测试数据 | 跑 `pnpm test:browser*` 浏览器自动化测试 |

三条铁律：

1. 普通 `hf` **绝不自动 seed、绝不塞演示数据**。没有有效真实快照就明确失败并提示 `hf refresh`。
2. `preview:isolated` 会创建测试身份/fixtures，它只是测试装置，不能用来证明“普通 `hf` 开箱就有这些账号和小说”。
3. 任何开发/测试都不要指向生产数据库和生产 `UPLOAD_DIR`。先设好临时目录再启动进程。

## 3. 方式一：用 `hf` 看真实网站

环境准备：Node.js 24（当前仓库标准）、已执行 `pnpm install --frozen-lockfile`。

```sh
hf
```

- 直接打开真实网站（默认网关 `http://127.0.0.1:6034`），同时在终端保留调试台。
- `Q` 或 `Ctrl+C` 退出调试台但**保留后台预览**；`hf tui` 重新接回；想连服务一起停掉用 `/stop` 或 `hf down`。
- 不想开浏览器保留终端交互：`hf --no-open`；脚本/Agent 调用：`hf --agent`（输出 JSON 后退出，不开浏览器）。
- 想重新抓取官网最新公开内容：显式运行 `hf refresh`。`refresh` 只发布新快照，不会打断正在看的旧预览；再运行一次 `hf`（或执行 `hf down` 后再 `hf`）才会切到新快照。

首次打开登录窗口时，选“注册本机账号”创建一个预览本地读者。官网作者/读者身份不会被复制成本站登录身份；预览读者账号会保存在 `HF_HOME/private/readers.sqlite` 并跨运行副本恢复，而临时书架、评论等互动只存在当前运行副本中。

更多快照与生命周期细节见[真实预览](preview.md)，调试台快捷键与 JSON 字段见 [CLI、调试台与 Agent](cli.md)。

## 4. 方式二：应用代码开发

为开发准备独立目录（路径按本机实际环境修改）：

```sh
# macOS / Linux
export DB_FILE=/tmp/novelsite-dev/dev.db
export UPLOAD_DIR=/tmp/novelsite-dev/uploads
export AUTO_SEED=true            # 开发空库自动生成样例；若接真实数据请设为 false
pnpm server:dev                  # 终端 1：API 监听 http://127.0.0.1:8787
```

```sh
# 另开终端 2（同样确认没有指向生产 DB_FILE）
pnpm dev                         # React Router 开发服务器 http://localhost:5173
```

Windows PowerShell 设置环境变量写法：

```powershell
$env:DB_FILE="D:\temp\novelsite-dev\dev.db"
$env:UPLOAD_DIR="D:\temp\novelsite-dev\uploads"
pnpm server:dev
```

连接关系：
- 浏览器端请求：`VITE_API_URL` 留空时走相对路径 `/api/v1/...`，开发时由 Vite 代理转发到 API（见 `vite.config.ts`）。
- SSR 服务端请求：走 `API_URL`（默认 `http://127.0.0.1:8787`），必须是 Node 服务端能访问到的完整 HTTP 地址，不能写浏览器相对路径 `/api`。
- `.env.example` 文件不会被 Node 自动加载。改环境变量后要重启对应进程，并确认变量确实传进了进程。

## 5. 方式三：隔离浏览器测试

先构建，再启动隔离预览（默认 `127.0.0.1:5724`），另开终端运行测试：

```sh
pnpm build
pnpm preview:isolated

# 另一个终端
pnpm test:browser
```

测试脚本会检查目标带 `__isolated_preview` 标记并要求 `fixtures` 或独立测试标记，防止误连真实预览。详细端口、Cookie 隔离（如 `PREVIEW_HOST=127.0.0.2`）和单项测试命令见[测试与验证](../workflow/testing.md)。

## 6. 第一次改代码的建议步骤

1. 查根目录 [TODO](../../TODO.md) 与公开 Issue/PR 确认任务编号、是否已被认领，以及是否依赖待评审决策。
2. 查 [AGENTS.md](../../AGENTS.md) 的“按任务查文档”表，只读相关 1–2 篇系统文档。
3. 打开对应源码，先读同模块现有测试（`server/test/` 或 `scripts/*.test.mjs`），确认现有行为契约。
4. 按 [开发规范](../workflow/development.md) 小步修改，先跑最贴近的测试，再补 `typecheck`/`build` 和必要的浏览器验证。
5. 交付时如实报告跑了哪些命令、哪些没跑。
