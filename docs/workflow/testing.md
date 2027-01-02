# 测试与验证

这篇回答三个问题：**这次改动该跑哪些测试？隔离环境怎么搭才不会碰坏真实数据？测试过了能证明什么、不能证明什么？**

## 1. 不同检查能证明什么

| 检查命令 | 能证明 | 不能单独证明 |
|---|---|---|
| `pnpm typecheck` | 前端、SSR、`shared/contracts/` 的 TypeScript 类型自洽（含 React Router 类型生成） | 接口运行时返回正确数据、权限正确、页面没白屏 |
| `pnpm server:typecheck` | `server/` 后端 TypeScript 编译类型 | SQL 运行时外键/事务正确、浏览器交互 |
| `pnpm lint` | `oxlint` 静态规则检查（仓库现有警告不因此变成零） | 业务逻辑与性能 |
| `pnpm server:test` | `server/test/*.test.ts` 的服务端集成测试（使用临时数据库，覆盖鉴权、业务流、同步、导入导出、审核等） | React UI、SSR HTML、浏览器动画与离线 SW |
| `node --test scripts/<file>.test.mjs` | 不依赖完整服务器的纯函数/模块测试（如加载合并、翻章计算、段落 diff、搜索匹配等） | 完整端到端链路 |
| `pnpm build` | 客户端和 SSR 生产 bundle 能成功构建 | 页面运行时数据请求成功 |
| `pnpm test:ssr` | 构建后的 SSR 在测试 API 下输出 HTML、状态码、缓存与安全头的冒烟检查（自带测试启动流程，**不要假设它复用当前正在运行的 `hf` 端口**） | 全部交互和视觉细节 |
| `pnpm test:budget` | 主要路由静态 JS/CSS 闭包大小、压缩体积和首屏脚本数量没超预算（**必须先 `pnpm build`**） | 运行时懒加载、真实网络 LCP |
| `pnpm test:contrast` | 配置的各主题和阅读纸张的 token 颜色对比度达标 | 图片背景上的文字、真实控件排版可读性 |
| `pnpm test:performance` | 隔离进程内的公开读与混合读写基线吞吐/延迟（`BENCHMARK_*` 可调） | 线上 nginx/CDN/真实用户流量下的表现 |
| `pnpm test:hf` | 临时目录内 HF 命令协议、状态锁、快照保护、终端交互逻辑测试 | 真实联网同步速度、跨平台所有终端兼容性 |
| `pnpm test:browser` 及各专项 | 隔离浏览器预览下的真实 DOM 交互、键盘、动效、网络延迟与多标签行为 | 真实 Firefox/WebKit 与真机表现（若只用 Chromium 跑） |

**声明纪律**：“通过”只用于本次任务实际执行且退出码为 0 的命令；没跑就写“未运行”，跑失败就贴失败原因。不要引用旧文档、历史 PR 或他人报告中的测试数字充当本次证据。

## 2. 按影响范围选测试（矩阵）

小改动不必机械全跑，大改动或发布前建议跑全套基线。以下是按改动的推荐组合：

| 改动范围 | 必跑 | 建议补充 |
|---|---|---|
| 只改 Markdown 文档 | 检查修改过的相对链接指向的文件与标题锚点存在 | 无需跑代码构建 |
| `shared/contracts/` 类型或规则 | `pnpm typecheck`、`pnpm server:typecheck` + 相关单测 | `pnpm server:test`、`pnpm build`、`pnpm test:ssr` |
| 后端 route / service 逻辑 | `pnpm server:typecheck`、相关 `server/test/*.test.ts` | 完成后全套 `pnpm server:test` |
| 数据库 schema / 迁移 / 外键 | `pnpm server:test`（确保覆盖旧库升级与新库初始化） | 备份与恢复脚本测试（`backup.test.ts`） |
| 权限、登录、2FA、岗位、上传 | `server/test/security.test.ts`、`registration.test.ts`、对应领域测试 + `pnpm server:typecheck` | 匿名/各角色/四岗位/admin 反向测试，浏览器登录隔离测试 |
| SSR loader / meta / 缓存头 / root | `pnpm typecheck`、`pnpm build`、`pnpm test:ssr` | 手动或脚本验证 404/503、匿名与登录缓存头 |
| CSS / 主题 / 颜色 token | `pnpm test:contrast`、`pnpm lint` | 桌面 + 390px 窄屏、light/dark 截图核对 |
| 阅读器（翻页、进度、书签、目录、漫画） | `node --test scripts/loading.test.mjs`、`pnpm typecheck`、`pnpm build`、`pnpm test:ssr` | `pnpm test:browser`、`pnpm test:browser:bookmarks`、`pnpm test:browser:chapter-find`、漫画动效检查 |
| 创作、投稿、审核、目录、存稿 | `pnpm server:typecheck` + `server/test/creator.test.ts`、`editorial.test.ts`、`editorial-migration.test.ts` | 相关浏览器专项（见第 4 节） |
| 通知、收件箱、客服 | 对应服务端测试（`notification-inbox.test.ts`、`support.test.ts` 等） | `pnpm test:browser:notifications`、`pnpm test:browser`（含客服回复） |
| `scripts/hf/` 预览工具链 | `pnpm test:hf` | 手动隔离目录下的 `hf --agent` / `status` / `down` 流程 |
| 新依赖或大型组件 | `pnpm build`、`pnpm test:budget`、`pnpm typecheck` | `pnpm test:performance` 与真实页面加载测量 |
| 准备合并/上线前的完整回归 | 全套基线命令（见第 6 节） | 目标环境验收（见 [deployment.md](deployment.md)） |

### 基线命令速查

```sh
pnpm typecheck
pnpm server:typecheck
pnpm lint
pnpm server:test
pnpm build
pnpm test:ssr
pnpm test:contrast
pnpm test:budget
pnpm test:hf
node --test scripts/loading.test.mjs scripts/chapter-find.test.mjs scripts/paragraph-diff.test.mjs
```

## 3. 隔离浏览器测试的安全前提

浏览器测试需要写收藏、评论、投稿、私信等数据，因此**必须**跑在隔离环境上，绝不连 `hf` 的真实预览或生产站。

### 启动隔离预览

```sh
# 1. 先构建（部分脚本依赖最新 build）
pnpm build

# 2. 终端 A：启动隔离预览（默认 127.0.0.1:5724）
pnpm preview:isolated
# 如果想与本机正在运行的真实预览分开 Cookie 与端口，可用独立回环 IP：
# PowerShell: $env:PREVIEW_HOST="127.0.0.2"; $env:PREVIEW_PORT="5724"; pnpm preview:isolated

# 3. 终端 B：指定同一 BASE_URL 再跑测试
# macOS/Linux: BASE_URL=http://127.0.0.2:5724 pnpm test:browser
# PowerShell: $env:BASE_URL="http://127.0.0.2:5724"; pnpm test:browser
```

隔离预览的安全特征与限制：
- 它会启动独立的临时 API/SSR，使用带 `__isolated_preview` 标记的响应或页面标识；测试脚本会校验该标记，若目标不是隔离站会拒绝执行。
- 可以带 `HAIFENG_LIBRARY` 指向一份迁移文库来测试长篇真实书内容（仍会写入临时副本）；不带时用测试 fixtures，并会创建固定的测试读者/作者/管理员身份。
- 默认使用本机已安装浏览器：`playwright-core` 驱动的脚本在 Windows 默认 Edge、其他平台默认 Chrome（可用 `BROWSER_CHANNEL` / `BROWSER_PATH` 改）；主 `test:browser` 走 ego-browser 驱动。
- 测试结束后停止隔离预览进程，临时目录随清理回收。**不要把隔离预览里通过的结论写成“默认 `hf` 预览也自带这些测试账号”**。

## 4. 浏览器与脚本专项命令清单

以下命令都在**隔离预览已启动且构建最新**的前提下运行（具体脚本有自己的环境变量约定，运行前看一眼脚本头部说明）：

| 命令 | 覆盖内容 |
|---|---|
| `pnpm test:browser` | 主综合浏览器回归：主导航正反向/前进后退/连点、原生与后备动效、减少动效、设置交互、阅读器章末交接、投稿双审、客服回复、通知跨页选择等 |
| `pnpm test:browser:v2` | 跨标签主题与书架同步、预取与断网阅读、后台标签行为 |
| `pnpm test:browser:notifications` | 通知内搜索（输入法、乱序、空结果、重试）、跨页全选与排除、搜索后新消息保护、未读版本冲突（`409`） |
| `pnpm test:browser:bookmarks` | 同章多位置书签添加、目录内回跳、按位置取消、书架书签回跳、旧书签回章首 |
| `pnpm test:browser:bookmark-search` | 书签跨页检索、删除后计数、失败重试、本书范围内搜索 |
| `pnpm test:browser:history` | 阅读历史 0/29/30/31 边界分页、检索词不进 URL、失败与乱序响应、跨标签清空与换号隔离 |
| `pnpm test:browser:shelf` | 书架未读/修订状态、组合筛选与置顶顺序、清空历史影响 |
| `pnpm test:browser:stats` | 书架近 7/30 天阅读时长按需加载、键盘逐日查看、闰日跨年、换号迟到响应 |
| `pnpm test:browser:notes` | 书架笔记 201 条跨页检索、想法编辑冲突（409）、后台刷新失败保留草稿、回原文定位、换号清理 |
| `pnpm test:browser:note-collection` | 笔记批量选择复制（剪贴板成功/拒绝）与切页筛选清理选择 |
| `pnpm test:browser:chapter-find` | 本章查找（游客可用、中文输入法合成、结果翻页、整屏定位、换章清理）；纯匹配函数另有 `pnpm test:chapter-find` |
| `pnpm test:browser:search` | 站内搜索超过 24 本衔接书库、翻页、改排序、后退恢复与特殊字符 |
| `pnpm test:browser:browse` | 书库无脚本原生表单首屏与翻页、越界恢复、页码校验、多标签筛选与前进后退 |
| `pnpm test:browser:community` | 主题书单标题/简介搜索、特殊字符、SSR 缓存隔离、排序与返回保留 |
| `pnpm test:browser:circle-search` | 同好广场公开范围、话题与关键词交集、翻页与窄屏操作 |
| `pnpm test:browser:ranking-metrics` | 榜单数值、分类与榜单连续切换、直达与返回 |
| `pnpm test:browser:creator` | 创作中心作品标题/分类/标签/形式/状态组合筛选、重置焦点与空状态 |
| `pnpm test:browser:manuscript-filter` | 存稿箱标题、状态组合、定时排序、键盘重置与定时输入保留 |
| `pnpm test:browser:outline-navigation` | 目录跨页多选、页码校验、批量分卷/移动/回收站恢复、移除末页最后一条后的分页 |
| `pnpm test:browser:drafts` | 两个窗口真实保存冲突对照、取消不写入、历史版本恢复、换号保护（`pnpm test:paragraph-diff` 测段落 diff 纯函数） |
| `pnpm test:browser:revision-finder` | 已发布章节修订定位（多关键词、同名章、未保存修改确认、空目录） |
| `pnpm test:browser:writing-goal` | 写作字数目标设置、进度达标、修改取消与专注模式布局 |
| `pnpm test:browser:announcement-search` | 公告搜索慢网输入、切换标签、重置与返回（纯函数测试：`pnpm test:announcement-search`） |
| 其他辅助 smoke 脚本 | 如 `scripts/editorial-smoke.mjs`、`scripts/inbox-smoke.mjs` 由 `test:browser` 主脚本内部调用，无需单独重复跑 |

### 漫画动效专项（无独立 pnpm script）

`scripts/comic-motion-smoke.mjs` 导出 `checkComicTurns(page, chapter)`，在有浏览器 `page` 对象的工具环境（如 ego-browser）中调用：
- 需要一份**已验证公开快照**（独立 `HF_HOME` / 快照目录）启动的预览，选一部有上一话、且当前话至少三页的公开漫画。
- 参数 `chapter` 用本机回环别名 URL（如 `http://hf-motion-<唯一标识>.localhost:<端口>/read/<bookId>/<chapterId>`），避免与默认预览 Cookie 混淆。
- 检查内容包括：新旧画页解码时机与对齐、快速正反向输入合并、跨话首尾衔接、加载失败重试、减少动态效果、改视口宽度后的对齐，以及手机视口横滑/缩放/进度恢复。
- 截图和几何断言互补；动画合成手感最终仍需人工在真实浏览器看一眼。

## 5. 真实预览（`hf`）本身的验证方法

改 HF 启动器、快照管理或控制中心后，不要只跑 `pnpm test:hf`，还要在**显式隔离的 `HF_HOME` 与快照目录**下手动验证 CLI：

```sh
# 1. 确认没有有效快照时的失败行为（不会自动 seed）
hf --agent
# 预期：退出码非 0，输出 JSON 且 code 为 SNAPSHOT_NOT_FOUND 一类明确错误

# 2. 有有效快照后的启动与复用
hf refresh --agent
hf --agent
hf status --agent
# 预期：status 为 ready / running，snapshot.origin 指向官网公开源，snapshot.verified 为 true
# 再执行一次 hf --agent：alreadyRunning 为 true，不重复构建重启

# 3. 刷新后 latest 与 active 分离
hf refresh --agent
hf status --agent
# 预期：latestSnapshotId 更新，若当前有运行实例则 activeSnapshotId 仍是旧值并出现 pendingSnapshot

# 4. 停止与清理运行副本
hf down --agent
hf status --agent
# 预期：notRunning，且 snapshots/ 下有效快照仍保留
```

浏览器手动抽查真实预览时：至少打开首页、书库、一个作品详情、一章小说正文和一部漫画的一话，确认图片与正文真实存在且不是演示假文。切勿为了测停服去结束全部 `node.exe` 进程。

## 6. 发布前完整建议清单

正式发版或合并大型阶段前，在干净的 checkout 上按顺序执行（避免 `build/` 旧产物干扰）：

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm test:contrast
pnpm typecheck
pnpm server:typecheck
pnpm server:test
pnpm build
pnpm test:ssr
pnpm test:budget
pnpm test:performance
pnpm test:hf
```

再加上与本次改动直接相关的浏览器专项测试，以及部署前的数据库/上传/密钥恢复演练（见 [deployment.md](deployment.md)）。`test:performance` 的 P95/P99 是本机隔离基线，用来抓回归，不代表生产承载能力。

## 7. 报告测试结果时怎么写才可信

- 写清命令和环境：例如 `pnpm server:test` 通过（本次实跑退出码 0）；如果失败，写明哪个测试文件、错误码和是否与本次改动有关（改前先确认基线是否失败）。
- 浏览器证据写清：浏览器（如 Chromium / Edge）、视口（桌面/390×844）、主题（浅色/深色）、动效状态（默认/关闭/模拟系统减少动效）、账号类型（独立注册的测试读者）、进入路径。
- 涉及性能数据写清数据规模与请求并发；本机无反代的数据不要直接外推为线上承载力。
- 生成的临时测试数据库、`build/`、`.haifeng/` 等产物不要误 `git add` 提交进仓库。
