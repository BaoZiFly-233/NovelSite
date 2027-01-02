# 动效实验室与控件选型

本页说明如何用 Storybook 对 UI 控件与动效做隔离对比、Language Lit 控件如何接入正式站，以及升级这些依赖时怎么测。日常浏览真实网站仍用 `hf`，不需要启动 Storybook。

## 1. Storybook 基本用法

```sh
pnpm storybook
```

打开终端输出的本地地址（默认 `http://localhost:6006`）。实验室只用本地受控示例状态，**不连接账号、不读取真实快照数据库、不写站点设置**。

主要 Story 入口：
- **「海风团 → Language Lit → 设置面板」**：正式站使用的设置面板原型（外观与阅读两组设置），独立预览 URL 形如 `/iframe.html?id=language-lit--settings&viewMode=story`。
- **「海风团 → Language Lit → 设置交互检查」**：可自动运行的 Storybook 交互测试（主题切换、键盘步进、焦点保留、字号上限、开关、恢复默认、Esc 关闭且焦点回到「打开设置」按钮）。
- **「海风团 → 动效实验室 → 交互对比」**：四套候选控件实现的并排对比（开关、按钮、滑杆），方便观察连续点击、快速反向拖动、键盘焦点与系统减少动态效果差异。

## 2. 正式站控件与 Laboratory 的分工

正式站采用的分工（升级或新增控件时不要破坏这个边界）：
- **Language Lit** 负责可见的 MD3E 外观与基础控件交互（按钮、开关、滑杆、分段选择、页签、侧栏等）。颜色不直接用它的默认色板，而是映射到站内主题与阅读纸张变量（见 `src/components/ui/material.css`）。
- **COSS / Base UI** 负责复杂浮层无障碍行为：弹窗焦点圈定与恢复、Esc、菜单、选择器和折叠。
- **Vaul** 负责阅读抽屉手势。
- 构建时的依赖裁剪与样式去重通过 `scripts/language-lit-build.ts` 完成（站点 Vite 配置、`pnpm test:motion-lab` 与 Storybook 构建共用这套转换，保证一致）。

### 新增 Language Lit 控件时改哪几处

1. `src/components/ui/` 增加薄封装并映射好主题变量（不要把语言库原始 CSS 变量裸暴露在页面里）。
2. `scripts/language-lit-build.ts`：确认新控件的纯函数标记/副作用排除、CSS 变量映射与排除表覆盖它（漏配会导致整包样式或动画被打进 bundle）。
3. `.storybook/measure.mjs`：把新控件加入体积测量入口。
4. 在 Storybook 补交互测试（键盘步进、拖动后方向键焦点、系统减少动态效果、动效开关关闭）。

## 3. 验证命令

```sh
# 1. 交互对比实验室类型检查 + 测量各候选控件 gzip 体积（排除 React 等公共依赖）
pnpm test:motion-lab

# 2. 构建独立静态 Storybook（检查实验室本身可产出）
pnpm build:storybook

# 3. 网站正式构建与逐路由预算（实验室过不代表正式站预算过）
pnpm build
pnpm test:budget

# 4. 对比度与 lint
pnpm test:contrast
pnpm lint
```

注意：`test:motion-lab` 和 `build:storybook` 属于**实验室检查**；正式网站改动还必须跑 `pnpm build`、相关页面测试和浏览器实测。体积数值不包含 SSR 水合与运行时行为，不能只看 gzip 小就判定可上线。

## 4. 人工评审清单

在 Storybook 中操作（分别测试浅色/深色、桌面/窄屏、系统减少动态效果开/关、站内动效开/关）：

1. **开关**：快速点两次反向切换，滑块和文字同步；按压时有形变反馈；键盘 Tab 聚焦后 Space 切换。
2. **按钮**：连续点击多次计数不丢；长按后松开；Tab 聚焦后 Enter 触发。
3. **滑杆**：在 14–32 区间快速反向拖动，数值与试读预览同步；松手后不离开当前位置丢焦点；接着按方向键能继续微调；Tab 主动聚焦后方向键正常。
4. **动效中断与焦点**：动画播放中按 Esc 或关闭弹窗，动画立即终止且焦点回到触发器；不出现旧动画 `finished` 回调把状态改回旧值。

## 5. 历史选型参考数据（非当前实跑结果）

下表是此前锁定版本在 Chromium 中的一次测量快照，用于解释为什么选 Language Lit。包版本升级后必须重新运行 `pnpm test:motion-lab` 获取新数字，不要把旧表当作当前构建体积。

| 实现（锁定版本） | 当时测量 gzip | 当时观察到的行为 |
|---|---:|---|
| m3-expressive-react 1.8.2 | 13,064 B | 按压变形与开关过渡可用；禁用状态下无过渡；服务端可输出原生控件 |
| M3X 0.3.1 | 34,314 B | 开关连续位移；系统减少动态效果时直接到位，但单独关闭站内动效时仍会滑动；SSR 需传主题种子色 |
| Language Lit 1.2.3 | 107,277 B | 开关遵循两种禁用方式；滑杆拖动后焦点在页面（主动聚焦后方向键正常，正式站封装已处理焦点保留）；服务端可输出原生控件 |
| M3E Web 2.14.1 | 69,044 B | 系统减少动态效果时静止；单独关闭站内动效仍过渡；原生 SSR 输出自定义标签需额外处理内部控件 |

复测工具：`.storybook/measure.mjs`（Vite 分别打包按钮、开关、滑杆与主题入口后逐文件 gzip 求和，排除 React、网站封装和 Storybook 自身样式）。

## 6. 新增候选库的原则

- 候选库只放 `devDependencies`，不进入正式站公开页面 bundle。
- 同时更新 `.storybook/candidates.ts`、`.storybook/Controls.tsx` 和 `.storybook/measure.mjs`，保持相同初始状态与操作步长，比较才公平。
- 有一票否决项：**键盘不可用、无法关闭动画、不遵守 `prefers-reduced-motion`、SSR 输出无法水合**的库不进入正式站。默认 React 服务端渲染自定义元素（shadow DOM 内部控件为空）的方案需要谨慎评估首屏与无 JS 可用性。
