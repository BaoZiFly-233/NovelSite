# 测试与验证

## 1. 先定义要证明什么

不同检查证明不同层面：

| 检查 | 能证明 | 不能单独证明 |
|---|---|---|
| `pnpm typecheck` | 前端/SSR/共享类型契约 | 实际请求成功、权限和布局 |
| `pnpm server:typecheck` | API TypeScript | 数据库、浏览器行为 |
| `pnpm lint` | 静态 lint 规则 | 交互、性能 |
| `pnpm server:test` | Node 服务端测试选中的行为 | UI、SSR、浏览器和其他环境 |
| `pnpm build` | 产出可构建 | 页面全部可访问，快照可启动 |
| `pnpm test:ssr` | SSR HTML、错误、缓存、会话等 smoke | 全量视觉回归和真实源站完整验收 |
| `pnpm test:browser` | 隔离站点的浏览器脚本场景 | 默认真实只读快照正确 |
| `hf status/doctor` | HF 当前运行/部分配置与快照 | 业务权限、SSR 内容细节 |
| `pnpm test:hf` | 临时目录内的终端交互、日志、命令协议、保护逻辑和异常快照 | 真实终端兼容性、联网同步和真实快照启动 |

不把某测试文件自动发现数量固定写进文档；每次记录命令、环境和自己的实际结果。

## 2. 常规命令与前置条件

```sh
pnpm typecheck
pnpm server:typecheck
pnpm lint
pnpm server:test
pnpm build
pnpm test:ssr
pnpm test:contrast
pnpm test:budget
```

- `pnpm typecheck`、`build` 可能生成 React Router route types 和 `build/`。
- `server:test` 使用 Node 原生 `--test` runner，覆盖 `server/test/*.test.ts`。
- `test:ssr` 构造测试 API、prod SSR 和 smoke，不意味着复用了你当前的 HF 三个端口。
- `test:budget` 读取 `build/client/assets` 的 route manifest，所以它需要先 build。
- `test:contrast` 校验所有配置主题、明暗模式和指定 reader paper 的 token 对比度；它不能完全替代文字覆盖、图片下文字、disabled state 等实际视觉验收。

## 3. 按任务选验证

正式设置需覆盖桌面侧栏、手机页签、字体下拉单独收起、字号预览、系统减少动态效果、动效开关持久化与关闭后的焦点恢复。

社区组件选型运行 `pnpm test:motion-lab` 和 `pnpm build:storybook`，再用 `pnpm storybook` 选择「Language Lit → 设置交互检查」，按[动效实验室](motion-lab.md)逐项操作。类型和体积检查不覆盖浏览器交互。

| 改动 | 必需/优先测试 | 必要补充 |
|---|---|---|
| shared contract | 两端 typecheck，相关 server 测试 | SSR、浏览器消费与 OpenAPI |
| API/服务 | `server:typecheck` + 相关 node test；完成后全套 server test | 正确性、权限、数据迁移、缓存 |
| SSR loader/meta | typecheck、build、SSR smoke | 404/503、cookie/公开缓存、requestId |
| CSS、theme、控件 | lint/typecheck、contrast | 两种主题、桌面/手机、键盘、实际内容状态 |
| 首页/书库/作品 | typecheck、related API test、build/SSR | 分页、筛选、图片、API error、N+1请求检查 |
| 阅读器 | reader/SSR/browser 场景 | 导航、画廊、缓存、设置、实际看过记录、reduced motion |
| 评论与通知 | server test、SSR/UI/browser 对应路径 | reply、通知游标、SSE、账号隔离/权限 |
| 缓存/SQL | API tests + benchmark/计划检查 | 写入后读、缓存键、WVary、batch、错误/IO拥塞 |
| 包依赖/bundle | build + budget | route requests、懒加载、SSR 是否重复字体 |
| HF 启动 | `pnpm test:hf`、Agent up/status/logs/down | 重复启动、无快照、端口冲突、Windows 停服 |
| HF 刷新 | refresh/status/doctor | 同步中断、损坏、旧版回滚、离线、pending/active 区分 |

## 4. 真实预览验证

先用 `pnpm test:hf` 验证隔离环境下的命令、日志与键盘交互。手动验证时请指定独立的 `HF_HOME`、`HF_SNAPSHOT_DIR`、`DB_FILE`、`UPLOAD_DIR`，使用有效公开快照的副本。在交互终端执行 `hf --no-open --auto-ports`，依次检查 `Ctrl+P`、`/doctor`、`/logs api`、`Ctrl+F`、暂停、详情、退出。用 `hf status --agent` 确认服务仍健康，`hf tui` 接回，核对 `/restart api` 只重启 API、`/stop` 可取消、确认后 `status` 为 `notRunning`。验证可写副本保护时只用临时调试数据。

这些命令操作 HF 受管预览，与测试专用 preview 分开：

```sh
hf down --agent
hf --agent
hf status --agent
hf logs --level error --agent
```

查看返回 snapshot 的 `origin`、`verified`、三服务健康、`alreadyRunning`、readOnly。至少打开首页、作品详情、一个小说章节和一个漫画/含插图作品的图片，检查确实非同 dummy demo。

再次运行：

```sh
hf --agent
```

同代码、profile、快照 ID 和数据库哈希的健康服务应 `alreadyRunning: true`，不应悄悄重新抓取或 seed。

### 更新原子性和恢复

```sh
hf refresh --agent
hf status --agent
```

- 验证最新发布 ID 与 active ID 是否分别正确。
- 再次启动验证服务切换到新快照；移除隔离目录的发布指针时，即使仍有旧版快照也应拒绝启动。
- 在隔离环境注册本机读者，验证登录、退出、错误密码、完整停服重启后的会话和重新登录。检查全部封面缩略图 HTTP 200，确认快照未写入本机账号。
- 人为断网/中止仅在隔离测试环境操作；检查之前有效快照可继续启动。
- 验证缺文件、hash不符、manifest计数不同、数据库 integrity/foreign key 检查和非公开来源不会替代当前指针。
- 切换/回滚检查当前 preview 的 snapshot、章节和图像确实更新。

### 生命周期

覆盖重复 up、auto-ports、控制 UI 关闭、down、异常退出和 activity lock。不要为验证跨进程生命周期执行 Kill-All-Node；按 HF 状态 PID 与其进程身份处理。

## 5. 隔离浏览器测试

先检查未把生产数据路径强加给测试：

```sh
pnpm preview:isolated
# 另一个终端
pnpm test:browser
```

默认目标 `127.0.0.1:5724`，脚本会要求 `__isolated_preview` 标记，并通过 `ego-browser nodejs` 驱动。日常预览也在用 `127.0.0.1` 时，建议设置 `PREVIEW_HOST=127.0.0.2`，浏览器回归使用 `BASE_URL=http://127.0.0.2:5724`。只换端口不能隔离 Cookie。

`HAIFENG_LIBRARY` 可以将迁移文库复制到临时库；当前该测试入口还会创建固定读者/作者/管理员测试身份。无 library 时可以用测试 fixtures 启动。因此：

- 它们可验证互动和读者 UI；
- 不可用来声称 default `hf` 自动提供相同测试账号；
- 必须在独立临时数据库跑，不受授权将此数据写回生产；
- 测试结束清理其启动入口创建的进程与目录。

如修改浏览器测试，需要取 screen/snapshot、实际 URL 和请求证据，而不仅是测试脚本打印的“通过”。

在本机 `fixtures` 预览上运行 `pnpm test:browser:announcement-search`，检查慢网继续输入、切换标签、窄屏、重置及返回。`pnpm test:announcement-search` 使用内存样例核对无脚本首屏及跨页结果。

在本机 `fixtures` 预览上运行 `pnpm test:browser:community`。用临时读者创建主题书单，核对标题与简介匹配、特殊字符、SSR 缓存隔离、排序翻页、详情返回、旧锚点、输入法及请求尚未结束时清空搜索。

在本机 `fixtures` 预览上运行 `pnpm test:browser:circle-search`，检查公开范围、话题与关键词交集、保留字符、服务端首屏、翻页返回和窄屏操作。

`scripts/navigation-smoke.mjs` 随主脚本检查主导航正反向、前进后退、滚动后的旧画面尺寸、同页不重播、快速连续切换十次后的选中条位置和请求数量。原生动画与禁用接口后的 WAAPI 分开校验；关闭动效时只检查静态落点。Chromium 中禁用接口不能代替真实 Firefox 或 WebKit 验收。

从书库点回首页，逐帧比较主容器宽度、分类和精选区位置。确认骨架与书卡不会同时消失，书卡按顺序原位显现。登录后暂缓个人推荐响应，检查骨架在分类上方，释放响应后位置保持。

构建后启动 `pnpm preview:isolated` 的内置样例库，在另一终端运行 `pnpm test:browser:search`。地址与浏览器设置同下方笔记专项。检查 24 本和 25 本的入口差异、首屏链接、翻页、改排序、后退恢复、特殊字符和窄屏布局。保留字符用例仅替换一次站内搜索响应。服务端测试另用 25 本同热度作品验证特殊字符检索与书库分页的顺序一致。

在同一预览执行 `pnpm test:browser:browse`，验证书库无脚本首屏、带尾斜杠的原生提交、越界恢复、页码校验、多值标签、排序、前进后退、窄屏深色和单页隐藏。

在本机 `fixtures` 预览上运行 `pnpm test:browser:ranking-metrics`，对照公开接口核验七榜顺序、三项新增数值、分类与榜单连续切换、直达链接和浏览器返回。

设置检查记录齿轮按钮身份、弹窗挂载次数、各色板的进入次数和延迟上限。正文检查覆盖开关两种状态，滚到章节中部，再滚回同一段落，确认同一个节点不会重播。

在本机 `fixtures` 预览上运行 `pnpm test:browser:chapter-find`，检查游客查找、中文输入法、结果翻页、滚动和整屏定位、换章清理及搜索词留在本机。字面匹配与 Unicode 边界另用 `pnpm test:chapter-find` 验证。

在本机 `fixtures` 预览上运行 `pnpm test:browser:creator`。使用样例作者核对作品组合筛选、重置焦点、空状态、旧链接和退出清理。脚本模拟多种作品形式和状态，验证写作入口保留完整作品列表。

在本机 `fixtures` 预览上运行 `pnpm test:browser:manuscript-filter`，用模拟存稿核对标题、状态组合、定时排序和键盘重置，检查直接发布和双审的定时输入均能保留。

使用独立 HF 运行目录和已验证的公开快照检查漫画。在 ego-browser 当前任务空间内导入 `scripts/comic-motion-smoke.mjs`，调用 `checkComicTurns(page, chapter)`。参数 `chapter` 使用独立的本机回环别名 `http://hf-motion-<测试标识>.localhost:<预览端口>/read/<作品 ID>/<章节 ID>`，选带有上一话且本话至少三页的公开漫画。脚本暂缓目标图解码，逐帧比较画面坐标、覆盖宽度、高度、页码和滚动位置，检查旧图可见性与新图渐变中间帧，再验证失败、重试、反向取消和减少动态效果。用 20 次正反输入验证合并，跨话检查上一话末张与下一话首张解码、对齐及位移。只改变阅读区宽度 17px 再恢复，检查非首张画页仍与视口对齐。小说和漫画的交接检查持续到旧层实际移除，覆盖动画结束到 React 提交之间的帧。脚本切换至 390 × 844 的触摸视口，检查横滑、纵向滚动、单击放大、图库缩放和重新打开后的进度恢复。截图和逐帧几何检查互补，仍需在真实浏览器上检查合成画面。

书架用例在同一会话打开两个标签页，一边填写分组，另一边保存阅读状态和静音。第一边必须保留未提交分组并同步其他字段，保存后另一页和刷新后的书架均须显示三项结果。`scripts/editorial-smoke.mjs` 与 `scripts/inbox-smoke.mjs` 由浏览器主脚本调用，分别验证双审发布、客服回复及跨页通知选择。

### 通知内检索专项

在本机 `fixtures` 预览上运行 `pnpm test:browser:notifications`。核对输入法、空结果、重试和乱序、搜索词不进 URL、全选排除、确认期间的新通知、跨标签页范围变化、SSE 未读计数和换号。`pnpm server:test` 另验证字面匹配、账号隔离、无效批次拒绝及未读版本冲突。

### 阅读书签专项

构建后启动 `pnpm preview:isolated` 的内置测试库，在另一终端执行 `pnpm test:browser:bookmarks`。测试使用独立注册的读者和浏览器上下文，只接受本机回环地址和 `fixtures` 标记。自定义地址与浏览器沿用下方笔记专项的环境变量。

覆盖同章不同屏的添加、目录内跳转、按位置取消、窄屏书架回跳、旧记录回章首。服务端测试另覆盖同段 201 条记录、漫画、多用户、修订版本和级联清理。手工验收时再检查放大字号后的超长段落、单页与连续漫画、跨窗口删除和末页删空。

在本机 `fixtures` 预览上运行 `pnpm test:browser:bookmark-search`，检查跨页检索、删除后总数、失败重试、旧书签回跳和本书范围。服务端另测账号隔离、已下架作品及字面匹配。

### 阅读历史专项

构建后用 `pnpm preview:isolated` 启动内置样例库，在另一终端执行 `pnpm test:browser:history`。地址和浏览器设置与下方笔记专项相同。脚本只允许本机回环地址和 `fixtures` 标记，使用独立注册的测试读者。

- 浏览器用例从空历史依次读到 29、30、31 本，验证满页末尾、前后翻页、书名与作者及章节搜索、搜索词不进 URL、窄屏和键盘焦点。模拟失败重试与响应乱序，在另一个标签页清空历史或退出后换号，检查旧记录不会重新出现。另暂扣章节登记、详情初始化及置顶响应，核对清空顺序、收藏状态和失败回滚。修订标记和置顶失败由脚本模拟。
- `pnpm server:test` 在临时数据库验证 0、29、30、31、60 条记录的列表与检索，覆盖相同时间戳的稳定排序、字面匹配、用户隔离、撤回章节与隐藏作品。

### 书架筛选专项

构建后启动 `pnpm preview:isolated` 的内置样例库，在另一终端运行 `pnpm test:browser:shelf`。用独立读者核对仅有续读进度、已打开全部章节和仍有未读三种状态，以及组合筛选、置顶顺序、键盘重置和清空历史。脚本仅在一次书架摘要中模拟修订标记，`server/test/library.test.ts` 用实际修订和重新阅读验证统计。

同一内置预览可运行 `pnpm test:browser:stats`。检查阅读时长的按需加载、键盘与窄屏操作、失败重试、迟到响应以及跨标签页换号。通过替换摘要和统计响应核对闰日、跨年和同日分钟增长。

### 书架笔记专项

先执行 `pnpm build`。在未设置 `HAIFENG_LIBRARY` 的独立测试环境运行 `pnpm preview:isolated`，另开终端执行 `pnpm test:browser:notes`。如指定 `PREVIEW_HOST` 或 `PREVIEW_PORT`，同步设置测试的 `BASE_URL`。脚本仅接受本机回环地址和标明 `fixtures` 的隔离预览，拒绝迁移文库。

该脚本通过现有 `playwright-core` 使用已安装的浏览器。Windows 默认 Edge，其他平台默认 Chrome，可用 `BROWSER_CHANNEL` 或 `BROWSER_PATH` 指定。两个测试读者各自使用独立的浏览器上下文。

- 第一位读者创建 201 条笔记。验证打开书架只取总数、检索跨页且关键词不进 URL、零结果提示、键盘焦点、取消、503 重试、409 冲突和刷新后的内容。切换到 390 × 844 深色与减少动效后，回到原文核对最早一条划线及位置。
- 第二位读者在两个标签页操作。书架后台刷新失败仍可补写想法并重试。删除确认晚于摘要响应时只扣减一次，另一窗口新增的划线在书架回跳时可见，退出登录后阅读器中的划线和草稿消失。

在本机 `fixtures` 预览上运行 `pnpm test:browser:note-collection`，模拟剪贴板成功与拒绝，核对复制顺序以及切页、筛选、编辑、删除与退出时的选择清理。

测试完成后停止隔离预览，清理本次临时目录。

### 卷章管理专项

在本机 `fixtures` 预览上运行 `pnpm test:browser:outline-navigation`，用模拟长目录检查页码校验、跨页选择、定位、移除末页最后一条、筛选、回收站及键盘焦点。

### 草稿冲突与修订专项

在本机 `fixtures` 预览上运行 `pnpm test:browser:writing-goal`，检查目标范围、进度、达标、修改、取消和刷新后清理，同时核对普通与专注写作布局。

`pnpm test:paragraph-diff` 独立检查段落编号、空白差异、长稿降级和字素截断。构建后在本机 `fixtures` 预览上执行 `pnpm test:browser:drafts`。以样例作者的两个窗口触发真实保存冲突，核对只读对照、取消、两种决议、历史稿恢复和换号。脚本模拟一次草稿插画回读和已发布章节修订读取，核对长稿末段并确保查看过程不写入。

在本机 `fixtures` 预览上运行 `pnpm test:browser:revision-finder`，验证多关键词定位、同名章节、清空、未保存修改确认、错章保护与空目录。

## 6. 性能与 bundle

```sh
node --test scripts/loading.test.mjs
pnpm test:budget
pnpm test:performance
```

`node --test scripts/loading.test.mjs` 测试在途共享、独立取消、失败重试、跨话边界、目录跳转与章节归属。`pnpm test:browser` 检查小说章末正反向交接、减少动态效果、关闭原生转场接口、20 次快速连翻、失败重试和动画中改向。核对实际请求、目标进度和旧层覆盖，确保中间章节不记阅读、首屏不重复渐入。浏览器回归分别检查 3G 跳过预取和 4G 阅读至 70% 后预取。在预取返回前点击下一章，断言网络只取一次正文，预取期间不记阅读，真正翻章只记录一次。移动端滚到章节中段，保存后重新进入，检查实际段内位置在排版后误差小于 2 像素。漫画在慢速网络分别验证从头进入、跨页续读和图库关闭后的页码，检查没有下载无关画页。

`bundle-budget.mjs` 计算 home、browse、book、read、settings、creator 静态 JS/CSS 闭包（去 URL 片段后计数），按原始字节、gzip 字节及脚本数量设限。缺少清单资源、阅读首屏拉入评论或工具面板也会失败。运行时懒加载要用实际浏览器另测。

对照测试固定同一份已验证公开快照和生产构建，分别看首页、书库、详情、小说、漫画、书架、设置。记录桌面 1440×900 冷/热访问，再用 390×844、DPR 2、100 ms 延迟、下行 500 KB/s、上行 150 KB/s 测移动加载。冷加载只对测试页禁用缓存并绕过 Service Worker，热访问先预热同组页面，结束恢复覆盖项。禁用缓存可能重复请求预加载图片，另以未访问过的隔离地址核对首次访问。检查最大内容绘制、布局偏移、长任务、脚本/字体/图片传输量和交互样本；本机样本不能代替线上用户的 INP 或 LCP 分位数。

`benchmark-ci.mjs` 由 `BENCHMARK_*` 控制目标、并发、请求量、P95/P99 门槛等。只向明确允许压测的本地/测试环境发起请求，避免生产或含写操作用户数据。

性能报告需区分服务端 SQL/请求延迟、SSR stream、HTML payload、网络和浏览器内长任务；不能把“首页 curl 快”当整个 UI 优化完成。

## 7. 发布前完整建议

`pnpm test:performance` 的隔离进程除公开读基准外，使用 4 个临时账号各自收藏再读 12 章，混合翻章、进度写入、书架、首页续读、通知和排行榜，共 292 个采样请求。校验每次续读指向、P95 小于 200 ms、无请求失败、无 SQLite busy 和 5xx。这个数字只用于本机回归，不代表反向代理、生产磁盘和真实流量的性能。

```sh
pnpm typecheck
pnpm server:typecheck
pnpm lint
pnpm server:test
pnpm build
pnpm test:ssr
pnpm test:contrast
pnpm test:budget
```

按本次影响补浏览器与性能、权限专项、真实预览生命检查、数据库备份/恢复演练。发布检查实际命令与结果放在交付/handoff，不把无证据的“测试全通过”当作固定宣言。

## 8. 交付格式

- 改动行为摘要。
- 检查和实际结果，必要时附关键而不是完整受隐私影响的日志。
- 未跑或跑不了，标 reason 和影响。
- 浏览器测试描述视口、主题、动效、账号、数据、URL、进入/退出路径。
- 性能选择同样数据/请求规模，避免拿旧硬件不同构建直接比较。
- 不需要提交测试产生的数据库、实时 `.haifeng/`、token 或截图秘密。
