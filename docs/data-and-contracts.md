# 数据、数据库与契约

## 1. 四类数据必须区分

| 类型 | 位置 | 用途 | 是否可清理 |
|---|---|---|---|
| 业务数据库 | `DB_FILE` 指定的 SQLite | 正式用户、作品、互动、创作与管理 | 不应随手删；须备份恢复 |
| 业务上传目录 | `UPLOAD_DIR` | 上传媒体、头像、内容图片和私有证明 | 与 DB 从同一时间点考虑 |
| 真实内容快照 | HF 快照目录下的 `library.db`、uploads 和 manifest | 源站公开内容的已验证且不可变副本 | 按保留策略删除过期版本 |
| 临时运行副本 | HF 当前 profile 的临时 runs 目录 | API 实际运行，调试互动和数据隔离 | 停止后可清；不删除有效快照 |

数据库名字不叫“快照”并不能证明它的安全属性。检查进程环境、HF profile 和运行状态，而不是看文件名。

## 2. 业务库与真实快照的区别

业务库由产品写入，包含账户、互动、审核、创作等持久化状态。其备份用于恢复该业务服务。

真实预览库来自 `https://haifengtuan.com` 的公开内容转换；它应是可追溯数据制品。默认 `hf` 使用验证有效的公开快照，并关闭 auto-seed 和 demo login，不向用户自动提供固定测试身份。

**preview 的公开作者资料是内容，不等于生产账号，不应关联源站会话或生产徽标。** 临时调试可以有账号和互动，但它们只影响当前运行副本。详见[真实预览](preview-and-snapshots.md)。

## 3. 业务 SQLite 入口与约束

事实来源：`server/src/db/schema.ts`、`client.ts`。

- 单一共享 `node:sqlite` DatabaseSync connection。
- 启用 WAL、foreign keys、5000 ms busy timeout、NORMAL synchronous、statement cache 与查询指标。
- 日期统一为 ISO 8601 字符串；计数等冗余字段由业务服务保持同步。
- schema 返回 `CREATE TABLE/INDEX IF NOT EXISTS` 基础结构，and `ensureColumn` 用于当前向前补列。
- `all`、`get`、`run` 使用参数化 SQL；不要把用户输入拼进 SQL 或不可信标识符。
- `transaction` 使用 `BEGIN IMMEDIATE`，回调异常回滚，当前 API 为同步事务，必须避免在事务里等待异步网络。
- 起点 schema 版本和 `meta` 的特定版本标记有区别；不要仅存一行版本号就认为可回滚所有历史迁移。
- 慢 SQL 会以脱敏 SQL 写日志，并按慢查询与 SQLite busy 增加指标。

## 4. 主要表域

不必手工复制全量表清单，按功能面快速定位：

- 身份和会话：`users`、`sessions`、邮箱验证和可撤销会话。
- 作者与吧友：作者申请、审核记录、审核证明、可见性偏好。
- 作品和阅读：`books`、`book_tags`、`chapters`、段落、图片/漫画、阅读导引。
- 互动：评论、段评、回复、评分、投票、reaction、收藏、阅读进度。
- 社区：书单、书单项目、用户关系和通知。
- 创作：草稿、历史、导入、稿件和作者工作台。
- 站务：公告、展示、支持工单、管理审核和运营任务。
- 运维：meta、统计和维护记录。

先通过 schema、导入器和相关 service 找 join 与外键，不要凭前端缺字段直接加可空列。

## 5. 修改数据库时的检查清单

### 作品与阅读记录

- `chapter_revisions` 保留提交时的内容，`editorial_submissions` 管理版次、审核和排期。`chapter_publications` 指向公开修订，阅读和检索仍取 `chapters` 的已发布投影。回收保存在 `recycled_publications` 的指针，恢复时复用。旧作品没有发布指针仍可读。旧版审核表的约束升级需在临时副本验证外键、审核历史与回退。
- `shared/contracts/library.ts` 统一书架和续读摘要。`shelf_preferences` 从属于用户与书的收藏关系，移出书架后级联删除；旧收藏默认开启提醒、未分组，未明确设置状态时根据是否有进度显示准备阅读或正在阅读。
- `chapter_reads` 按人、章去重，只由跟踪阅读写入；更新版本优先比较公开修订 ID，旧章比较更新时间。统计为打开过的章节及其正文字数，不能推断逐字读完。历史中没有的逐章访问不倒推。清空历史同时清除逐章标记，保留续读位置、笔记与书签；已下架作品、回收章节不提供续读链接。
- `catalog_tags` 映射标签别名，不批量重写原始标签；主子分类与公约版本由运营数据驱动。`notice_order` 为跨页选择固定顺序上界，避免清理后重用 ID 造成误删。`support_receipts` 按用户和请求标识防止重复站内回复；投递记录与消息关联，不保存收件人明文地址。
- `shared/contracts/notifications.ts` 定义通知类型和筛选组。`interaction` 汇总点赞、评论、关注与提及；`service` 汇总系统、管理与等级。两组只用于筛选和计数，不作为消息类型写入数据库。列表和批量操作使用相同范围；`counts.all` 是全局未读总数，不能将分组与子类重复相加。跨页选择携带 `through`、排除项和未读版本；未读范围过期时返回 `NOTICE_SELECTION_CHANGED`，客户端提示重新选择。

1. 找读取和写入位置，确认不是表列含义已经存在却重复生成。
2. 确保空库创建、已有库向前补列、外键与级联、删除语义一致。
3. 需要多个写入保持一致时使用事务；外部请求和慢任务移到提交后。
4. 为实际查询组合建立索引，而不是数量优先。
5. 检查 `books_fts` 等派生数据与原始书目的同步，触发器版本或初始化不能靠重复全量 SQL 盲目覆盖用户内容。
6. 确认公开缓存失效。`run()` 对一组已知业务表关联 `home:`、`site:`、`seo:`、`book:`、`chapter:`、`rankings:`、分类缓存采取失效；新表/新路由不能只加 SQL 而忘记缓存。
7. 浏览量等低精度写入可使用延迟策略 `runDeferred`，但正式用户互动不能借延迟缓存丢写。
8. 测试空库与旧库，各方查询次数与正确性；涉及持久化业务必须考虑备份/回滚。

### 查询与性能

- 列表需要同域用户、tag、统计时优先批量方式，不能先复构成 N+1 再仅靠 HTTP 缓存掩盖。
- 引用 service 内 SQL 的实际列表和 WHERE/ORDER BY 来评估索引；阅读器频率高，应关注分页和导航。
- 数据库慢 SQL、SQLite busy 和查询总量可从服务端运行指标辅助判断，但不能把添加更多缓存当唯一优化。
- 服务端测试足够证明接口行为，但不能替代默认 SSR/浏览器性能测量。

## 6. API 契约与数据引用

`shared/contracts/` 适合：

- 前后端共同使用的实体子集、分页与阅读导航。
- 作品 format、展示状态、内容限制和站点展示规则。
- 评论、user profile、guide、support 的共享约束。

它不合适承载：

- DB 内部的密码哈希、session token、完整审核证明连接。
- UI private state、临时 requestId 或平台特殊类型。
- 未鉴权公开 SSR 所需的私有内容。

新增接口请明确：

```text
method + /api/v1/path
调用方：浏览器 / SSR / 管理端
鉴权与所有者检查
request / response envelope
null 与空数组语义
分页、排序和默认值
缓存公开性与失效
错误状态与退出的交互反应
```

正常成功体使用路由现有 envelope（常见形状 `{ data, ... }`），异常由服务端错误统一处理。不能为省事在不同 API 同字段中返回相异数据类型；若响应属于页面聚合，应标出 entities/authorInfo/reply 等关系，客户端不得猜测。

## 7. 浏览器状态

- SSR `ContentSnapshot` 是请求当时的页面数据，不是跨请求数据库。
- 浏览器 cookies/会话与 `src/lib/api.ts` 中内存 sessionId 协同；不应保留已废弃原 token 作为长期权威来源。
- 登录、登出、会话更换要防止旧请求覆盖新账号，当前客户端有 mutations 串行机制与跨标签同步。
- 阅读偏好、主题和局部草稿可以有本地版本，但服务端账号、正式上传、真收藏、通知和正式阅读记录以 API 为准。
- 离线阅读仅允许已获公开章节和已有缓存，不因 service worker 命中就把私有内容公开缓存。

## 8. 备份与恢复边界

使用 `pnpm server:backup` 针对业务 DB 创建一致性备份。不能把它当 HF snapshot 的刷新命令。恢复业务库必须离线并保护当前库，详细见[部署与恢复](deployment-and-recovery.md)。

HF snapshots 是独立制品，包含 manifest 与资源验证，不要给 `latest` 起备份数据库的用途。
