# 部署、备份与恢复

## 1. 生产和 HF 预览是不同运行路径

生产部署服务用户及其业务数据；HF 预览验证公开内容快照。不要把 `hf ui`、HF snapshot 目录、测试身份当作生产运维方式。

生产链：

```text
HTTPS → nginx → web(React Router SSR :3000)
                ├─ 内部 API_URL → api(:8787)
       → /api /seo /og /rss /sitemap → api
       → /uploads → 明确允许的持久化媒体
```

业务 SQLite 与业务上传目录属于同一个持久化数据域，但对象生命周期不同，恢复时需要成对考虑。控制中心 6009 不能被生产转发规则暴露。

## 2. 容器部署

仓库有 `docker-compose.yml`、`Dockerfile`、`Dockerfile.web` 和 `deploy/nginx.docker.conf`。

```sh
docker compose config
# 审核环境、挂载和镜像后：
docker compose up -d --build
docker compose ps
```

compose 存在 api、web、nginx，默认通过 nginx 8080 暴露 Web。其命名与镜像是当前基础设施的配置，不在文档中另造一套 override。

至少配置：

- `NODE_ENV=production`、`AUTO_SEED=false`、`ALLOW_DEMO_LOGIN=false`。
- `DB_FILE`、`UPLOAD_DIR` 指向可写可持久化目录。
- `PUBLIC_SITE_URL`、`PUBLIC_API_URL` 和内部 API `API_URL`。
- 正确 `CORS_ORIGINS`、邮件配置、metrics token、匿名 cache secret。
- 上线前核对 `GET /api/v1/auth/options` 的 `mailEnabled` 和 `emailRequired`。无邮件配置默认允许注册，需要强制验证时显式设置 `EMAIL_VERIFICATION_REQUIRED=true`。切换为强制验证后，未验证的读者需先绑定邮箱才能继续评论。邮箱绑定、签发邀请码和自助找回密码始终要求验证。
- `TRUST_PROXY` 仅在确定代理可信时 true。
- 凭据由 secret/deployment manager 注入，不硬编码入 Docker image/compose commit。

容器 nginx volume `ml-data` 存放数据，web 不拥有上传业务数据的事实来源。更新镜像前决定 SQLite migration 的兼容性、数据库备份与回滚方式，不回滚代码时贸然用不兼容新库。

## 3. 反代和网络

nginx 已包含 API、静态 uploads、OG/SEO、sitemap/RSS 和 SSR 转发。SSE 独立 location：

- HTTP/1.1；
- Connection 清空；
- `proxy_buffering off`，`proxy_cache off`；
- 长读超时（当前示例 1h）；
- 连接限制。

HTTP 普通 API 没有全局 SWR 代理缓存；应用层 `Cache-Control`/`Vary` 也必须保留。`/uploads/` 当前 nginx 示例为公开 immutable media 服务，修改代理配置时**不得无意让私有上传/审核材料公开**，涉及私有材料回源专用校验。

安全要求：

- 公网外部 TLS terminated 位置明确，`X-Forwarded-Proto` 真实可信。
- Host、真实 client IP 和 CORS 与实际 origin 一致。
- 保持 `frame-ancestors`、nosniff 和应用 CSP，不按代理喜好删除。
- secret、数据库和运行状态不能挂到公开 static 目录。
- metrics 需要授权 token，logs 不含 Cookie/Authorization。
- 检查 proxy size、timeout、upload和SSE限制是否与应用项一致。

直接设 `0.0.0.0` 只说明服务 listen，不说明已经安全可公开访问。控制端 LAN 的安全规则见[配置](configuration.md)。

## 4. 业务数据库备份

命令事实来源：`server/scripts/backup.ts`。

```sh
pnpm server:backup
pnpm server:backup --list
pnpm server:backup --verify <文件名> --restore-drill
pnpm server:backup --verify-all --restore-drill
```

创建路径由 `BACKUP_DIR` 决定，默认 DB 所在目录下的 `backups`。文件为带时间戳/PID 的 SQLite `.db`，通过 `VACUUM INTO` 创建并检查 integrity/foreign keys。

恢复演练还会验证表行数、临时恢复 DB 的 integrity，并清理 temp。它是“能恢复 SQLite”的证据，**不涵盖上传媒体、环境变量、反向代理和登录后的全部业务行为**。

业务上传需按相同业务时间点另行备份，最好有异地副本。若要求 DB 和媒体严格同一个服务点，须配合停止写入或使用一致的存储快照策略；只复制媒体目录而没有确认 DB 版本可能在恢复后出现孤儿引用。

## 5. 业务库恢复（高影响操作）

先确认：

1. 这是 business DB，不是 HF latest snapshot。
2. 当前 API 已停止，不让另一个进程写入。
3. 当前 DB、所选备份、媒体版本和 schema/code 版本都有清单。
4. 存储的恢复前安全副本有保护，不通过公网 URL 导出。
5. 恢复环境、DB_FILE 和 backup filename 都正确，再执行：

```sh
pnpm server:backup --verify <文件名> --restore-drill
pnpm server:backup --restore <文件名> --offline
```

脚本对拒绝错误情况有保护：

- 必须带 `--offline`；
- 源文件不能是当前数据库；
- 恢复前先对源完整性/恢复演练；
- 当前库若存在先创建 before-restore safety DB；
- 如果当前库仍有 WAL/SHM 文件，会提示确认 API 已停止；
- 完成复制后仍需检查应用。

恢复媒体匹配的版本，再启动并验证：health、目录/章节、覆盖封面、身份、书架和上传的访问范围。现在能“启动”不能推断旧会话和未发布内容已全部恢复。

备份清理：

```sh
pnpm server:backup --prune 14
```

默认为指定天数阈值，并总是跳过最新的一份。不是自动异地备份替代；先确认保留周期、容量和恢复目标。

## 6. HF 快照保留与恢复

HF snapshot refresh/verify/latest/rollback 是预览制品的操作，`hf down` 清理临时运行副本，保留有效快照。hf rollback 与业务 `--restore` 完全没有互换性。

- 旧预览可以在刷新后继续服务，latest 和 runningSnapshot 分离。
- retained snapshot 是公开内容，不应因含 library.db 就把它当生产数据库备份。
- 若新作品/章节异常，通过控制 UI 选择之前已验证快照，并记录原因。
- 不得把运行中的 SQLite WAL/SHM 单独当不可变制品压缩复制。

### 公开内容增量导入

`hf refresh` 仅更新公开快照。需要把公开作品同步到已有业务库时，先备份业务库和上传目录。使用同一版部署代码，在离线副本演练，显式设置 `DB_FILE` 与 `UPLOAD_DIR` 指向已初始化的业务库和独立媒体目录。

1. 运行 `pnpm server:sync <受管快照目录>` 只读预演。需要带来源和数据库哈希的 manifest。核对新增、接管、更新、未变、媒体数量及 `conflicts`。
2. 停止写入后运行 `pnpm server:sync <受管快照目录> --apply --offline`。该命令仅合并无冲突的公开作品。进程退出码非零表示失败，检查报告和备份后再处理。正常退出也需逐条核对冲突列表。
3. 再次预演并重启服务，核对章节、封面、插图、段评及书架。回退使用同一时间点的业务库和媒体备份。进程被强制终止时可能留下尚未引用的新媒体。

`content_sources` 按来源和公开 UUID 记录导入摘要。旧库首次接管要求公开内容与基准快照一致，若已分叉可先用原基准快照建立映射。账号已被认领、作品本地修改、来源缺书缺章或人物移除时保留本地记录，人工核查。不会以源站账号覆盖本站登录身份。重复运行不重建书架、投票或创作数据。

## 7. 滚动改版

本次功能涉及双审表约束升级、私有插画和验证器加密。先在离线副本运行当前版和 `PRAGMA foreign_key_check`，核对既有投稿、章节、作者及工单；旧版不能读取新状态时禁止混跑。切换前应暂停写入和排期，保留数据库、上传目录（含 private）、构建产物及密钥版本的同一时间点。回退时停止新版服务，保留故障现场副本，恢复配套版本后验证动态码、公开章、私稿权限和未完成任务；切换后若已有新写入，先核对增量，不能用旧快照直接覆盖。

建议顺序：

1. 检查变更数据契约、迁移和缓存/媒体兼容性。
2. 生成业务备份和媒体时间点，执行恢复演练或记录已有验证。
3. 构建新镜像，检查类型、测试与部署配置。
4. 在隔离的预发布环境验证 SSR、上传、私稿权限和审核发布流程；真实只读预览只核对公开内容。
5. 停止适当服务、切换目标、启动健康检查。
6. 验证登录、写操作、SSE、邮件、图片、SEO、范围和隐私 caches。
7. 出现回滚条件时，区分单纯代码回滚和数据 schema 回滚。

SQLite backend 当前是单进程共享状态，开启多实例前不能只改副本数；需要考虑 DB 写并发、缓存一致性、通知和作业重复运行。

`server/test/editorial-migration.test.ts` 在临时库演练旧审核表升级和离线回退：先备份，再升级并新增目录申请和书架设置，回退后核对旧投稿与处理记录，最后从 `before-restore` 安全副本找回新数据。该用例验证 SQLite 和备份脚本；目标环境仍需将版本匹配的应用、上传目录和验证器密钥一起恢复演练。

## 8. 上线核验

- `/api/health`、真实首页、SSR 状态码和 `/api/docs`/`openapi.json`。
- 受保护的 metrics，确保没匿名泄漏秘密和运营指标。
- 登录/退出/找回邮件，及你的关键正向/负向权限 flow。
- 首页、书库、详情、小说、漫画、封面、私有上传访问。
- 写后即时公开页面更新、CDN/缓存 Cookie variation。
- SSE 不断被 proxy 缓冲，错误可重连。
- 日志无密钥、正文泄露，告警能对应 requestId。
- 备份路径持续可写，恢复流程实际在近期执行过。

不要从容器“Running”、端口可连接、backup 存在就推定数据可恢复或用户完全可用。
