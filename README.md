# 有男不玩ML · 原创作品据点

一个非盈利民间团体的小说站。没有广告、没有付费章节；推广位只用于站内作品、活动与共建招募。

前端已迁移到 **React Router 7 Framework Mode + SSR**，保留原有 React 组件、Tailwind v4、shadcn/Radix 与 motion。核心页面的书籍 / 章节 / 社区 / 用户数据由 loader 从后端 API 读取；登录、头像/封面上传、资料保存已接真实后端，书架与点赞等交互仍使用 `localStorage`。独立后端（Node 24 原生 TypeScript + SQLite）提供认证、书库、章节、段评、动态、书评、书单、等级、通知、创作中心、推广位、审核后台、SSE 实时通知等能力；接入方式见 [`server/API.md`](server/API.md)。

## 启动

```bash
pnpm install
pnpm dev        # SSR 开发服务器 http://localhost:5173
pnpm typecheck  # 生成路由类型 + tsc
pnpm build      # SSR 生产构建
pnpm start      # 本地运行 SSR 产物 http://localhost:3000
pnpm test:ssr   # SSR 冒烟测试
pnpm test:browser # 真浏览器测试（本机 ego lite）
```

需要 Node 24（`node:sqlite` 与原生 TypeScript 运行）。

## 启动后端

```bash
pnpm server:seed       # 灌入演示数据（约 13 秒）
pnpm server            # http://localhost:8787
pnpm server:test       # 17 组端到端集成测试
```

- API 文档：<http://localhost:8787/api/docs>
- OpenAPI：<http://localhost:8787/api/openapi.json>
- 演示账号：`banzhan` / `demo1234`；管理员 `admin` / `demo1234`
- 后端目录、部署、备份与安全说明：[`server/README.md`](server/README.md)
- 前端接入对照与示例：[`server/API.md`](server/API.md)
- SEO：SSR 页面 + 每页 meta/canonical/JSON-LD；后端仍提供 `/sitemap.xml`、`/robots.txt`、`/rss.xml`、`/feed.json`、动态 OG 图。Nginx 示例见 [`deploy/nginx.conf.example`](deploy/nginx.conf.example)
- 浏览器测试：`pnpm test:browser`，默认使用 `C:/Program Files/Citro Labs/ego lite/Application/ego.exe`，可用 `EGO_LITE_PATH` 覆盖；不下载 Chromium

- 组件用法与动效维护：[UI 组件与动效约定](docs/ui-components.md)

## 做了什么

| 模块 | 内容 |
| --- | --- |
| 首页 | 轮播强推、推广位、指标条、热门连载、最近更新、排行榜、最新段评、社区动态 |
| 展览（书库） | 分类 / 状态 / 字数 / 标签筛选，排序，网格与列表视图，分页 |
| 书籍页 | 目录、书评、段评精选、相关动态；收藏、分享卡片（带二维码）；作者、编辑与管理员可更换封面 |
| 阅读页 | **点击段落画出虚线并展开段评**（虚线按行跟随文字）、段内热评、章评、章节评价、书签、划线笔记、朗读、弹幕、目录、进度记忆、快捷键 |
| 社区 | 动态、话题、书单、点赞 / 评论 / 回复 / 转发 |
| 等级 | 只保留一个纯展示的等级图标（B 站官方 SVG）；没有任务、签到、经验与权限差别 |
| 通知 | 未读角标、分类过滤、全部已读、免打扰、类型开关、实时互动模拟 |
| 创作中心 | 创建作品、写作（自动保存草稿）、发布章节、数据看板、推广位申请 |
| 其他 | 搜索（⌘K）、书架、书签、笔记、阅读时长统计、个人主页、设置、深浅色 |

## 设计

- 基调是 shadcn/ui（Radix + Tailwind CSS v4）+ [COSS UI](https://github.com/cosscom/ui)（Base UI + Tailwind CSS v4，MIT），表面与文字保持中性，靠组件密度撑起版面。
- 组件优先用 COSS UI：`src/components/coss/` 是 copy-and-own 的源码，`src/components/ui/` 里的 button、badge、empty、kbd、label、separator、skeleton、tabs 已换成 COSS 实现，并保留原有调用方式（`asChild`、`variant="line"`）。约定见 [UI 组件与动效约定](docs/ui-components.md)。
- **主题系统**：8 套主题色（默认 / 樱粉 / 天青 / 堇紫 / 薄荷 / 琥珀 / 靛蓝 / 绯红）× 浅色 / 深色 / 跟随系统。主题只改 `--primary` / `--ring`。默认是天青。
- 封面统一为 2:3 的原始图片，由作者在创作中心上传，或由作者、编辑、管理员在书籍页「更换封面」；页面只加载这一张图，没有图片时显示统一的占位块。
- 站点不设推荐票、催更、赞赏这类功利性功能；排行榜按人气、上升、新书、完本排序。
- 动画统一用 CSS 关键帧加状态属性（见 `src/components/ui/motion.css`），不依赖 `@starting-style`，所有浏览器都能播放；系统开启「减少动态效果」时只保留淡入淡出。
- 空状态统一用 `components/common/EmptyState`（COSS 的 Empty），紧凑高度，不再占满一屏。
- 首页轮播给 `image` 字段就渲染成图片横幅（示例：`public/hero/spring.svg`）。
- 没有插画资源，所以二次元感主要落在内容与主题色上，UI 本身保持克制。

### 新增主题色

1. `src/index.css`：加一组 `[data-theme="xxx"]` 与 `.dark[data-theme="xxx"]`（`--primary`、`--primary-foreground`、`--ring`、`--theme-primary-light/dark`）。
2. `src/services/ui.service.ts`：在 `COLOR_THEMES` 里登记。

### 新增阅读字体

阅读字体全部是开源字体（SIL OFL 1.1），自托管、按 `unicode-range` 分片，选中时才下载。

1. `pnpm add @fontsource/<font>`（或把字体放进 `public/fonts`）。
2. `src/index.css` 里 `@import` 对应 css。
3. `src/lib/fonts.ts` 的 `READER_FONTS` 加一项，阅读页会自动出现在字体列表里。

阅读页还支持「导入本地字体」（仅当前会话，不上传）。默认字体是霞鹜文楷；正文用阅读字体，评论与面板保持界面字体。

## 目录

```
app/              React Router 7 路由、root、SSR loader / meta
src/
├─ components/
│  ├─ coss/        COSS UI 组件源码（copy-and-own）
│  ├─ ui/          对外组件入口（button、dialog、item、kbd…，部分转接 coss/）
│  ├─ common/      封面、Logo、等级徽章、头像、推广位
│  ├─ layout/      导航、页脚、通知铃铛、搜索、主题切换
│  ├─ book/        书籍卡片、书评、分享
│  ├─ reader/      段评面板、阅读设置、目录、弹幕、划线工具
│  ├─ social/      动态、评论、关注
│  ├─ notification/ 通知条目与设置
│  └─ promo/       推广位申请
├─ pages/          路由页面
├─ services/       业务服务（见下）
├─ data/           演示数据（书、章节、用户、动态、推广位）
├─ config/         站点信息、导航、分类、公告
└─ lib/            工具函数、字体注册表
```

## 服务层

| 文件 | 职责 |
| --- | --- |
| `social.service.ts` | 关注、动态、评论（段评 / 章评 / 动态 / 书评）、点赞、转发、书评、书单 |
| `notification.service.ts` | 通知推送、未读、已读、免打扰、类型开关、实时互动模拟 |
| `level.service.ts` | 累计经验 → 等级数字（仅用于展示，不含任务与权限） |
| `book.service.ts` | 书库、章节、书架、历史、创作、封面覆盖、推广位申请 |
| `reader.service.ts` | 阅读偏好、进度、书签、笔记、弹幕、阅读时长 |
| `user.service.ts` | 账号与资料 |
| `ui.service.ts` | 外观（明暗 + 主题色）、搜索历史 |

服务之间会互相驱动：关注别人 → 对方回关并推送通知；发评论 → 通知服务提醒作者。

接后端时，把各 service 的动作（`addComment`、`push`、`toggleFollow`…）换成接口调用即可，组件层不用动。

## 演示数据

- 书目、作者、正文均为虚构，仅用于演示。`《青崖白鹿》《深空回信》《雾岛来信》` 三本有手写章节与段评，其余章节由 `data/generator.ts` 拼出。
- 所有改动只存在本机浏览器里。「设置 → 数据」可以一键重置。
- 等级图标用的是 B 站官方 SVG（`public/levels/lv0…lv6.svg`，取自 [BiliLevelSVGParser](https://github.com/ManTouQAQ/BiliLevelSVGParser) 的 assets）。图标加载失败时会回退到自绘 SVG。它只是名字旁的一个装饰，不代表任何权限。非盈利不等于获得授权，公开发布前建议先向 B 站确认。
- 站点名与文案集中在 `src/config/site.ts`。
