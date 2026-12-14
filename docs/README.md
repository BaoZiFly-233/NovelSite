# 海风团使用与维护手册

[页面截图](../README.md) · [路由](../app/routes.ts) · [站点配置](../src/config/site.ts) · [服务端配置](../server/src/config.ts)

## 本地预览

使用 Node.js 24 和 pnpm。在仓库根目录安装依赖并启动。

```sh
pnpm install --frozen-lockfile
pnpm preview
```

Windows 也可双击 `启动海风文库.cmd`。打开 <http://127.0.0.1:6034>，API 和 SSR 分别使用本机端口 `6035`、`6036`。再次启动会复用现有预览。按 `Ctrl+C` 结束整组服务。

预览读取已迁移的公开文库。`HAIFENG_LIBRARY` 指向同时包含 `library.db` 和 `uploads/` 的快照目录。Windows 未设置该变量时，启动器从 `%LOCALAPPDATA%/NovelSite/Haifeng` 选择最近修改的有效子目录。找不到快照时会提示配置路径。

每次新启动都复制快照，在临时副本中创建预览读者、作者与管理员。重启会重置服务端改动，浏览器仍可能保留本机偏好和游客进度。预览仅供本机使用。不要把生产库、审核材料或账号备份作为预览快照。

如需更新公开文库，在有权使用相关作品与图片的前提下执行 `node scripts/haifeng-snapshot.mjs`，再用 `node scripts/haifeng-import.mjs <快照目录>` 导入。将第二步输出的文库目录保存到持久位置并设置 `HAIFENG_LIBRARY`，重启后核对作品数、分卷、章节顺序和插图。

## 开发与数据归属

开发时参考[环境变量示例](../.env.example)和[服务端示例](../server/.env.example)，给 `DB_FILE`、`UPLOAD_DIR` 指定独立开发目录。分别运行 `pnpm server:dev` 和 `pnpm dev`。默认 API 端口为 `8787`，开发站点使用 `5173`。

| 位置 | 责任 |
| --- | --- |
| `app/` | React Router 7 路由、SSR 数据获取、元信息及错误响应 |
| `src/pages/`、`src/components/` | 页面布局、COSS 与 shadcn/ui 组件、交互及无障碍状态 |
| `src/lib/`、`src/services/` | API 客户端、路由动效、界面状态、账号切换和本机偏好 |
| `shared/contracts/` | 前后端共用的数据结构和校验规则 |
| `server/src/` | HTTP 路由、身份与权限、业务服务、SQLite、上传和后台任务 |

游客可阅读，公开注册获得读者身份。读者在创作中心提交创作计划，管理员在 `/admin` 审核。退回后可修改重申。认证作者可以管理本人的作品、草稿和章节。吧友认证与作者权限独立，审核截图只供审核人员查阅。

登录后的身份、投稿结果、收藏、阅读进度、书签、笔记、互动和通知以服务端记录为准。浏览器保存界面和阅读偏好、游客进度及按账号隔离的未发布草稿。离线阅读仅覆盖已缓存的公开章节。新增预取逻辑时，应在实际进入章节后再记录阅读。

### 交互约定

- 首页与书库以作品为主。站务、设置与创作页面复用统一标题、控件和主题色。正文排版跟随阅读器设置。
- 导航使用 `RouteLink`。浏览器原生页面转场不可用时由 Web Animations API 补充。翻章仅过渡正文。动效默认开启，关闭后同步停用自动播放及查看器转场。
- 首页和分类书库的封面与书名均进入详情。在详情页点击封面可查看大图。图片查看器按需加载 PhotoSwipe，支持滚轮、双指缩放与键盘退出。漫画默认单页阅读，关闭大图时同步当前页。
- 管理员可在「设置 → 站点展示」调整首页文案、季节或节日主题、公告显示及自动轮播。发布后对所有访客生效，不改变个人阅读偏好。

## API 与部署

服务启动后可查阅[接口目录](http://127.0.0.1:8787/api/docs)和 [OpenAPI](http://127.0.0.1:8787/api/openapi.json)。业务路径以 `/api/v1/` 开头，覆盖账号、作品、章节、互动、个人资料、创作及管理。浏览器通过统一客户端处理 Cookie 会话和错误。书架加入使用 `POST`，移出使用 `DELETE`，重复请求保持目标状态。

| 配置 | 用途 |
| --- | --- |
| `PUBLIC_SITE_URL`、`PUBLIC_API_URL`、`CORS_ORIGINS` | 对外站点与 API 地址、允许访问的来源 |
| `API_URL`、`VITE_API_URL` | SSR 访问 API 的内部地址与客户端构建时的地址。浏览器同源部署时后者留空 |
| `DB_FILE`、`UPLOAD_DIR`、`BACKUP_DIR` | SQLite 文件、媒体目录、备份目录，需要可写且持久化 |
| `RESEND_API_KEY`、`MAIL_FROM` | 邮箱验证与密码找回的邮件服务 |
| `METRICS_TOKEN`、`TRUST_PROXY`、`SSE_MAX_CONNECTIONS` | 监控授权、反向代理信任和事件流连接上限 |

生产环境设置 `NODE_ENV=production`、`AUTO_SEED=false`。密钥由部署环境注入。可使用 [Docker Compose](../docker-compose.yml) 启动，或执行 `pnpm build` 后分别运行 `pnpm server` 和 `pnpm start`。通过 HTTPS 同源代理 API 与 SSR，仅在受控代理后启用 `TRUST_PROXY`。通知 SSE 路径关闭代理缓冲，上传目录与数据库目录分开。检查 `/api/health`、受保护的 `/api/metrics`、邮件投递与通知连接。

## 备份与恢复

1. 运行 `pnpm server:backup` 创建数据库备份，使用 `pnpm server:backup --list` 查看。另行备份上传目录，保留对应时间点的异地副本。
2. 用 `pnpm server:backup --verify <文件名> --restore-drill` 在临时目录演练恢复。定期运行 `pnpm server:backup --verify-all --restore-drill` 检查全部备份。
3. 需要正式恢复时，先停止 API，确认目标库与备份文件，再执行 `pnpm server:backup --restore <文件名> --offline`。恢复匹配的媒体文件，重启后验证登录、目录、章节、封面及书架。

## 发布前检查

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

浏览器回归需要 ego-browser。在未设置 `HAIFENG_LIBRARY` 和 `PREVIEW_PORT` 的终端中运行 `pnpm preview:isolated`，另开终端执行 `pnpm test:browser`。该套件使用 `5724` 端口及固定测试书目，会创建临时账号和互动记录。完成后停止测试服务。

## 素材与许可

页面截图使用公开文库与临时预览身份。作品正文、插画、封面与标识的权利归各自权利人所有。霞鹜臻楷随附 [OFL 许可](../public/brand/LXGWZhenKai-OFL.txt)。贴吧表情由 [Waline Emojis](https://github.com/walinejs/emojis/tree/main/tieba) 整理，版权归原作者所有，随附 [GPL-3.0 许可](../public/tieba/LICENSE)。
