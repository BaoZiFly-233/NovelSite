# 贡献流程

## 1. 变更原则

- 先读 [AGENTS](../AGENTS.md) 与任务专题，由当前实现决定修改路径。
- 将 diff 限定在用户需求、直接依赖修复、必要文档/测试，不做夹带的全面格式化或服务重构。
- 优先扩展现有 route/service/component/helper；不创建第二套 API、数据层、router 或预览 manager。
- 默认不新增依赖。大型依赖影响 bundle、SSR/runtime Windows、字体、授权和安全，应在决策与测量后再引入。
- 修改行为就加/改最接近行为的测试，不用只增加类型 mock 避免真实失败。

## 2. 开始前的边界

先回答：

1. 修改哪一种数据 (业务 / HF snapshot / 临时 run / browser / 测试 fixture)？
2. 公开契约改变了吗？SSR、clients、OpenAPI、旧会话/旧缓存会受影响吗？
3. uuid/URL/路由或缓存 key 兼容性如何保证？
4. 权限和资源归属在服务端哪里验证？
5. 需要迁移、备份、回滚吗？
6. 最小测试及浏览器/性能验证场景是什么？

规模小的问题通常不需要新增 ADR；长生命周期约束可以在 `docs/decisions/` 记录，而不是塞进交接聊天。

## 3. 数据、UI 和动效约束

- 普通 `hf` 永远使用已验证真实公开快照；缺数据明确失败，不填 demo。
- 生产业务库和上传目录不拿来做试验，测试先准备独立 DB_FILE/UPLOAD_DIR。
- `preview:isolated` 使用测试身份/fixtures 时必须说明它是隔离测试，不能污染普通预览文档或数据。
- 新 API 同时拥有 schema、输入验证、错误、权限、同源契约与合适 cache。
- UI 修改包含 loading/error/empty，键盘/focus、移动、light/dark、reduced-motion。
- 对阅读器和默认 UI 的性能优化应首先去除重复请求/捆绑、不删减真实功能；应测量而非猜。

## 4. 代码风格

- 保持仓库现有 TypeScript/TSX/ESM 风格和已有 lint/type。
- 过期注释、公开命令和文档一起更新，别留下另一个实现含义。
- 避免 JS global CSS broad resets、神奇 magic URL 和源站专属 ID 硬编码。
- 后台副作用标记边界：邮件、请求、任务、SSE、cache、日志。
- 用户可见错误保留可恢复操作；服务端/Agent错误有稳定 code。
- 不使用 `any`、忽略 lint、skip/soft-fail 或将 `catch { return [] }` 作为 permanent workaround 隐藏根本问题。

## 5. 验证与结果

参照 [测试矩阵](testing.md)：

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

这不是每次都必须机械全跑的 SQL debugging 方案；按影响选最小覆盖，发布再采取完整建议。Browser/performance/真实快照流程按其前提独立进行。

只有运行过且成功才声称“通过”。未完成项、环境问题、行为差异、暂时跳过的 check 都如实写。

## 6. 文档更新

| 改了什么 | 同步什么 |
|---|---|
| CLI、JSON、退出码 | `cli-and-agent.md` + 相关 tests |
| 快照流程、模式、隔离 | `preview-and-snapshots.md`、`data-and-contracts.md` |
| 模块职责、路由或技术路径 | `architecture.md`、`development.md` |
| 环境变量/profile | `configuration.md`、对应 env 示例 |
| API/权限 | `backend.md`/`security-and-permissions.md` 必要的概念说明 |
| 测试命令和预期 | `testing.md`、实际 `package.json`/scripts |
| 部署和故障恢复 | `deployment-and-recovery.md`、`troubleshooting.md` |
| 阶段目标与剩余问题 | `handoff.md` |
| 重大长期决策 | 新 ADR，并在 decisions 索引追踪 |

根 README 是图文产品导览；开发细节优先放 docs 对应专题，不重新堆积单页大手册。截图资源路径被其引用，不要当旧文档删除。

## 7. 交付模板

```text
目标：
修改：
数据与兼容边界：
文档更新：
已运行验证：
浏览器/性能证据（如适用）：
未验证/已知问题：
下一步：
```

涉及长期交接时按[交接](handoff.md)更新。不要提交 `.haifeng/` 运行状态、控制Token、临时数据库、私有上传或含秘密的 benchmark 输出。
