import type * as React from 'react'

import { Tabs, TabsContent, TabsList as CossTabsList, TabsTrigger } from '@/components/coss/tabs'
import { cn } from '@/lib/utils'

export { Tabs, TabsTrigger, TabsContent }

export type TabsVariant = 'default' | 'line' | 'underline'

/**
 * 标签页（COSS UI）
 * ─ default：分段控制器样式，带滑动指示块
 * ─ line / underline：下划线样式（line 是旧写法，等同 underline）
 */
type TabsListProps = Omit<React.ComponentProps<typeof CossTabsList>, 'variant'> & { variant?: TabsVariant }

export function TabsList({ variant, className, ...props }: TabsListProps) {
  return <CossTabsList variant={variant === 'line' ? 'underline' : variant} className={cn('no-scrollbar max-w-full overflow-y-hidden [&_[data-slot=tabs-tab]]:grow-0', className)} {...props} />
}
