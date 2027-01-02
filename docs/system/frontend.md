# 前端与 SSR

这篇讲 `app/`（SSR 层）和 `src/`（客户端层）如何配合、阅读器怎么组织、缓存和会话怎么处理，以及动效和性能约束。

## 1. SSR 与客户端的分工

- **`app/` 负责首屏数据与文档**：路由表 `app/routes.ts`、loader/meta/headers/ErrorBoundary（`app/routes/*.tsx`）、SSR 请求与聚合（`app/lib/api.server.ts`、`app/lib/data.server.ts`）、流式渲染（`app/entry.server.tsx`）、根 HTML（`app/root.tsx`）。
- **`src/` 负责交互**：页面组件（`src/pages/`）、业务组件（`src/components/`）、hooks、客户端 API 封装与 store（`src/services/`、`src/lib/api.ts`）。`src/pages/` 不自己发本可在 SSR loader 完成的首屏请求。

典型数据流：

```text
app/routes/xxx.tsx loader
  → app/lib/data.server.ts / api.server.ts
  → ContentSnapshot（通过 ContentProvider / useContentSnapshot 下发）
  → src/pages/XxxPage.tsx + src/components/*
```

- 后续客户端操作（筛选翻页、登录后私有数据、点赞收藏）通过 `src/services/` 调 API 更新，不要另写一套与 SSR 不一致的数据拼装。
- `src/` 与 `app/` 代码都不能 import `server/` 或 `node:sqlite`；共享类型和常量从 `shared/contracts/` 引。

## 2. SSR 请求、错误与 HTTP 状态

`app/lib/api.server.ts` 规则：
- base URL：`API_URL ?? PUBLIC_API_URL ?? http://127.0.0.1:8787`（去末尾 `/`）。
- 超时：约 4 秒；只接受合法 JSON envelope（列表带 `data` 数组和分页 `meta`）。
- 透传 `x-request-id`（字符白名单限制）与 requestId（`AsyncLocalStorage`），SSR 渲染时通过 `withApiRequest` 传递请求上下文和中止信号。
- 上游故障或结构异常抛 `Response`（常见 503）；真实找不到资源抛 404。

写 loader 时注意：
- **404 与 503 必须分清**：章节归属检查（如 `/read/:bookId/:chapterId` 中章节的 `bookId` 与 URL 不一致）要返回真实 404；API 超时或 5xx 是服务不可用，不能伪装成“作品不存在”或“空列表”。
- 非核心可选区块可用局部 `optional()` 容错并在 `unavailableSections` 标记，让页面显示对应不可用提示；但 **401/403/私有资源缺失不能包装成公开空内容**。

### 公开缓存与 `Vary: Cookie`

`app/entry.server.tsx` 与 `app/lib/cache.ts`：
- 公开页面只有在“匿名、成功响应、路径在公开缓存白名单内”时才设置公共缓存/ETag；非公开 `.data` 请求一律 `private, no-store`，错误响应 `no-store`。
- 新增公开路由**不要**顺手加进公共缓存白名单，先确认该页面 loader 不含任何用户私有数据（例如首页的“继续阅读”和个性化内容不在匿名 SSR loader 里返回，而是登录后由客户端请求 `me/discovery`）。
- 不要破坏 `Vary: Cookie`。登录态/带 Cookie 响应绝不能命中匿名 CDN 缓存。
- SSR 期间禁止直接读取 `window`、`localStorage`、`navigator` 等浏览器对象（主题初始化由内联 `theme-script` 在首帧执行，客户端再通过 `shouldRevalidate` 与同步机制 hydrate）。

## 3. 根布局、会话同步与防串号

- `app/root.tsx` 根 loader 提供初始化用户信息、sessionId 和 nonce，`shouldRevalidate` 为 `false`；登录、退出、`session-ended`、跨标签 `storage` 事件和 `online` 有专门的客户端恢复逻辑。
- `src/lib/api.ts`：
  - `publicRequest` 匿名请求 `credentials: 'omit'`；同一 URL 的公开 GET 在下载期间可合并（in-flight pool），调用方独立取消，最后一个取消才中止网络请求；写请求、登录请求和私有请求不合并。
  - `apiRequest` 带 Cookie session 与 `x-session-id`：响应回来时若 `sessionId` 已变化，拒绝用旧响应覆盖新账号状态。
- 账号切换或退出时必须清理私有 store（书架、笔记、书签缓存、通知、社交互动、历史）。涉及持久化浏览器存储的键要区分账号并带版本（参考 `src/lib/persist-storage.ts`），切账号后旧数据不能被误读。

## 4. 阅读器架构（重点）

阅读器是交互密度最高的模块，改动前先理解下面几个协作层。

### 文件入口

| 位置 | 职责 |
|---|---|
| `app/routes/read.tsx` | 章节 SSR loader、meta、URL 归属检查 |
| `src/pages/ReaderPage.tsx` | 阅读器主页面：组合工具栏、目录、正文/漫画、导航、评论、设置、书签和本章查找 |
| `src/components/reader/ReaderBuffer.tsx` | 跨章/跨话交接缓冲：保留旧阅读层（含章末导航和评论），等新层图片解码与字体就绪并播完过场后再移除旧层 |
| `src/hooks/use-reader-transition.ts` | `useReaderTransition`：统一翻页按钮、键盘、横滑、漫画单页步进、跨章跳转的意图合并、取消、等待指示（180ms）与落点跳转 |
| `src/lib/reader-turn.ts` | `resolveTurn`：纯逻辑计算目标章节/页码（正反向抵消、跨目录页连续翻页只拉终点正文、漫画上一话末页/下一话首页） |
| `src/hooks/use-reading-position.ts` | 进度恢复、段落几何分块测量、书签定位、滚动条显隐、阅读记录提交与延迟保存 |
| `src/components/reader/ComicPages.tsx` + `src/hooks/use-comic-turn.ts` | 漫画单页（Embla 等）与条漫渲染、同话翻页过渡叠加已解码图片 |
| `src/components/reader/TocSheet.tsx` + `src/components/book/ChapterDirectory.tsx` | 目录抽屉（含本书书签 `BookmarkList` 和本章查找 `ChapterFind`） |
| `src/hooks/use-chapter-bookmarks.ts` | 本书书签列表加载、书签跳转解析（`jump`）与添加/删除切换（`useBookmarkToggle`） |
| `src/lib/chapter-cache.ts` + `public/reader-sw.js` | 章节预取缓存与离线 Service Worker |

### 翻页与换章的协作时序（重要）

`ReaderPage` 同时接了书签/查找（来自后端更新）和缓冲过渡（本地 `ReaderBuffer`）两套逻辑，当前整合后的规则是：

1. **用户翻页输入**走 `useReaderTransition` 返回的 `step` / `seekPage` / `chapterLink` / `goChapter`：
   - 新输入会取消上一个未完成的 `AbortController` 并保留合并后的起点意图，快速正反按键不会排队播十几个动画。
   - 跨章时通过 `buffer.current.hold(signal)` 告知缓冲层当前这次翻章意图，`buffer` 在路由 state 中写入 `readerEntry`（`start` / `end`）与 `readerRapid`。
2. **阅读位置测量** `useReadingPosition(chapter, positionTarget, comicMode, enabled, jump, buffer)`：
   - 只查询当前活跃正文层 `[data-reader-live]` 下的段落/图页（避免读到离场旧层）。
   - 初次恢复进度时若存在 `buffer`，会等 `buffer.current.settled()`（动画交接完成且期间没有新的翻章意图）之后才提交对齐、`measure()` 并挂载 `scroll` 监听；交接期间不计进度也不把中间章记入历史。
   - 几何坐标按块（`GEOMETRY_BLOCK_SIZE = 40`）缓存并配合 `ResizeObserver` 重建脏块，避免每帧全量读取所有段落布局。
   - 访问登记（`chapters/:id/view` POST）在独立 effect 中执行，带 `historyRevision` 检查和 `queueHistoryWrite` 排队，与清空历史互斥。
3. **书签与 `?p=` / `?para=` / 本章查找优先级**：
   - `positionTarget`：书签跳转 `jump` 存在时用书签位置（章首则 `'start'`）；否则依次为 `?p=`（段评/漫画页参数）、`?para=`（笔记定位参数）、URL `entry=start`、路由 state 中的 `readerEntry`。
   - 书签跳转仅当 `location.state.bookmarkOwner` 等于当前登录用户、路由为 `PUSH` 且由书签列表点击进入时触发（见 `use-chapter-bookmarks.ts`），直接复制 URL 给别的账号打开不会跳成书签位置。
   - 本章查找命中后通过 `seekText.current(index, offset)` 对齐段落并按偏移定位 `<mark>`；查找结果以 `findScope`（用户+书+章+版本）和路由 `location.key` 做作用域，换章或刷新后清除，不会误标到新章。
4. **失败与动效约束**：
   - 画页解码失败或接口失败时保留当前画面，toast 提供重试；作品下架/无权限等错误按业务码提示或返回作品页。
   - 动效关闭或系统 `prefers-reduced-motion: reduce` 时跳过动画播放，但仍等待必要的图片解码完成再交接，保证不闪白图。
   - 上一章/下一章链接走 `chapterLink`（普通左键且未按修饰键时接管过渡，Ctrl/Meta/Shift/中键等保留浏览器原生开新标签行为）。

### 阅读器改动禁区

- 不要在 `ReaderPage` 里用未限定 `[data-reader-live]` 的 `document.querySelectorAll('.reader-paragraph')` 去测量正文，否则交接期会混进旧层。
- 不要让 SSR loader 预取未发布的草稿/审核修订；SSR 正文走公开接口 `chapters/:id?track=false`（不带阅读跟踪），访问记录在客户端真正进入并完成交接后单独登记。
- 离线缓存与预取只缓存公开章节；3G 以下或离线状态跳过自动预取。

## 5. 动效、导航与渐入

### 统一动效开关

- 用户开关写入 `system`（开）或 `off`（关），兼容旧值 `full`（视为开）。
- 系统 `prefers-reduced-motion: reduce` 时统一关闭动画并保留用户偏好，`html[data-motion]` 为最终生效状态（首帧脚本与 `useMotionMode()` 保持一致）。
- **关动效不只是把 CSS duration 改成 0**：JS 动画、轮播自动播放、viewer 效果、WAAPI 过渡都要停。

### 路由导航与 `ReaderBuffer` 不重复播

- `RouteLink`、`src/lib/route-motion.ts`、`src/motion/navigation.ts` 处理主导航与页面切换方向：主导航正序向右、反序向左，返回按历史方向。
- 同书阅读交接（`ReaderPage` 内换章）由 `ReaderBuffer` 自己负责保留旧层和过渡，**路由层识别后不再叠加第二次整页过场**；首页卡片与书库之间往返也不重复渐隐已可见首屏。
- 动效时长与曲线集中在 `src/motion/tokens.ts`（`motionTokens`），不要散落魔法毫秒数。
- 同一 DOM 元素同一时刻只允许一个动画 owner（`src/motion/session.ts` 的 `animateOwned` / `stopMotion`）；新操作先取消旧动画，旧 `finished` 回调不能覆盖新状态。

### 渐入与内容替换（`src/motion/progressive.ts`）

- 一个 `IntersectionObserver` + 一个 `MutationObserver`（处理新增节点/Portal）观察进入视口的项目。
- SSR 首屏已可见内容、浏览器后退恢复时已可见内容、已聚焦项目跳过入场动画；普通页面在同会话最近若干路径内重访也不重播。
- 书卡骨架原位淡入、刷新保留旧结果：列表刷新时保留当前作用域已有数据，用 `aria-busy` 和 `data-refreshing` 标记在途更新；需要防止误点的旧项加 `inert`。
- 切换账号、切换作品或管理权限后必须清理旧列表，迟到的请求响应不能写回。

## 6. 页面与功能要点索引

- **首页**：公开精选/书单/轮播走 SSR 公共数据；个人“继续阅读”和推荐在登录后按账号请求 `me/discovery`，登录后预留骨架高度避免 CLS，空结果保留历史与找书入口。
- **书架与历史**：书架分组、阅读状态、单本静音在 `ShelfPreferencesDialog` 编辑（只覆盖当前手改字段）；跨标签同步只在服务端确认写入成功后通知其他标签刷新。笔记分页检索与想法编辑（`ShelfNotes.tsx`）在打开页签后按需请求；历史搜索词只放 POST body。
- **通知**：铃铛预览与通知中心共用 `NotificationItem`；`src/components/notification/use-inbox.ts` 管理分页、筛选、跨页选择和 SSE 新消息提示。正在多选或查看旧位置时保留滚动，不自动跳到顶端。
- **创作与审核入口**：写作 `/creator/write/:bookId`；目录与回收在创作中心；编辑审核独立在 `/editor`（`app/routes/editor.tsx`）；站务与运营在 `/admin`；客服收件箱 `/support?scope=inbox`。

## 7. 性能、字体与包体积

- 构建目标现代浏览器，`vite.config.ts` 处理字体导入去掉老式 woff fallback（只发 woff2）。中文字体使用子集/分片，绝不在所有路由首屏加载整套全量中文字库。
- 组件与面板懒加载：目录（`TocSheet`）、设置、段评抽屉、分享弹窗均通过 `React.lazy` + 意图预热（`src/lib/preload.ts` 的 `preloadOnIntent`：hover/focus/touchstart 预取，弱网跳过）加载。
- 新增大依赖前先跑 `pnpm build && pnpm test:budget` 看路由闭包预算（`bundle-budget.mjs` 限制原始与 gzip 体积以及首屏脚本数量）。不要为了让阅读器好看把评论编辑器或重组件同步打进首屏。

## 8. 前端改动自检清单

- [ ] 首屏数据来自 loader，客户端二次请求只用于交互或私有数据，无重复拉取。
- [ ] loading / empty / error（含 401/403/404/503）都有明确状态，不把错误显示成空列表。
- [ ] 登录、退出、切账号后无旧数据残留，迟到请求不写新账号 store。
- [ ] 键盘可操作、弹窗关闭后焦点恢复、图标按钮有 `aria-label`、图片有尺寸/占位。
- [ ] 动效开关两种状态 + 系统 reduced-motion 都正常；390px 移动视口无横向溢出；浅色/深色 token 对比度过关。
- [ ] 改了阅读器翻页/书签/查找时，跑了对应浏览器回归（见 [testing.md](../workflow/testing.md)）。
