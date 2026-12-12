# 前端设计系统、UI 组件与动效规范

本文档定义「有男不玩ML · 原创作品据点」的前端视觉语言、组件架构边界、动效体系与质量回归标准，确保全站界面**美观克制、交互稳定、长期可演进**。

## 一、设计原则

1. **中性表面 + 语义强调**：页面底色、卡片、边框与正文保持中性灰阶（Zinc 体系），品牌情绪通过 `--primary` 主题色、封面视觉与排版节奏表达，避免高饱和色大面积堆砌。
2. **内容优先与密度平衡**：书库、排行与阅读页以清晰的信息层级和舒适的留白为核心，所有空状态统一使用 `@/components/common/EmptyState`，紧凑呈现不占满整屏。
3. **零闪烁、零抖动**：首屏主题通过 `app/lib/theme-script.ts` 在绘制前同步写入 `dark` 类与 `data-theme`；所有异步列表与封面保持固定尺寸/比例占位（封面统一 `aspect-[2/3]`），将 CLS 控制在 `< 0.05`。
4. **无障碍与多端一致**：完整的键盘导航、焦点归还、ARIA 语义与移动端安全区（`viewport-fit=cover` + `safe-area-inset-bottom`）适配。

## 二、组件分层与双库收敛规则

站点当前同时包含 **COSS UI（Base UI）** 与 **shadcn/ui（Radix）**。为防止样式和交互分裂，仓库通过 `.oxlintrc.json` 强制执行唯一边界：**业务代码只能从 `@/components/ui/*` 引入基础组件。**

| 层级 | 目录 | 允许引入 | 职责 |
| --- | --- | --- | --- |
| **业务层** | `src/pages/**`, `src/components/{book,common,layout,reader,social,notification,promo}/**` | `@/components/ui/*` | 业务 UI 与页面编排；直接引入 `@/components/coss/*` 会被 Oxlint 拦截报错 |
| **稳定门面层** | `src/components/ui/*` | `@/components/coss/*`、Radix/shadcn 原实现 | 对外暴露统一的 Props 契约，吸收底层差异（如 `asChild` -> `render`、`variant="line"` -> `underline`） |
| **底层源码层** | `src/components/coss/*` | 仅限 `ui/` 与 `coss/` 内部 | copy-and-own 的 COSS UI 源码，可直接按需定制 |

### 选型与演进铁律

1. **同类唯一**：同一类基础控件在业务层只保留一种实现，绝不并排出现两套按钮、两套弹窗或两套分页器。
2. **新增优先 COSS**：shadcn 缺失的组件（如分段控制器、仪表条、边框容器、数字输入框等）直接在 `ui/` 中转接 `coss/` 导出；两边都有时优先与同类现有组件保持一致，拿不准时选 COSS。
3. **整类替换 + 全量回归**：将某类组件从 shadcn 迁移至 COSS 时，须通过 `ui/` 门面整类切换并回归所有引用页面，迁移完成后及时清理旧文件。

### 当前组件实现分布

| 底层实现 | 已接入 `src/components/ui/` 的组件 |
| --- | --- |
| **COSS（Base UI）** | `button`、`badge`、`empty`、`kbd`、`label`、`separator`、`skeleton`、`tabs`、`segmented-control`、`switch`、`pagination`、`meter`、`frame`、`input`、`textarea`、`card`、`avatar`、`tooltip`、`dialog`、`sheet` |
| **shadcn（Radix / Vaul / cmdk）** | `alert-dialog`、`drawer`、`popover`、`dropdown-menu`、`select`、`hover-card`、`slider`、`toggle`、`toggle-group`、`scroll-area`、`command`、`carousel`、`accordion`、`collapsible`、`progress`、`table`、`input-group`、`item`、`checkbox`、`radio-group`、`alert`、`breadcrumb`、`calendar` |

### 关键组件使用约定

- **Trigger 嵌套规范**：`Trigger asChild` 内部只能放单个可聚焦的按钮或链接，严禁嵌套多个交互元素。
- **受控弹层与无障碍**：`Dialog` / `AlertDialog` / `Sheet` / `Drawer` 使用 `open` / `onOpenChange` 受控状态，保持 `Content` 声明在组件树中由底层管理退出动画与焦点归还；模态组件必须提供 `Title` 与 `Description`（无需可见时加 `sr-only`）。
- **菜单与命令面板**：动作类菜单项用 `onSelect`；导航类菜单项用 `DropdownMenuItem asChild` 包裹 `RouteLink`，不要用 `onClick + navigate` 模拟链接；命令面板由 `cmdk` 处理 Enter，不在输入框内重复拦截提交。
- **COSS 兼容细节**：
  - `Button` 支持 `asChild`（兼容层转 `render`）、`render={<RouteLink ... />}` 与 `loading`。
  - `TabsList` 支持 `variant="line"`（等同 COSS `underline`）与默认带滑动指示块的分段样式。
  - `SegmentedControlItem` 选中态依赖 `data-checked`、`aria-current="page"` 或 `data-pressed` 测量滑动指示块位置。
  - 横向滚动容器统一添加 `no-scrollbar`（定义于 `src/index.css`）。

```tsx
import { RouteLink } from '@/lib/RouteLink'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

// 导航菜单项：保留原生链接语义
<DropdownMenuItem asChild>
  <RouteLink to="/shelf">我的书架</RouteLink>
</DropdownMenuItem>

// 受控模态框：完整标题与说明
<Dialog open={open} onOpenChange={setOpen}>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>确认操作</DialogTitle>
      <DialogDescription className="sr-only">确认后将提交当前更改</DialogDescription>
    </DialogHeader>
    <Button onClick={handleSave}>确认</Button>
  </DialogContent>
</Dialog>
```

## 三、主题色与排版字体系统

### 3.1 主题色系统

- 支持 **8 套主题色**（`zinc` 默认 / `sakura` 樱粉 / `sky` 天青[默认] / `violet` 堇紫 / `mint` 薄荷 / `amber` 琥珀 / `indigo` 靛蓝 / `crimson` 绯红）× **浅色 / 深色 / 跟随系统**。
- 主题切换仅覆盖 `--primary`、`--primary-foreground`、`--ring` 及阅读页辅助色 `--theme-primary-light/dark`，确保界面整体沉稳统一。
- **新增主题色步骤**：
  1. 在 `src/index.css` 新增 `[data-theme="xxx"]` 与 `.dark[data-theme="xxx"]` 变量组（须满足浅/深模式 WCAG AA 对比度）。
  2. 在 `src/services/ui.service.ts` 的 `COLOR_THEMES` 中登记名称与色板预览值。

### 3.2 阅读字体系统

- UI 字体采用 `Geist Variable`（拉丁/数字）+ `Noto Sans SC`（中文）；阅读正文默认使用 `霞鹜文楷（LXGW WenKai）`，正文与评论/控制面板字体严格分离。
- 所有内置字体均为开源字体（SIL OFL 1.1），自托管并按 `unicode-range` 分片；同时支持用户在阅读页「导入本地字体」（仅当前会话有效，不上传服务器）。
- 全局只引入 Geist、思源黑体与默认文楷；另外五套阅读字体由 `src/lib/fonts.ts` 在阅读页选中时动态导入 CSS。
- **新增阅读字体步骤**：
  1. 安装 `@fontsource/<font>` 或将字体文件放至 `public/fonts/`。
  2. 在 `src/lib/fonts.ts` 的 `fontLoaders` 中动态导入样式表。
  3. 在 `src/lib/fonts.ts` 的 `READER_FONTS` 中注册条目。

## 四、动效与路由转场规范

动效配置集中在 `src/components/ui/motion.css` 与 `src/lib/route-motion.ts`，遵循「**React Router 负责导航，CSS 负责快照与生命周期**」原则。

### 4.1 三档动效偏好（`data-motion`）

用户可在「设置 -> 外观 -> 界面动效」选择 `跟随系统 / 完整 / 轻柔 / 关闭`，根节点同步写入 `document.documentElement.dataset.motion`：

| 模式 | 表现策略 |
| --- | --- |
| `full` | 启用原生 View Transitions（含书籍封面共享转场 `book-cover`）、页面轻微位移入场、Tab 切换过渡、弹幕层与按钮按压反馈 |
| `light` | 系统开启 `prefers-reduced-motion: reduce` 时的默认模式；去掉大幅位移、缩放与弹幕，仅保留 120ms 轻柔淡入淡出（兼容 Firefox 隐私保护强制开启减少动态效果的场景） |
| `off` | 关闭路由入场动画与弹幕，界面即时响应 |

### 4.2 弹层与导航约定

- **弹层动效类**：浮层 `ui-motion-pop`、模态框 `ui-motion-modal`、侧栏 `ui-motion-sheet`、遮罩 `ui-motion-overlay`。统一基于 CSS 关键帧 + 状态属性（Radix `data-state` / Base UI `data-open`/`data-closed`），不依赖 `@starting-style`，保证全浏览器兼容。不要在业务层叠加额外动画或常驻 `will-change`。
- **站内导航**：统一使用 `@/lib/RouteLink` 的 `RouteLink` / `RouteNavLink`；编程式跳转使用 `useRouteNavigate()`。禁止在业务组件内直接调用 `document.startViewTransition` 或手写 `view-transition-name`。阅读页切章保持阅读壳层固定，仅对 `<article>` 正文执行轻量切换。
- **折叠面板**：使用 `tw-animate-css` 的 `animate-accordion-down` / `animate-collapsible-down`；`Select` 的 `item-aligned` 模式不加动画；`Vaul` 抽屉手势过渡由其自身接管。

## 五、发布前回归检查清单

```bash
pnpm lint          # 检查组件边界与 React Hooks 规则
pnpm test:contrast # 8 套主题的浅/深模式及 6 套阅读主题的 token 对比度检查
pnpm typecheck     # 路由类型与 TS 检查
pnpm build         # 生产 SSR 构建
pnpm test:ssr      # SSR HTML 与 SEO 冒烟检查
pnpm test:browser  # 隔离预览真浏览器回归（含三档动效、移动/桌面溢出、注册登录链路）
```

人工抽检重点（Chrome + Firefox）：
- 键盘 `Tab` / `Esc` / `Cmd+K` 开关、弹层关闭后焦点归还；
- 快速连续切页无残影、无白屏闪烁；
- 浅色 / 深色 / 8 套主题色与 6 套阅读主题切换无闪烁、文字对比度清晰；
- 390px 移动端视口全站零横向溢出（`scrollWidth <= innerWidth`）。

自动对比度审计覆盖正文/次文/主色/语义色 >= 4.5:1、主按钮文字 >= 4.5:1、输入边框/焦点环 >= 3:1。分隔线保留低对比视觉层级。`--surface-*` 与 `--text-*` 明确表面和文字语义；粗指针设备的按钮与 Tab 触控区域至少 44px。阅读段落启用 `content-visibility`，笔记分组与段落组件 memo 化，段评选择只更新相关段落。

实时通知由登录态 `AppShell` 管理：短效 ticket、1/2/4 秒至 30 秒退避重连、后台暂停、回前台重连。点赞、收藏、书签使用 `optimisticMutate`，请求失败按资源回滚并提供重试，账号切换后丢弃旧请求结果。未使用的 `motion`、`canvas-confetti`、`react-day-picker`、`next-themes` 已移除；零引用的 calendar/alert-dialog/breadcrumb/hover-card/toggle-group 门面已删除。Slider/ScrollArea 继续统一到 COSS，Popover/DropdownMenu/Select 保留现有门面，后续逐批迁移。

AppShell 在导航 loading 时显示 `.route-pending`，作品、书库和阅读页使用对应结构骨架。阅读页下一章走 `track=false` 预取缓存，实际进入再由阅读位置 Hook 补报。根路由接入 BroadcastChannel 与受控离线缓存；管理页作为独立路由 chunk 懒加载，不从公共布局导入后台组件。SSR 同时为主题脚本下发 SHA-256 白名单，并把每请求 nonce 传给 ServerRouter、React 流脚本、Scripts 和 ScrollRestoration。
