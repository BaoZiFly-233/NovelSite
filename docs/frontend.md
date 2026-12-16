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
- 匿名 `publicRequest` 使用 `credentials: 'omit'`。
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

- 记录阅读进度应以“实际进入/看过章节”为条件，预取不能等于已阅读。
- 前一章/后一章只过渡目标内容，不应使阅读设置和整个导航重挂载。
- 漫画默认单页，分页、目录、媒体读者和大图之间同步当前页。
- 真实图加载使用浏览器加载优先级和多级封面策略，避免为懒加载隐藏首屏图。
- 阅读正文排版遵循阅读设置而非普通营销页 layout；字体与纸张均有 AA 对比度检查。
- 离线只命中已缓存公开章节，不应让私密内容进入公共 worker storage。

## 7. 动效、交互和可访问性

`RouteLink`、`ViewTransitions`、`route-motion.ts` 负责路由/视图过场；浏览器原生 API 不可用时按现有实现补充。资源加载和前置跳转不要阻塞连续点击。`src/motion/` 提供语义时长、WAAPI 动画所有权和按需加载的 Motion 视觉组件。

- 动效偏好为 `system` / `full` / `off`；`system` 跟随 `prefers-reduced-motion`，设置页由 `useMotionMode()` 和根节点 `data-motion` 统一解析。
- 禁用动效不是“只把 transition-duration 改成 0”，还要关闭连续播放 slideshow、viewer 噪声动画和 JS 级转场。
- 同一导航只有一个过场 owner：原生 View Transition 有快照时不再叠加手工进入动画；封面共享元素只在导航期间设置标记，结束后清理。
- 首页轮播的自动播放必须以操作 serial 失效旧回调，用户操作前先取消旧计时；轮播移动交给原生 smooth scroll，不用 rAF 逐帧写 scrollLeft。
- Motion 只在需要的路由/组件按需加载（首页视觉层、精选卡片），不放进 root 公共包，不提高逐路由首屏预算。
- dialog/drawer/tabs/menu 键盘、focus、escape、aria 和滚动管理由现有基础控件统一处理。
- 不使用 window.confirm 替代可访问的应用对话框。
- 所有图标按钮需要可理解名称；图片/占位与错误 fallback 要保持稳定尺寸。
- mobile 主要检查 390px 等常用视口和 document scrollWidth，而非只缩放桌面截图。

## 8. 字体与 bundle

`vite.config.ts` 去除 fontsource 导入时的旧 woff fallback，目标为 woff2 时代；不意味着可任意增加中文全字库。字体加载在 `font-loaders.ts`、`fonts.ts`、root app links 等处协调。

原则是：

- 默认正文优先轻量分片/子集；特殊字体的 load 和显示要有临界条件。
- SSR 不重复浏览器已能复用的同一字体资源；改子集和 preload 后检查产出+实际网络。
- 懒加载非首屏弹窗、viewer、editor 或复杂工具；避免因样式 import 而将所有 route 的控件进首屏。
- React / RR vendor 等有现成 manual chunks，新增大依赖先看 cold-route budget 和运行成本，避免重复包。

## 9. 给 UI 任务的最小验证

- route/数据变更：`pnpm typecheck`、`pnpm build`、`pnpm test:ssr`。
- UI 控件：两种主题、桌面/移动、鼠标和键盘、内容 loading/error/empty。
- 动效：system/full/off 三态与系统 reduced-motion，背景切换/连续操作不重复重叠。
- 阅读：上下章、目录跳转、页码、当前位置、图片加载、真实离线缓存。
- 会话：登录/登出、多个 tab、旧请求返回、401，确认没有跨账号数据。
- bundle/字体：检查构建 manifest 和 network，而不仅看包管理器的依赖树。

完整选择见[测试](testing.md)。
