# 真实预览与快照

## 1. 日常使用只需要 `hf`

```sh
hf
```

主入口读取最近有效真实公开快照，启动或复用 API、SSR 和网关，健康通过后直接打开：

```text
http://127.0.0.1:6034
```

**默认不打开控制中心，不需要先同步，不选择 profile，不询问端口。** 数据或代码未变化时复用健康服务，避免重建与重启。

默认端口：

| 服务 | 含义 | 默认端口 |
|---|---|---|
| Gateway | 真实网站统一入口 | 6034 |
| API | 内部 API 与公开媒体 | 6035 |
| SSR | 内部页面服务 | 6036 |
| Control | `hf ui` 的可选管理中心 | 6009 |

Windows 可直接运行 `hf.cmd` 或双击 `启动海风文库.cmd`；POSIX 未配置 PATH 时使用 `./hf`。普通入口 `pnpm preview` 仍作为兼容命令。

## 2. 数据过硬约束

- 内容来源为 `https://haifengtuan.com` 的公开作品与公开关联内容。
- 不使用 `server/data/novelsite.db` 或生产上传目录的数据库“顺手启动”。
- 不自动 seed、fixtures，不将测试小说、章节或互动混入正式预览。
- 不注入源站用户、生产 sessions、Cookie、密码或审核私有图片。
- 没有有效真实快照时提示 `hf refresh`，不进行静默演示降级。
- 普通 `hf` 不触发联网刷新。有有效快照离线可以启动。
- 页面显示的公开作者信息是内容资料，不代表已经登录原站或真实生产身份。

`profile` 是底层概念。对普通用户优先解释为“真实只读”和“临时调试”，不需为看网站学习三套配置术语。

## 3. 真实只读与临时调试

### 真实只读

默认 `real-readonly`，profile `runMode=readonly`：预览真实公开内容，不主动创建本地测试登录身份，不将无约束写权限向公共网络开放。

### 临时调试

`real-lab` 为 `runMode=writable`：能在同一份真实公开作品上测试注册、登录、收藏、评论等交互。运行 copy 写入不影响最新有效快照。它不是“多混一套演示书”的许可。

可用控制中心「高级与诊断 → 配置方案」选择、复制和修改 profile。`dev` 是开发者 profile，不能当普通用户的第三个必选步骤。

## 4. 更新公开数据

```sh
hf refresh
hf refresh --agent
```

刷新显式发起联网同步，在 staging 中处理下载、转换、import 和校验。新数据满足当前验证器的全部条件后才可发布。

简化链路：

```text
公开目录 → 元数据/章节/图片 → 新 library.db
       → 结构/来源/关联/图片/hash 等校验
       → manifest.json → latest.json 原子发布
```

验证包含 SQLite `integrity_check`、`foreign_key_check`、schema/来源信息、UUID 与归属和顺序、作品/章节/图片计数、漫画页/插图关联和未解析段落、引用图片存在与 hash、封面 `-480.webp` 缩略图存在与可读，以及受管快照 seed/fixture/demo 章节标记检查。完整实现以 `scripts/hf/snapshots.mjs` 为准。

_managed snapshot_ 具有额外 manifest 和 `librarySha256` 等一致性信息。之前的迁移文库可能没有完整 manifest，工具会显示 legacy 状态并降级检查能力；不假装旧文件已经完成了同样的严格生成流程。`latest.json` 用于当前指针，文件 mtime 不能代替已验证发布语义。

## 5. 刷新不打断旧预览

- `latest.json` 指向的新 ready 快照和正在运行的 active snapshot 可以是两个不同 ID。
- `hf refresh` 不因同步成功强制重启已有健康服务或刷新正在看的页面。
- 状态可能包含 `pendingSnapshot`，它会给出 new snapshot、previous snapshot 和 diff。
- 用户在控制中心高级页面切换并重启，之后由受管服务运行新快照。
- 未运行预览时，随后 `hf` 将使用已发布的最新快照。
- 失败时保留旧有效快照；不原子覆盖成功的产物。

保留策略默认 2 份受管快照，可在高级配置调整。删除运行副本不等于删除快照；保留下载数据以支持离线使用和回滚。

## 6. 控制中心是有需要才用的辅助界面

```sh
hf ui
```

默认 URL 为 `http://127.0.0.1:6009/#token=...`，token 来自本机管理凭证。不得把完整控制 URL 写日志或提交到文档。

首页提供：预览状态、真实数据摘要、打开网站、刷新真实数据、复制 URL 和重启。高级页提供服务的启停/重建、快照历史/切换/回滚、详细日志/下载、诊断和 profile 导入导出。

### 生命周期语义

- 关闭控制 UI 标签页不停止预览。
- 结束控制 server 进程也不停止已独立的 API/SSR/gateway。
- 再执行 `hf ui` 会复用或启动管理 UI。
- 无论 control UI 是否存在，`hf down --agent` 都应能根据受管进程状态停止对应服务。
- `down` 只结束登记且校验归属的受管进程，不能广泛 kill 所有 Node。
- 生命周期操作共享锁；查询、日志和同步历史不应无故写锁系统。

### 安全

- 控制 UI 本机监听，写操作校验 token、Origin、Content-Type 和 action。
- 预览站点不嵌入 control iframe；也不要为嵌站修改生产 CSP。
- 默认不启用 CORS，不把管理接口通过发布代理暴露。
- LAN 不是默认场景；启用时必须指定明确监听地址和独立密码。
- 调试导出也要考虑日志、Authorization、Cookie 和匿名 cache secret 脱敏。

## 7. 验证最小流程

日常启动：

```sh
hf --agent
hf status --agent
```

更新：

```sh
hf refresh --agent
```

返回 `newSnapshotReady` 不等于 active snapshot 已完成切换。用 `hf status --agent` 分别看 `latestSnapshotId` 与 `activeSnapshotId`，再于控制中心主动切换。

停止：

```sh
hf down --agent
```

错误诊断：

```sh
hf doctor --agent
hf logs --agent
```

完整字段及错误恢复见[CLI 与 Agent](cli-and-agent.md)。如果只想React应用开发，无需为了每处代码修改都重新抓取公开文库，参考[开发手册](development.md)。
