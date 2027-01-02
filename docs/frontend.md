# 前端与 SSR

## 1. 分层原则

`app/` 管请求与 SSR，`src/` 管客户端展示和交互。React Router route 不应把大量 SQL/HTTP 细节塞进视图，`src/pages/` 也不应代替 loader  发起本可在 SSR 阶段完成的首屏请求。

```text
app/routes/xxx.tsx
  → loader/meta/headers/ErrorBoundary
  → app/lib/data.server.ts
  → API 响应整理为 ContentSnapshot
  → ContentProvider
  → src/pages/ + src/components/
```

页面可通过 `useContentSnapshot()` 消费 loader 结果。客户端 store、API service 和本地持久化用于后续交互；不得无意复制一份服务端静态快照并让两来源取不同标准。

## 2. SSR 请求

`app/lib/api.server.ts` 要点：

- 内部 base 是 `API_URL ?? PUBLIC_API_URL ?? http://127.0.0.1:8787`，并清除末尾 `/`。
- 4 秒超时，只接受合法 JSON envelope。
- 分页要求 `data` 数组和 `meta.totalPages`。
- requestId 由 `AsyncLocalStorage` 传递，并接受一定字符范围的外部 `x-request-id`。
- 404 和上游异常使用 `Response` 抛出；通常上游失败会归一为 503。
- extra headers 可服务公开聚合接口，但不是任意 frontend Cookie 的自动转发器。

路由应正确处理 404、503、参数限制和失效链接。`loadRead` 会核章节的 bookId 和 URL 中的 bookId，不一致应返回真实 404，不可以用“找到任意一章”绕过。

### 降级细节

作品详情把部分非核心区块通过 `optional()` 单独失败并记录 `unavailableSections`，核心书信息必要数据失败仍变为服务不可用。新增可选区块时要给可见的不可用状态，不能把 401/403 私有场景误包装成公共空内容。

## 3. SSR HTML、data 与缓存

`app/entry.server.tsx`：

- 浏览器通常用 `onShellReady` stream；bot 和 SPA mode 使用 `onAllReady`。
- 脚本使用 nonce；异常渲染页生成独立 nonce。
- 公开可读路径且匿名、成功响应、未被禁止缓存时可设公共缓存和 ETag。
- 非公开 data 一律 `private, no-store`；带登陆 Cookie 或特定个人/管理路由页面也不能公共缓存。
- 所有相应路径添加 Cookie variation，错误为 no-store。
- CSP 含 theme script hash；修改 `theme-script.ts` 时不要忽略现有派生 hash。

这些 path 白名单不是“路由属于公开页面”的永久清单。新增公开路由需评估其确实不含用户私有状态，再决定是否添加，而不是看到慢就缓存。

## 4. 根布局与 hydration

`app/root.tsx` 统一 HTML、`zh-CN` 语言、viewport、theme script、Links/Meta/Scripts、app shell和 hydration 辅助。公开主题为 SSR 首帧服务，浏览器本地偏好后置 rehydrate，以减少 SSR/客户端不一致。

根 loader 提供初始化 `user/sessionId/nonce`，`shouldRevalidate` 当前为 false，客户端登录、session-ended、online、storage 事件有专门恢复流程。

技术注意：

- SSR 期间不能直接读 `window` / `localStorage` / `navigator.locks`，使用时判断客户端阶段。
- 注册全局 listeners 要有 cleanup。
- 账号切换应当清理上账号的 library、notification、social interaction 和阅读状态，`revision` 防止慢恢复覆盖新账号。
- 不能任何地方从 localStorage 读数据就作为 SSR 页面内容。
- ErrorBoundary 应展示可恢复错误，不保留旧用户私有内容。

## 5. 会话与客户端 API

`src/lib/api.ts` 为统一浏览器入口：

- `VITE_API_URL` 同源可空。
- 匿名 `publicRequest` 与需要分页元数据的 `publicEnvelope` 使用 `credentials: 'omit'`。只有白名单内相同 URL 的公开 GET 在下载期间合并。调用方单独取消，最后一位取消才中止网络；请求结束即清理，不合并登录、写入、阅读计数或私有请求。
- SSR 通过 `withApiRequest` 传递请求 ID 与中止信号，后端读取同时受 4 秒超时限制。
- 登录请求使用 cookie session 和 sessionId 协作，支持跨标签会话恢复。
- 不支持把 legacy localStorage token 当作正常的新鉴权方式。
- 请求有超时、手动 signal 合成，JSON 与 FormData 分开处理。
- `apiRequest` 在响应返回后核对调用时 sessionId 是否仍是当前，避免已切换账号后陈旧数据覆盖。
- API error 带 code；401/SESSION_CHANGED 只应清理相同 bearer，不破坏后发登录。

新增 API 调用放在 `src/services/`，React 组件负责可恢复 loading/error/empty 与操作反馈；不要在各按钮拼一套 fetch、token、AbortSignal 和 logout 逻辑。

## 6. 阅读器

核心位置：

- `app/routes/read.tsx`：章节 SSR 数据、公开 meta、实际 URL/错误约束。
- `src/pages/ReaderPage.tsx`：阅读布局与组件组合。
- `src/components/reader/`：小说文本、漫画分页、目录、评论、弹幕、设置、工具条、分享。
- `src/hooks/use-chapter-page.ts`、`use-chapter-gallery.ts`：客户端章节分页和画廊。
- `use-reading-position.ts`、`use-reader-paper.ts`、`use-reader-offline.ts`、`use-tts.ts`：位置、纸张、缓存阅读、朗读。
- `src/lib/chapter-cache.ts` 与 `public/reader-sw.js`：章节缓存和 service worker。

约束：

- 正文 SSR 只读一次 `chapters/:id?track=false`。可见页面读到 70% 后才预取下一章；离线、节流模式和 3G 及以下跳过。`clientLoader` 复用完成或在途的预取，核对作品与章节归属；未命中、预取失败或作品不符时交回服务端。取消导航只结束该次等待，进入章节后单独记录阅读。
- 进度测量读取段落外框，避免为读取屏外段落内部坐标触发排版。恢复时仅在最初的排版变化中校正目标段和段内偏移，用户输入立即结束校正。同一会话内详情和正文等待同一个作品进度请求，书签及笔记独立加载。
- 书架初次加载只取笔记总数。打开「笔记」后，`ShelfNotes` 在当前账号下分页搜索，关键词和未保存的想法只存在组件内存里。编辑使用上次读取的版本，遇到冲突可复制草稿后重新加载。接口见[书架笔记](backend.md#书架笔记)。
- 从笔记点回原文时，`?para=` 只定位从 0 开始的段落，`?p=` 沿用段评行为。整本书的笔记能装入一页时，普通切章复用本次会话的结果，从书架回跳则重新读取。超过一页时按当前章取全划线。章节修订后，原文与记录的选区不符就不再标记该处。
- 同一账号下，书架摘要刷新失败时保留笔记编辑框。退出账号或切换读者会清理笔记、搜索词和未保存的想法。阅读器内的「写想法」也会在切章时重置，游客先登录再输入。
- 书架和阅读页在首帧只标记本机是否有可恢复记录，不向服务端发送本机记录。书架预留等高卡片，单页漫画优先加载目标页，当前页加载完成且网络允许时才准备相邻页，翻页期间保留离场画页；整话图集从画页元数据读取原图。连续阅读用原生懒加载。
- 前一章/后一章只过渡目标内容，不应使阅读设置和整个导航重挂载。
- 漫画默认单页。底部按钮、方向键、横滑、缩略图、滑杆、页评、大图返回和目录共用 `useReaderTransition`。`reader-turn.ts` 合并未完成的正反向输入，按已发布的章节顺序计算目标。小说多章跳转优先用目录定位，只请求终点正文。漫画上一话落在末张、下一话落在首张。条漫保持原生纵向滚动。
- `useComicTurn` 在原画页上叠放已解码的目标图，过渡结束再由 Embla 定位。跨章由 `ReaderBuffer` 保留上个阅读层（含章末导航和评论），新章首屏定位、可见图片解码和字体排版完成后才交接。交接期间只挂一套章评；图库、进度与朗读定位只操作当前正文。
- 等待超过 180ms 在对应按钮显示进度，失败保留画面并提供重试。动效开启时同话 260ms、跨话 300ms、小说跨章 240ms，配合 12px 或跨话 18px 的轻横移。远跳和整屏滚动 220ms，快速连翻 160ms。关闭动效仍等解码完成。只有交接完成且没有后续翻章时才提交阅读记录。
- 真实图加载使用浏览器加载优先级和多级封面策略，避免为懒加载隐藏首屏图。
- 阅读正文排版遵循阅读设置而非普通营销页 layout；字体与纸张均有 AA 对比度检查。
- 离线只命中已缓存公开章节，不应让私密内容进入公共 worker storage。

## 7. 动效、交互和可访问性

`RouteLink`、`ViewTransitions`、`route-motion.ts` 负责路由/视图过场；浏览器原生 API 不可用时按现有实现补充。资源加载和前置跳转不要阻塞连续点击。`src/motion/` 提供语义时长、WAAPI 动画所有权和按需加载的 Motion 视觉组件。

- 界面动效只提供开关，默认开启。开启写入 `system`，关闭写入 `off`，旧的 `full` 仍视为开启。系统启用 `prefers-reduced-motion: reduce` 时统一停用，保留原偏好。首屏脚本与 `useMotionMode()` 应得到相同的 `data-motion`。
- 禁用动效不是“只把 transition-duration 改成 0”，还要关闭连续播放 slideshow、viewer 噪声动画和 JS 级转场。
- 同一导航只有一个过场 owner：原生 View Transition 有快照时不再叠加手工进入动画；封面共享元素只在导航期间设置标记，结束后清理。
- `src/motion/navigation.ts` 根据主导航顺序和历史位置判定左右方向，`tokens.ts` 提供 CSS 与 WAAPI 共用的时长和曲线。新页从 10vw（32–128px）外推入，常规 280ms、返回 260ms。普通页面在两组快照名之间轮换，让离场画面保持原宽度和滚动位置，顶栏和背景不参与横移。首次水合、同路径筛选、锚点不播放整页动效。同书阅读交接由 `ReaderBuffer` 接管，路由不再播放第二次过场；首屏段落不重复渐入，后续新进入视口的段落继续沿用渐入机制。
- `src/motion/SelectionLine.tsx` 从主导航的 `aria-current` 或 Base UI 页签的 `aria-selected` 读取选中项，按标签宽度和位置伸缩；快速切换从当前显示位置继续。横向内容分类统一使用 `@/components/ui/tabs`。设置使用 Language Lit 的桌面侧栏和手机页签，正文按分区切换独立过渡。离散选项用分段控件，长列表用 Base UI `PanelSelect`。
- 首页使用 Embla 处理拖动和停靠。按钮、键盘和自动轮播等目标媒体准备完成再切换。邻页还未加载时先接收手势方向。离屏或交互时暂停 WAAPI 进度条。Puck 仅在管理员打开编排窗口时加载，公开首页只渲染已发布内容。
- 首页精选按作品 ID 保留 DOM。仅首页引用 `motion/mini` 处理已有卡片的位置调整，避免悬停时更换渲染组件。
- dialog/drawer/tabs/menu 键盘、focus、escape、aria 和滚动管理由现有基础控件统一处理。
- 不使用 window.confirm 替代可访问的应用对话框。
- 所有图标按钮需要可理解名称；图片/占位与错误 fallback 要保持稳定尺寸。
- mobile 主要检查 390px 等常用视口和 document scrollWidth，而非只缩放桌面截图。

### 渐入与内容替换

`AppShell` 挂载一次 `src/motion/progressive.ts`。一个 IntersectionObserver 观察进入视口的项目。MutationObserver 仅处理节点增删，使后到的列表、对话框和 Portal 共用相同逻辑。已有 SSR 首屏、后退恢复时已可见的内容以及获得焦点的项目保持可见。重复渲染、悬停和滚回已读内容都保留原节点。

- 普通页面使用同一全宽转场容器，各页自行约束内容宽度。入场只做水平移动，避免整页透明度与局部渐入叠加。已有首屏、浏览器返回和同一会话内最近 32 个路径重访时已可见的内容跳过渐入。
- 网格书卡通过 `data-book-card` 和 `.book-face` 在封面、书名的实际位置绘制静态骨架，原位淡入 320ms。同组每项错开 35ms，最多延迟 180ms。使用 `data-reveal` 或 `data-reveal-list` 标记区块、行和选项。正文只改变 `.reader-para` 透明度，文字和选项保持可辨认，聚焦、指针和选取文字可立即显示。
- 首页个人阅读区位于 Hero 与分类之间，登录后预留与实际内容等高的骨架。按当前用户对象在内存中复用已有内容，重新进入时后台校验；空结果保留历史和找书入口。匿名首页不请求私人内容。
- `img[loading=lazy]` 和 `img[data-progressive]` 在加载完成后单独解码并淡入 320ms。缓存命中、优先图、共享封面、单页漫画和轮播由各自的显示时序负责。固定框头像和横幅换图使用 `ProgressiveImage`，以账号或作品为键隔离。需要完全独立动效的子树可标记 `data-no-reveal`。
- 首次等待时用 `data-loading-placeholder` 标记有预留尺寸的占位内容。刷新时优先保留当前作用域内已有结果，用 `aria-busy` 和 `data-refreshing` 标记在途更新。需要操作确认的旧行同时加 `inert`。切换账号、作品或管理权限时及时清空旧结果。

## 8. 字体与 bundle

`vite.config.ts` 去除 fontsource 导入时的旧 woff fallback，目标为 woff2 时代；不意味着可任意增加中文全字库。字体加载在 `font-loaders.ts`、`fonts.ts`、root app links 等处协调。

原则是：

- 默认正文优先轻量分片/子集；特殊字体的 load 和显示要有临界条件。
- SSR 不重复浏览器已能复用的同一字体资源；改子集和 preload 后检查产出+实际网络。
- 意图预热复用 `src/lib/preload.ts`：鼠标进入、触摸按下或键盘聚焦时准备组件，最多同时准备两组。弱网或后台时跳过预热，实际打开始终正常加载。章评保留标题和评分，接近阅读末尾时加载评论模块；带 `comment` 的直达链接无需先滚动。段评面板首次打开才挂载。
- 首页保留服务端输出的首张推荐，后续按轮播位置准备邻项。精选书封使用静态首帧，触及筛选操作后才挂载 Motion。背景图从原图构建 800/1440 像素两档。界面优先本机思源黑体，缺少时加载分片的 Noto Sans SC；自选阅读字体只为文字内容加载，霞鹜文楷优先使用本机版本。
- React / RR vendor 等有现成 manual chunks，新增大依赖先看 cold-route budget 和运行成本，避免重复包。

## 9. 给 UI 任务的最小验证

创作详情由 `/creator/write/:bookId` 独立承载，投稿历史、目录调整和回收恢复仍从创作中心进入。编辑进入 `/editor`，管理员集中从 `/admin` 处理身份、收录、贴吧、发布策略、注销和书库运营。客服收件箱为 `/support?scope=inbox`，在账号菜单和管理工作台均有入口，沿用原反馈详情和私密附件查看器。

书架卡片的设置面板可以分组、改变阅读状态和单独关闭新章提醒；书架历史标签保留，`/history` 单独分页。首页编辑精选为公共数据，续读与个人推荐在登录后按账号加载 `me/discovery`，不进入公共 SSR。阅读足迹仅个人可见。验收时切换账号、返回首页或清空历史，检查旧数据和迟到请求不会显示到新账号。

书架只在本地写入获得服务端确认后通知同账号的其他标签页重新读取。其他标签页有写请求时先等其完成。打开的书架设置只覆盖当前手动编辑的字段，另一页修改的提醒或阅读状态仍会同步。相同字段的两次写入以服务端最后一次保存为准。

通知铃铛只承担预览，和通知中心共用 `NotificationItem`。`useInbox` 负责服务端分页、未读筛选、选中范围和消息到达提示。前台页面在列表顶端可直接刷新；查看旧消息或正在选择时保留当前位置。通知偏好由设置页和通知中心的侧边或底部 Sheet 复用，按需加载。

- route/数据变更：`pnpm typecheck`、`pnpm build`、`pnpm test:ssr`。
- UI 控件：两种主题、桌面/移动、鼠标和键盘、内容 loading/error/empty。
- 动效：开关、旧偏好兼容与系统 reduced-motion，背景切换/连续操作不重复重叠。
- 阅读：上下章、目录跳转、页码、当前位置、图片加载、真实离线缓存。
- 会话：登录/登出、多个 tab、旧请求返回、401，确认没有跨账号数据。
- bundle/字体：检查构建 manifest 和 network，而不仅看包管理器的依赖树。

完整选择见[测试](testing.md)。
