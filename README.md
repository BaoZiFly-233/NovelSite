# 有男不玩ML · 原创作品据点

一个非盈利民间团体的原创作品文库。没有广告、没有付费章节，推广位仅用于站内作品、活动与共建招募。

项目采用 **React Router 7（SSR）+ Tailwind CSS v4 + COSS/shadcn** 前端与 **Node 24 原生 TypeScript + SQLite（`node:sqlite`）** 独立后端，全栈已实现真实数据与登录会话打通。

## 文档导航

| 文档 | 说明 |
| --- | --- |
| [`docs/architecture-plan.md`](docs/architecture-plan.md) | **架构诊断与升级方案**（前端稳定美观 × 后端可靠高性能，含分阶段路线图与验收标准） |
| [`docs/ui-components.md`](docs/ui-components.md) | **前端设计系统、UI 组件与动效规范**（COSS/shadcn 分工、主题色、三档动效、阅读字体） |
| [`server/README.md`](server/README.md) | **后端架构、配置、安全、备份与生产部署手册** |
| [`server/API.md`](server/API.md) | **REST API v1 接入文档**（鉴权、错误码、接口目录、SSE 与前端接入对照） |

## 核心功能

| 模块 | 说明 |
| --- | --- |
| **首页** | 轮播强推、分类入口、热门连载、最近更新、排行榜、最新段评、站内推广位与公告 |
| **展览（书库）** | 分类 / 状态 / 字数 / 标签筛选，多维排序，网格与列表视图，分页 |
| **作品页** | 简介、目录、书评、段评精选、同类推荐、收藏、二维码分享卡片；作者/管理员可更换封面 |
| **阅读页** | **点击段落展开段评**、段内热评、章评、章节评价、书签、划线笔记、TTS 朗读、弹幕、目录、阅读锚点记忆、快捷键、6 套阅读主题与多款开源中文字体 |
| **社区与个人** | 主题书单、书评、关注、个人主页（含可选公开的吧友认证展示）、书架与阅读历史、阅读时长统计 |
| **创作与认证** | 读者申请认证作者、创建/编辑作品、写作自动存草稿、幂等发布章节、数据看板、推广位申请 |
| **账号与通知** | 公开注册与独立登录账号、Resend 邮箱验证/绑定/找回密码、多设备会话管理、贴吧吧友认证、通知中心与偏好设置 |
| **SEO 与订阅** | 全站 SSR HTML + meta/canonical/OG 图，后端提供 `/sitemap.xml`、`/robots.txt`、`/rss.xml`、`/feed.json` |

## 技术栈

- **前端 / SSR**：React 19、React Router 7 Framework Mode、Vite 8、Tailwind CSS v4、COSS UI（Base UI）+ shadcn/ui（Radix）、Zustand、Sonner、Oxlint
- **后端**：Node 24 原生 TypeScript、`node:sqlite`（WAL + 外键 + 事务）、sharp 图片转码、`scrypt` + SHA-256 可撤销会话、Resend 邮件 API、SSE 实时推送
- **部署与测试**：Docker Compose（`api` + `web` + `nginx`）、`node:test` 后端集成测试、SSR 冒烟测试、`ego-browser` 隔离预览真浏览器测试

## 快速开始

需要 **Node.js 24+** 与 **pnpm 12+**。

```bash
# 1. 安装依赖
pnpm install

# 2. 灌入演示数据（约 13 秒；可用 SEED_COMMENT_SCOPE=first 缩短至约 5 秒）
pnpm server:seed

# 3. 启动后端 API（终端 A，http://localhost:8787）
pnpm server

# 4. 启动前端 SSR 开发服务器（终端 B，http://localhost:5173）
pnpm dev
```

开发模式下 Vite 已自动将 `/api`、`/uploads`、`/og` 代理至 `http://127.0.0.1:8787`。

### 常用命令

```bash
# 代码质量与构建
pnpm lint              # Oxlint 静态检查（含组件引入边界约束）
pnpm typecheck         # 生成 React Router 类型 + 前端 tsc 检查
pnpm server:typecheck  # 后端严格类型检查
pnpm build             # SSR 生产构建
pnpm start             # 启动 SSR 生产服务（http://localhost:3000）

# 测试
pnpm server:test       # 后端端到端集成测试（独立临时 SQLite）
pnpm test:ssr          # SSR 构建产物冒烟测试
pnpm test:browser      # 隔离预览 + ego-browser 真浏览器测试
pnpm test:browser:v2   # 管理后台、跨标签同步、阅读预取与补报
pnpm test:budget       # 构建后校验客户端 JS/CSS 预算
pnpm test:performance  # 自动启动隔离 API，校验 P95/P99 与 SQLite 争用

# 数据备份
pnpm server:backup     # 创建一致快照（支持 --list / --prune / --restore）
```

### 本地演示账号与接口入口

构建后运行 `pnpm preview:isolated`，访问 <http://127.0.0.1:5724>。该命令启动 API、SSR 与同源代理，使用临时数据库和上传目录；按 Ctrl+C 一并停止三个服务。自定义端口使用 `PREVIEW_PORT`，对应 API 和 SSR 分别占用其后两个端口。管理员登录后可从账号菜单进入独立 `/admin` 工作台。

- 演示账号（仅非生产环境有效，默认密码 `demo1234`）：读者 `banzhan`、作者 `qingya`、管理员 `admin`
- 在线 API 文档：<http://localhost:8787/api/docs>
- OpenAPI 3.1：<http://localhost:8787/api/openapi.json>

## 账号安全与生产配置要点

- **读者注册与身份**：公开注册默认创建 `reader` 账号；登录账号（`handle`）固定不变，昵称可改。作者身份需在创作中心提交申请由管理员审核；吧友身份可在设置页提交审核并自主控制主页公开项。
- **密码与会话**：新密码 8–72 位，采用 `scrypt` 加盐存储；修改密码会使其他设备会话立即失效，邮箱重置密码会使全部设备下线。
- **邮箱验证（选填）**：未配置发信服务时可正常无邮箱注册；启用邮件需在 Resend 验证发件域名并为 **API 服务**配置 `RESEND_API_KEY` 与 `MAIL_FROM`（切勿写入 `VITE_` 前端变量）。验证码 6 位数字、10 分钟有效、60 秒冷却、连续错 5 次失效。
- **反向代理安全**：直连 API 时保持 `TRUST_PROXY=false`；仅当 API 位于内网且前方由可信反向代理覆写 `X-Real-IP` 时设为 `true`（仓库内 `docker-compose.yml` 已按内网 API + 单层 Nginx 配置）。

## 目录结构

```text
.
├─ app/                 # React Router 7 路由、root、SSR loader、SEO meta 与缓存头
├─ src/
│  ├─ components/
│  │  ├─ coss/          # COSS UI copy-and-own 源码（仅允许 ui/ 内部引用）
│  │  ├─ ui/            # 唯一对外基础组件层（含 motion.css）
│  │  ├─ common/        # 封面、Logo、等级徽章、头像、推广位、空状态
│  │  ├─ layout/        # 导航栏、页脚、通知铃铛、全局搜索、主题切换、登录弹层
│  │  ├─ book/          # 书籍卡片、书评卡片、分享弹层
│  │  ├─ reader/        # 段评面板、阅读设置、目录、弹幕、划线工具
│  │  ├─ social/        # 评论线程等社交互动组件
│  │  ├─ notification/  # 通知条目与偏好设置
│  │  └─ promo/         # 推广位申请表单
│  ├─ pages/            # 页面视图（含账号安全、作者申请、贴吧认证）
│  ├─ services/         # Zustand 状态与后端 API 适配层
│  ├─ hooks/            # 阅读锚点、TTS、媒体查询等自定义 Hook
│  ├─ config/           # 站点文案、导航、分类、默认公告
│  ├─ data/             # 演示数据与生成器（供后端 seed 复用）
│  └─ lib/              # API 客户端、共享校验规则、字体注册表、路由动效
├─ server/              # Node 24 独立后端（routes / services / db / lib / seed / test）
├─ deploy/              # Nginx 生产与 Docker 反向代理配置
├─ scripts/             # SSR 冒烟、真浏览器冒烟、隔离预览启动脚本
└─ docs/                # 架构升级方案与前端设计规范
```

## 前后端数据职责划分

- **服务端持久化（后端 API + SQLite）**：账号与会话、个人资料、头像与封面上传、作品与章节、书架与置顶、阅读历史与阅读锚点、书签、划线笔记、阅读时长、评论/段评/书评/书单、点赞与关注、通知与偏好、作者申请、吧友认证、推广位申请。
- **浏览器本地持久化（`localStorage`）**：主题明暗与配色、动效偏好、搜索历史（`zhiyuan-ui`）、阅读器排版偏好（`zhiyuan-reader`）、未登录游客的临时阅读进度（`zhiyuan-guest-progress`）、创作页本机草稿备份（`zhiyuan-draft:*`）。
- **阅读缓存**：下一章在进度达到 70% 或前台停留 15 秒后预取，内存最多 12 章、有效期 2 分钟；进入章节后独立补报阅读。生产构建的受控 Service Worker 缓存书架作品最近访问的公开章节（HTML/数据各最多 5 项、24 小时）和已用资源/字体；首次访问、未缓存的章节及账号操作仍需要网络。登录凭证与个人 API 响应不写入该缓存。BroadcastChannel 同步主题、书架变更、通知状态与阅读位置，接收端按当前账号隔离。

## 演示素材说明

- 演示书目、作者与正文均为虚构内容；站点名、标语与分类配置集中在 `src/config/site.ts`。
- 演示用等级图标（`public/levels/lv0…lv6.svg`）仅作纯展示装饰，不含任务或权限差别；正式公开运营前建议替换为自有原创图标资源。
