# UI、内容导览与素材

## 1. 产品使用地图

| 要去哪里 | 主要路径/入口 | 基本行为 |
|---|---|---|
| 首页发现作品 | `/` | 推荐、节展、最新更新、公开榜单与公告 |
| 分类书库 | `/browse` | 分类、标签、状态、形式、词数、排序、关键词、分页和按页码跳转 |
| 排行榜与搜索 | `/ranking`、`/search` | 类型榜单，检索作品、用户与书单。匹配超过 24 本作品时可带原搜索词去书库查看全部 |
| 作品详情 | `/book/:id` | 图书信息、封面、目录、最近章节、导引、书评与互动 |
| 小说/漫画阅读 | `/read/:bookId/:chapterId` | 正文/漫画、导航、纸张、字号、评论、进度和离线缓存 |
| 同好与主题书目 | `/community`、`/circle` | 按标题或简介查找公开书单，按热度、时间或收藏排序，从详情返回原结果页 |
| 公告、公约与支持 | `/announcements`、`/standards`、`/support` | 站务信息、反馈及支持工单 |
| 书架与个人 | `/shelf`、`/history`、`/notifications`、`/settings`、`/u/:id` | 收藏分组、阅读历史、消息、主题与公开作者资料 |
| 创作 | `/creator`、`/creator/write/:bookId` | 按书名、分类、标签、形式和连载状态筛选我的作品。支持图文写作、目录、版本、存稿、投稿、审核意见和排期 |
| 稿件审核 | `/editor` | 领取、转交、对比、初审与复审 |
| 客服 | `/support?scope=inbox` | 领取、分配、站内回复与邮件投递记录 |
| 站务管理 | `/admin` | 审核、公告、站点展示和管理功能，仅授权角色 |
| 登录与安全 | `/login`、`/forgot-password` | 账号入口、会话恢复和安全流程 |

`/library` 与 `/studio` 等旧入口有重定向/兼容职责，不在新开发中继续扩散旧 URL；最终行为由 `app/routes/` 决定。

「阅读历史」按书名、作者或章节检索当前账号的阅读记录。搜索词留在页面内，切换账号或清空历史后重置。

「我的书架 → 收藏」中的「有未读」和「有修订」可单独或同时开启，和分组、阅读状态、标签、搜索共同生效。未读数按作品总章节数减去已打开的已发布章节数计算。修订指已打开的章节在上次阅读后有版本变化。没有逐章记录时两项统计均为空，单独的续读百分比不能说明已追平。清空阅读历史会同时清除这些标记，保留续读位置。

书架默认展示近 7 天的阅读时长，切到近 30 天时才请求明细。范围按站点自然日计算，拖动或按方向键可逐日查看。

## 2. UI 实现边界

- AppShell、导航和全局对话框在 `src/components/layout/`。
- COSS 和现有 UI primitives 分别在 `src/components/coss/`、`ui/`。相同场景先复用和补齐一个基础控件，不再新增同构第三套组件。
- Language Lit 负责可见的 MD3E 控件，COSS / Base UI 负责弹层、菜单、选项和折叠交互。Vaul 保留阅读抽屉的手势和并排段评。页面通过 `src/components/ui/` 接入。
- 新控件先在[动效实验室](motion-lab.md)对比按压、反向中断、键盘、减弱动效和构建体积。候选库限开发环境使用。
- `src/index.css`、`src/components/ui/*.css`、阅读器/组件局部 css 定义视觉 token。
- 优化/minor修正不能破坏现有主题、动态正文排版和无障碍基础。

「通知」支持按标题和正文检索，可叠加分类和只看未读。检索时只处理匹配项，隐藏清除全部已读的入口。选择范围变化时须重新核对后操作。

## 3. 主题、颜色和字体

- 站点主题和用户选择由 `color-themes.ts`、UI service、`theme-script.ts` 共同管理。
- 站点展示可自定义站名文案、季节/节日主题、公告和轮播；它与个人主题、阅读纸张不是同一设置。
- 主题 color tokens 需要对 light/dark 分别计算对比度；`test:contrast` 校验 foreground、muted、primary、success、warning、info、destructive、input/ring 等 token。
- Reader paper 及 reader surface 有独立对比度组合，不能假设站点主题 AA 就必然阅读区 AA。
- 字体资源和 SSR preload 必须去重；新增字体宁愿按内容/使用场景加载，也不增加完整中文包到每条路由。
- 改变字体 display、fallback 或 subset 后，检查实际 SSR head 与浏览器网络，不只看 CSS 能否编译。

## 4. 动效与对话交互

`ViewTransitions`、`RouteLink`、`route-motion.ts` 负责应用级过渡；局部 expressive material 与 CSS surface 各自服务于已使用组件。`src/motion/` 集中语义时长、元素级动画所有权和按需加载的 Motion 视觉层。

1. 界面动效为单开关，默认开启。系统减少动态效果时关闭并暂时禁用开关，仍保留用户选择。CSS 读取 `data-motion`，JS 通过 `useMotionMode()` 解析。
2. 优先 opacity/transform 等低成本属性；无测量不要为每个页面重写 choreography。
3. 同一元素、同一通道只允许一个动画 owner；新的操作先取消旧动画，旧完成回调不得覆盖新目标。首页轮播由 Embla 控制位移，自动播放按操作 serial 失效。
4. 同书翻章时保留原来的正文和章末画面，新内容就绪后渐显并稍向左右移动。顶栏、阅读底色和设置保持稳定，快速反向操作抵消尚未交接的目标。其他导航也只使用一套过场：有原生 View Transition 快照时只走原生，没有快照时才走手工 fallback；封面共享元素只在导航期间标记。
5. 动效关闭时同步停用 slideshow、viewer effects 和 JS choreography，而不仅 CSS duration。Motion 只在需要的页面按需加载，不提高逐路由 bundle 预算。
6. dialog/drawer/sheet 要有可见标题、focus 管理、Escape，以及关闭后目标恢复。阅读目录在 Drawer 稳定后再定位章节，只滚动目录容器。
7. 控件的主要文字可理解；图标按钮有 aria-label，不能只有 tooltip 而无键盘名字。
8. 触摸、拖动和快捷键不能替代标准按钮与输入的键盘路径；复杂文字编辑需保留 text selection。
9. 导航与横向内容页签共用可伸缩的短下划线；互动、系统等二级筛选继续用胶囊。导航顺序和过渡距离见[前端动效约定](frontend.md#7-动效交互和可访问性)。

草稿冲突、历史稿恢复和已发布章节修订复用标题、正文和插画对照。长文仅节选首处差异，完整原文可按需查看。取消对照不触发保存，恢复仍须走原有确认流程。

## 5. 内容与图像

管理员在「设置 → 站点展示 → 编排首页推荐」拖入模板、调整顺序并点击「应用到设置」，再保存并发布。最多 12 张，支持纯图、插画、作品、漫画、专题、自由编排（调整内容块顺序和显示）。时间按本地输入、UTC 保存，展示受首页缓存周期影响。没有在展内容时恢复自动推荐；双主视觉按奇偶位分组。

- 首屏 hero/cover 要有尺寸、宽高比和优先加载，避免布局跳动；次要图片再 lazy-load。
- 同图书的封面、作品标题链接目标一致，detail cover dialog 提供可靠的退出和当前页同步。
- 漫画单页、缩略图、放大、内容段落/画廊使用同一当前章节状态，预览和图片 hash 问题不应静默显示其他内容。
- loading/error/empty 都是真实 UI 状态，不做永久 skeleton，不将 API 503 和没有书评混成一个空列表。
- 作品列表可选排序、筛选和标签达到限制需给可恢复反馈；URL 是公开可分享语义，避免仅本地临时 state。
- 站内版权、作者字段引用源站公开数据时，不制造原站官方认证、官方身份或后端访问权限。

## 6. 页面验收维度

| 维度 | 检查 |
|---|---|
| 桌面/移动 | 首屏、长书名、长目录、阅读和互动操作，无横向溢出 |
| light/dark | 背景、muted、border、焦点、错误/成功状态可辨 |
| motion/reduced | 动画行为符合设置，过场不会阻塞操作 |
| 屏幕阅读/键盘 | 语义、aria、focus、Escape、Tab 顺序和非鼠标路径 |
| 网络 | 慢/断网/401/403/404/503，不白屏、不把错误伪装空数组 |
| 读者设置 | 主题、paper、字号、导航、进度、图片在切换后保持 |
| 性能 | route preload、bundle、图片、字体、没有明显重复 API 查询 |

## 7. 截图画廊

`docs/screenshots/` 是根 README 和本画廊共享的资源目录。截图只用于界面导览，不代表当前某个 API/流程已通过自动化验证。

| 作品与阅读 | 同好与站务 |
|---|---|
| [首页](screenshots/home.jpg) | [同好广场](screenshots/circle.jpg) |
| [分类书库](screenshots/browse.jpg) | [主题书单](screenshots/community.jpg) |
| [排行榜](screenshots/ranking.jpg) | [站内公告](screenshots/announcements.jpg) |
| [站内搜索](screenshots/search.jpg) | [作品公约](screenshots/standards.jpg) |
| [作品详情](screenshots/book.jpg) | [帮助与反馈](screenshots/support.jpg) |
| [小说阅读](screenshots/reader.jpg) | [通知中心](screenshots/notifications.jpg) |
| [漫画阅读](screenshots/comic.jpg) | [通知预览](screenshots/bell.jpg) |
| [封面大图](screenshots/zoom.jpg) | [页面未找到](screenshots/missing.jpg) |

通知中心：[窄屏](screenshots/notifications-mobile.jpg) · [深色](screenshots/notifications-dark.jpg) · [通知设置](screenshots/notification-settings.jpg)

| 书架与账号 | 创作与管理 |
|---|---|
| [游客书架](screenshots/shelf.jpg) | [创作中心](screenshots/creator.jpg) |
| [我的书架](screenshots/library.jpg) | [申请成为作者](screenshots/author-application.jpg) |
| [书架设置](screenshots/shelf-settings.jpg) | [编辑工作台](screenshots/editor.jpg) |
| [阅读历史](screenshots/history.jpg) | [客服收件箱](screenshots/inbox.jpg) |
| [账号菜单](screenshots/account-menu.jpg) | [作者工作台](screenshots/workspace.jpg) |
| [登录](screenshots/login.jpg) | [管理工作台](screenshots/admin.jpg) |
| [注册](screenshots/register.jpg) |  |
| [找回密码](screenshots/reset.jpg) |  |
| [个人主页](screenshots/profile.jpg) |  |
| [设置](screenshots/settings.jpg) |  |

移动端：[首页](screenshots/mobile-home.jpg) · [分类书库](screenshots/mobile-browse.jpg) · [阅读器](screenshots/mobile-reader.jpg)。

更新截图时使用明确的隔离公开/测试数据，不提交个人账号、邮件、未公开作品、管理 token 或审核私有材料。文件名被 root README 引用，不要一并重命名旧资源。

## 8. 素材与许可

- 页面截图使用公开文库与临时预览身份；测试身份不能解读为正式用户或生产授权。
- 作品正文、插画、封面与标识的权利归各自权利人所有。
- 霞鹜臻楷随附 [OFL 许可](../public/brand/LXGWZhenKai-OFL.txt)。
- 贴吧表情由 [Waline Emojis](https://github.com/walinejs/emojis/tree/main/tieba) 整理；版权归对应权利人，许可说明见 [GPL-3.0 资源许可](../public/tieba/LICENSE)。

添加字体、emoji、图片或设计素材时，同时记录来源、授权和分发文件。不要从源站抓图就推定获得任意再分发授权。
