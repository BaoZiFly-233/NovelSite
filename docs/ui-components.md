# UI 组件与动效约定

- 业务代码从 `@/components/ui/*` 导入 shadcn/Radix/Vaul 封装；基础库的直接调用留在封装内。`Trigger asChild` 内只放一个可聚焦的按钮或链接，不嵌套交互元素。
- 弹层用 `open` / `onOpenChange` 管理状态，保持 `Content` 声明在组件树中，由 Radix 管理退出动画、卸载和焦点。模态组件提供 `Title` 和 `Description`；不需要可见说明时可使用 `sr-only`。
- 菜单的命令用 `onSelect`，导航用 `DropdownMenuItem asChild` + `RouteLink`。命令面板让 cmdk 处理 Enter，不在输入框里重复提交。
- 动效规则集中在 `src/components/ui/motion.css`。浮层用 `ui-motion-pop`，模态框用 `ui-motion-modal`，侧栏用 `ui-motion-sheet`，遮罩用 `ui-motion-overlay`。依赖 `data-state` 和 `data-side`，不要在业务层再叠加动画或为常驻弹层添加 `will-change`。`Select` 的 `item-aligned` 模式不动画；Vaul 自己处理抽屉和遮罩的手势过渡。
- 站内导航使用 `@/lib/RouteLink` 的 `RouteLink` / `RouteNavLink`；非链接交互需要跳转时使用 `useRouteNavigate`。原生转场仅在浏览器支持且用户未开启减少动态效果时启用；不支持时，普通页面只在路径切换后对现有容器做入场动画。锚点、下载和外部链接保留浏览器默认语义。
- 回归检查：`pnpm typecheck`、`pnpm build`、`pnpm test:ssr`，以及前后端启动后的 `pnpm test:browser`。发布前用 Chrome 和 Firefox 检查键盘开关、焦点归还、快速切页和系统减少动态效果。

## 使用示例

站内导航用链接语义；菜单命令用 `onSelect`，避免用按钮点击模拟链接：

```tsx
import { RouteLink } from '@/lib/RouteLink'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'

<DropdownMenuItem asChild>
  <RouteLink to="/shelf">我的书架</RouteLink>
</DropdownMenuItem>
```

模态框保留 `Root` / `Content` 的受控状态，并提供标题与说明：

```tsx
<Dialog open={open} onOpenChange={setOpen}>
  <DialogContent>
    <DialogHeader>
      <DialogTitle>确认操作</DialogTitle>
      <DialogDescription>请确认后继续。</DialogDescription>
    </DialogHeader>
    <Button onClick={save}>确认</Button>
  </DialogContent>
</Dialog>
```

需要从按钮、菜单命令或其他非链接控件跳转时，在组件内调用 `useRouteNavigate()`；不要自行调用 `document.startViewTransition`，也不要在业务组件里手工设置 `view-transition-name`。

## 两套组件库怎么分工

站点同时用 shadcn/ui（Radix）和 COSS UI（Base UI）。规则只有一条：**业务代码只从 `@/components/ui/*` 引入组件。**

| 层 | 目录 | 谁能引用 | 说明 |
| --- | --- | --- | --- |
| 业务代码 | `src/pages`、`src/components/{book,common,layout,reader,social,notification,promo}` | `@/components/ui/*` | 直接引用 `coss/` 会被 lint 拦下 |
| 对外组件层 | `src/components/ui/*` | `coss/`、shadcn 原文件 | 唯一稳定的接口面；换实现时业务代码不动 |
| COSS 源码 | `src/components/coss/*` | 只被 `ui/` 和自己引用 | copy-and-own，可以直接改 |

怎么选：

1. **同一类组件只留一个实现。** 已经用的是哪套就继续用哪套，不要并排出现两个按钮、两个对话框。
2. **shadcn 没有、COSS 有的组件**（分段控制器、按钮组、预览卡、数字输入框等）：在 `ui/` 里加一个入口转接 COSS，再给业务代码用。
3. **两边都有的新组件**：跟同类组件现在用的那套保持一致；都拿不准时选 COSS。
4. **接口差异在 `ui/` 里消化**：`asChild` → `render`、`variant="line"` → `underline`，不要泄漏到业务代码。
5. **视觉统一靠主题变量和 `ui/motion.css`**：两套都读同一套 `--primary` / `--border` / `--radius`，动画统一用关键帧。
6. **替换已有组件要整类一起换**，并回归所有用到它的页面。

当前分工：

| 实现 | 组件 |
| --- | --- |
| COSS | button、badge、empty、kbd、label、separator、skeleton、tabs、segmented-control、switch、pagination、meter、frame |
| shadcn（Radix） | dialog、alert-dialog、sheet、drawer、popover、dropdown-menu、select、tooltip、hover-card、slider、toggle、scroll-area、avatar、command、carousel、accordion、collapsible、progress、table、input、textarea、input-group、item 等 |

## COSS UI 细节

- `src/components/coss/` 是 [COSS UI](https://github.com/cosscom/ui)（Cal.com 设计系统，MIT，基于 Base UI）的 copy-and-own 源码。
- `Button` 的 `asChild` 由兼容层转成 COSS 的 `render`；新代码可以直接用 `render={<RouteLink … />}`，并可用 `loading`。
- `TabsList` 的 `variant="line"` 等同 COSS 的 `underline`；`default` 是带滑动指示块的分段样式。
- `Separator` 忽略 Radix 的 `decorative`。
- `SegmentedControlItem` 的选中态用 `data-checked`、`aria-current="page"` 或 `data-pressed` 标记，滑动指示块依赖这些属性测量位置。
- `Switch`、`Pagination`、`Meter`、`Frame` 已从 COSS 接入 `ui/`；业务代码仍只从 `@/components/ui/*` 引入。
- COSS 依赖 `@base-ui/react`；`src/index.css` 里补了它用到的 `--info` / `--success` / `--warning`（含 foreground）、`--destructive-foreground` 与 `--animate-skeleton`。
- 横向滚动区域加 `no-scrollbar`（定义在 `src/index.css`），避免出现多余的滚动条。
- 空状态统一用 `components/common/EmptyState`。

## 动画

- 弹层动画集中在 `src/components/ui/motion.css`，统一用 **CSS 关键帧 + 状态属性**：Radix 用 `data-state="open" / "closed"`，Base UI 用 `data-open` / `data-closed`。不依赖 `@starting-style` 与 `transition-behavior`，旧版 Firefox 也能播放。
- 系统开启「减少动态效果」时只去掉位移和缩放、保留淡入淡出，不再整体关闭（Firefox 的隐私指纹保护会强制开启这个设置）。
- 折叠面板用 tw-animate-css 的 `animate-accordion-down` / `animate-collapsible-down`，不受减少动态效果影响。
