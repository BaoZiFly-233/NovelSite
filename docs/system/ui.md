# 界面、内容导览与素材

这篇给 UI/页面开发者一份速查：有哪些页面入口、控件和样式该用哪套、主题/字体/动效/无障碍的验收标准，以及截图和素材许可。

## 1. 页面与入口地图

| 页面 | 路径 | 主要功能与代码位置 |
|---|---|---|
| 首页 | `/` | 轮播/推荐位（Puck 编排公开内容）、精选分区与分类、登录后客户端加载的继续阅读与推荐（`me/discovery`）、编辑精选书单、公开榜单入口（`src/pages/HomePage.tsx`） |
| 分类书库 | `/browse` | 主子分类、标签组合（AND/OR 与排除标签）、格式、连载状态、篇幅、阅读导引筛选（路线/女主数/人物属性节奏等）、多种排序、页码跳转（`BrowsePage.tsx`、`BrowseFilters.tsx`） |
| 排行榜 | `/ranking` | 多类型榜单切换与分类筛选（`RankingPage.tsx`） |
| 站内搜索 | `/search` | 作品、用户、书单分类检索；超过 24 本作品时可带原关键词跳转书库；本机最近搜索记录（`SearchPage.tsx`） |
| 作品详情 | `/book/:id` | 作品资料、阅读导引与人物图鉴（防剧透逻辑按公开导引数据与进度）、目录分卷、书签/笔记入口外的书评与互动、分享二维码（`ShareDialog.tsx`）、封面大图、版权投诉入口（`BookDetailPage.tsx`） |
| 阅读器 | `/read/:bookId/:chapterId` | 小说/漫画阅读、目录、本书书签、本章查找（`?para=`/`?p=`）、字号/行距/段距/纸色/字体、TTS、弹幕、段评与章评、离线缓存（`ReaderPage.tsx`） |
| 同好广场 | `/circle` | 公开分享的章评话题流（求书/推书/讨论等）、关键词与话题交集检索、回复与举报（公开可见章评，排除下架/未发布） |
| 主题书单 | `/community` | 公开书单列表，按标题或简介搜索、排序、分页、详情返回保留条件（`CommunityPage.tsx`） |
| 公告 / 公约 / 帮助反馈 | `/announcements`、`/standards`、`/support` | 站务公告、收录公约版本、用户提交反馈与查看处理进度、截图附件、版权投诉与举报申诉 |
| 客服收件箱 | `/support?scope=inbox` | 客服岗位（或管理员）使用的工单队列：分配负责人、五态流转、站内回复与邮件外发/重试（`support.service.ts`） |
| 我的书架 | `/shelf` | 收藏列表、分组、阅读状态、标签/关键词筛选、未读与修订筛选、置顶、单本静音、位置书签列表、笔记检索与想法编辑、阅读时长图表（`ShelfPage.tsx`） |
| 个人库 / 历史 / 通知 / 设置 | `/library`、`/history`、`/notifications`、`/settings` | 聚合个人内容、按书名/作者/章节检索阅读历史、通知分类与批量管理、个人偏好与账号安全设置（2FA、设备、会话、邮箱、注销申请） |
| 公开用户/作者主页 | `/u/:id` | 公开简介、关注作者、公开作品与书评/书单列表、等级徽章等公开资料（个人阅读统计不对公众展示） |
| 创作中心 | `/creator` | 我的作品筛选（书名/分类/标签/形式/连载状态）、作品创建与资料编辑、存稿箱、投稿记录与审核意见、版本与目录管理、导入与导出 |
| 独立写作页 | `/creator/write/:bookId` | 正文写作、本机草稿与自动保存冲突对照、插画编排（`IllustrationEditor.tsx`）、章节历史对照、漫画页编辑、预览与提交审核 |
| 编辑工作台 | `/editor` | 岗位 `editor`/`managing_editor`（或 admin）专用：队列检索、领取/续期/释放/分配、初审与复审、修订差异与插图变化、审核清单、作者意见与内部备注 |
| 站务管理后台 | `/admin` | 概览、用户与岗位、内容审核、举报、公告与广播、推广位、小说导入、书库运营（分类/标签/公约/精选）、发布策略、作者/收录/吧友审核、注销审核、审计日志、站点展示 |
| 登录 / 找回密码 | `/login`、`/forgot-password` | 密码登录、本机预览账号注册、邮箱验证码、找回密码、2FA 二次验证输入 |

旧入口 `/works/:id`、`/authors/:id`、`/read/:chapterId`、`/studio` 等承担兼容重定向或跳转职责；新功能不要再往旧 URL 上写新链接，也不要未经排查外链影响就删路由。

## 2. 控件体系与代码位置

站内组件分层，**不要平行再建第四套按钮/弹窗/输入框**：

| 层 | 位置 | 使用场景 |
|---|---|---|
| 通用基础封装 | `src/components/ui/` | 页面优先从这里引（`Button`、`Input`、`Tabs`、`Dialog`、`PanelSelect` 等）。很多文件是对外统一出口，内部映射到具体库 |
| COSS / Base UI | `src/components/coss/` | 弹窗、菜单、选择器、折叠面板、Tabs、Tooltip 等无样式可访问交互基础（处理焦点圈定、Esc、ARIA） |
| Language Lit（MD3E 风格） | 经 `src/components/ui/` 封装，样式映射见 `src/components/ui/material.css` | 按钮、开关、滑杆、分段选择、筛选标签、章节列表、设置侧栏等可见材质控件 |
| Vaul（Drawer） | 阅读抽屉 `ReaderDrawer` | 阅读目录、段评抽屉等需要手势与底部抽屉交互的场景 |
| 布局与全局组件 | `src/components/layout/` | `AppShell`、顶栏/底栏导航、账号菜单、通知铃铛与 `AuthDialog` |

改控件前先跑 Storybook 对照（`pnpm storybook`），新接入外部动效控件参考 [motion-lab.md](motion-lab.md) 的隔离与裁剪方式（`scripts/language-lit-build.ts`）。

## 3. 主题、颜色与字体

- **三层主题不要混淆**：
  1. 站点主题色与明暗模式：由 `src/services/ui.service.ts`（UI store）、`color-themes.ts`、`theme-script.ts` 管理；
  2. 站点文案、季节/节日皮肤与首页轮播：管理员在「设置 → 站点展示」配置（`site-display.service.ts`），属于公共站务设置；
  3. 阅读纸张（paper）：阅读器专用的纸张配色（含夜间纸色），由 `useReaderPaper` / `reader-paper.ts` 管理。
- 修改任何颜色 token 后必须跑 `pnpm test:contrast`：脚本覆盖 light/dark 主题下前景、`muted`、primary、success、warning、info、destructive、输入框边框/焦点环，以及 reader paper 组合。对比度过关不代表图片背景上的文字自动过关，叠图文字仍需遮罩或人工核对。
- **字体**：默认正文使用轻量子集/分片字体（优先系统思源黑体，缺失时加载 Noto Sans SC 分片）；阅读器自选字体（如霞鹜文楷）按需加载，`font-loaders.ts` 与 `fonts.ts` 负责。修改 preload 或 display 策略后检查 SSR `<head>` 与浏览器 Network，防止重复下载字体。

## 4. 动效、交互与无障碍底线

1. **动效总开关与系统偏好**：动效默认开；系统 `prefers-reduced-motion: reduce` 时全部动画（含 JS/WAAPI、轮播自动播放、阅读器交接过渡）停下。设置里的动效开关在系统减少动态效果时应显示禁用状态并说明原因。
2. **统一控件不重复造轮**：
   - 不用 `window.confirm` / `window.alert` 代替应用内确认弹窗（用现有的确认 hook，例如 `useConfirmation`）。
   - 弹窗/抽屉/菜单要有可访问标题（可见或 `sr-only`）、焦点圈定、Esc 关闭、关闭后焦点回到触发按钮。
3. **键盘路径完整**：
   - 所有鼠标点击能完成的操作（翻页、切页签、开关、打开目录、书签切换）都能用键盘完成；快捷键不要劫持输入框、textarea、contenteditable、中文输入法合成中（`e.isComposing`）或弹窗打开状态下的按键。
   - 阅读器快捷键参考 `ReaderPage.tsx`：当目标在 input/slider/弹窗内时不拦截方向键和空格。
4. **可读名称与语义**：纯图标按钮必须有 `aria-label`（可再加 `title`），当前选中项用 `aria-current` 或 `aria-pressed`，翻页/审核中等异步状态用 `aria-busy` 或 `aria-live="polite"` 适度播报。
5. **导航下划线与页签**：主导航和横向内容页签共用 `SelectionLine`（读取 `aria-current`/`aria-selected` 位置）；离散选项用分段控件（Segmented Control），长列表选项用 `PanelSelect`。
6. **图片与防抖动**：封面/画页/头像要有固定宽高比或最小尺寸占位；列表加载新页时保留旧内容用 `aria-busy` + `data-refreshing` 表达，不让骨架屏和真实卡片同时闪出又消失。
7. **目录定位**：阅读器目录打开时先等抽屉滑入动画稳定后再滚动到当前章节，且**只滚动目录容器本身**（不要调用会把整个 window 也滚动的裸 `scrollIntoView`）。

## 5. 首页编排与内容展示约定

- 管理员在「设置 → 站点展示」或对应管理面板配置首页轮播：支持纯图、插画、作品、漫画、专题和自由块编排，最多 12 张；本地时间输入按 UTC 保存；保存草稿后需发布才对外生效；没有生效轮播内容时回退自动推荐。Puck 编辑器只在管理员打开编排界面时懒加载，公开访客首页不下载编辑器代码。
- 公开页面 URL 语义：搜索词在公共作品搜索可放 URL（可分享），筛选和页码放 URL 方便前进后退与分享；**个人**历史、笔记、书签、通知的搜索词留在内存/POST body，不进 URL。
- 展示源站导入的公开作者资料时，不伪造源站官方认证徽章或暗示已获得源站登录权限；外部导入的无密码作者记录只作为公开内容展示。

## 6. UI 验收清单

每次改 UI 组件或页面布局，至少在本地/隔离预览检查：

| 维度 | 检查点 |
|---|---|
| 视口 | 桌面（如 1440 宽）与移动 390×844；无横向滚动；长中文书名、英文长串、空数据不撑破布局 |
| 明暗与纸色 | light / dark 主题切换，阅读纸色切换；按钮、边框、禁用态、焦点环可分辨 |
| 状态 | loading、empty、error（401/403/404/503）、提交中防重复、保存失败保留用户输入 |
| 动效 | 动效开/关、系统减少动态效果、快速连续点击/反向切换、离开后回调不污染新状态 |
| 键盘与焦点 | Tab 顺序合理、Enter/Space 激活、Esc 关闭、焦点不丢失、焦点回到触发元素 |
| 多标签页与账号 | 切换账号后个人列表和草稿框清空；其他标签页修改后同步不覆盖本地未提交输入 |

## 7. 截图画廊

`docs/screenshots/` 中的图片由根目录 `README.md` 和本节共同引用，**不要重命名或删除这些文件**。截图仅作界面导览，不能作为当前功能通过自动化测试的证明。

| 作品与阅读 | 同好与站务 |
|---|---|
| [首页](../screenshots/home.jpg) | [同好广场](../screenshots/circle.jpg) |
| [分类书库](../screenshots/browse.jpg) | [主题书单](../screenshots/community.jpg) |
| [排行榜](../screenshots/ranking.jpg) | [站内公告](../screenshots/announcements.jpg) |
| [站内搜索](../screenshots/search.jpg) | [作品公约](../screenshots/standards.jpg) |
| [作品详情](../screenshots/book.jpg) | [帮助与反馈](../screenshots/support.jpg) |
| [小说阅读](../screenshots/reader.jpg) | [通知中心](../screenshots/notifications.jpg) |
| [漫画阅读](../screenshots/comic.jpg) | [通知预览](../screenshots/bell.jpg) |
| [封面大图](../screenshots/zoom.jpg) | [页面未找到](../screenshots/missing.jpg) |

通知中心其他状态：[窄屏](../screenshots/notifications-mobile.jpg) · [深色](../screenshots/notifications-dark.jpg) · [通知设置](../screenshots/notification-settings.jpg)

| 书架与账号 | 创作与管理 |
|---|---|
| [游客书架](../screenshots/shelf.jpg) | [创作中心](../screenshots/creator.jpg) |
| [我的书架](../screenshots/library.jpg) | [申请成为作者](../screenshots/author-application.jpg) |
| [书架设置](../screenshots/shelf-settings.jpg) | [编辑工作台](../screenshots/editor.jpg) |
| [阅读历史](../screenshots/history.jpg) | [客服收件箱](../screenshots/inbox.jpg) |
| [账号菜单](../screenshots/account-menu.jpg) | [作者工作台](../screenshots/workspace.jpg) |
| [登录](../screenshots/login.jpg) | [管理工作台](../screenshots/admin.jpg) |
| [注册](../screenshots/register.jpg) |  |
| [找回密码](../screenshots/reset.jpg) | |
| [个人主页](../screenshots/profile.jpg) | |
| [设置](../screenshots/settings.jpg) | |

移动端：[首页](../screenshots/mobile-home.jpg) · [分类书库](../screenshots/mobile-browse.jpg) · [阅读器](../screenshots/mobile-reader.jpg)

**更新截图规则**：
- 只在隔离测试环境（`preview:isolated` 或独立测试库）截图，使用虚构测试身份和脱敏/公开内容。
- 严禁把真实用户的邮箱、个人通知、未公开稿件、审核内部备注、管理后台 token、控制 URL 截进图片。
- 图片文件名若已被根 `README.md` 引用，改名时必须同步修改根 `README.md` 中的链接。

## 8. 素材与许可

- 作品正文、封面、插画与作品标识的权利归各自权利人所有；用于本地公开快照展示与界面演示，不代表获得任意商业再授权或官方背书。
- 霞鹜臻楷字体：遵循随仓库分发的 [OFL 许可](../../public/brand/LXGWZhenKai-OFL.txt)。
- 贴吧表情：整理自 [Waline Emojis](https://github.com/walinejs/emojis/tree/main/tieba)，版权归属原权利人，见 [GPL-3.0 资源许可](../../public/tieba/LICENSE)。
- 新增字体、图标、插画或三方组件时，确认许可证兼容并在本文件记录来源与许可位置；不要从不明来源直接下载字体文件提交进 `public/`。
