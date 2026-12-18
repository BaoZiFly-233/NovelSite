import { Award, BookOpen, FileText, Inbox, List, MessageSquare, SearchX, Send, type LucideIcon } from 'lucide-react'
import type * as React from 'react'

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { cn } from '@/lib/utils'

const ICONS = {
  inbox: Inbox,
  book: BookOpen,
  review: MessageSquare,
  post: Send,
  list: List,
  search: SearchX,
  file: FileText,
  award: Award,
} satisfies Record<string, LucideIcon>

export type EmptyIcon = keyof typeof ICONS

interface EmptyStateProps {
  icon?: EmptyIcon
  title: React.ReactNode
  description?: React.ReactNode
  /** 操作按钮等 */
  action?: React.ReactNode
  className?: string
}

/** 统一的空状态：图标 + 一句话 + 可选操作。紧凑高度，不再占满一屏。 */
export function EmptyState({ icon = 'inbox', title, description, action, className }: EmptyStateProps) {
  const Icon = ICONS[icon]
  return (
    <Empty data-reveal="replace" className={cn('gap-3 rounded-2xl bg-muted/40 px-4 py-10 md:py-14', className)}>
      <EmptyMedia className="mb-1 size-12 rounded-[18px] bg-primary/10 text-primary">
        <Icon className="size-6" strokeWidth={1.65} aria-hidden />
      </EmptyMedia>
      <EmptyHeader className="gap-1.5">
        <EmptyTitle className="text-base">{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action}
    </Empty>
  )
}
