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
| HF 启动 | Agent up/status/logs/down | 重复启动、无快照、端口冲突、Windows 停服 |
| HF 刷新 | refresh/status/doctor | 同步中断、损坏、旧版回滚、离线、pending/active 区分 |

## 4. 真实预览验证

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

同代码/profile 的健康服务应 `alreadyRunning: true`，不应悄悄重新抓取或 seed。

### 更新原子性和恢复

```sh
hf refresh --agent
hf status --agent
```

- 验证最新发布 ID 与 active ID 是否分别正确。
- 通过界面选择新快照并重启，而不是刷新后立刻推翻之前假设。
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

默认目标 `127.0.0.1:5724`，脚本会要求 `__isolated_preview` 标记，并通过 `ego-browser nodejs` 驱动。不要把它指向任意生产站点。

`HAIFENG_LIBRARY` 可以将迁移文库复制到临时库；当前该测试入口还会创建固定读者/作者/管理员测试身份。无 library 时可以用测试 fixtures 启动。因此：

- 它们可验证互动和读者 UI；
- 不可用来声称 default `hf` 自动提供相同测试账号；
- 必须在独立临时数据库跑，不受授权将此数据写回生产；
- 测试结束清理其启动入口创建的进程与目录。

如修改浏览器测试，需要取 screen/snapshot、实际 URL 和请求证据，而不仅是测试脚本打印的“通过”。

## 6. 性能与 bundle

```sh
pnpm test:budget
pnpm test:performance
```

`bundle-budget.mjs` 计算 home、browse、book、read、settings、creator cold start 的 JS/CSS 原始和 gzip 值并对比当前预算。提高 threshold 必须有测量和真实需求，不能拿来隐藏性能退步。

`benchmark-ci.mjs` 由 `BENCHMARK_*` 控制目标、并发、请求量、P95/P99 门槛等。只向明确允许压测的本地/测试环境发起请求，避免生产或含写操作用户数据。

性能报告需区分服务端 SQL/请求延迟、SSR stream、HTML payload、网络和浏览器内长任务；不能把“首页 curl 快”当整个 UI 优化完成。

## 7. 发布前完整建议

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
