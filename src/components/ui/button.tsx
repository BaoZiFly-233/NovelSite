import * as React from 'react'

import { Button as CossButton, type ButtonProps as CossButtonProps } from '@/components/coss/button'

export { buttonVariants } from '@/components/coss/button'

export interface ButtonProps extends Omit<CossButtonProps, 'render'> {
  /** Radix 风格：把唯一的子元素当作渲染目标（COSS 用 render 实现同样的事） */
  asChild?: boolean
}

/**
 * 按钮（COSS UI）
 * ─ 变体与尺寸沿用 COSS 的定义：default / destructive / destructive-outline / ghost / link / outline / secondary
 * ─ 尺寸：default / sm / xs / lg / xl / icon / icon-xs / icon-sm / icon-lg / icon-xl
 * ─ 新增 loading：加载中禁用并显示转圈
 */
export function Button({ asChild, children, ...props }: ButtonProps) {
  if (asChild && React.isValidElement(children)) {
    return <CossButton render={children as React.ReactElement} {...props} />
  }
  return <CossButton {...props}>{children}</CossButton>
}
