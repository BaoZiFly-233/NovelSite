import { ChevronRight } from 'lucide-react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { cn } from '@/lib/utils'

interface SectionHeaderProps {
  title: string
  subtitle?: string
  href?: string
  more?: string
  action?: React.ReactNode
  className?: string
}

export function SectionHeader({ title, subtitle, href, more = '查看全部', action, className }: SectionHeaderProps) {
  return (
    <div className={cn('mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2', className)}>
      <div className="min-w-0">
        <h2 className="truncate text-base font-semibold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {action ? (
        <div className="no-scrollbar max-w-full overflow-x-auto">{action}</div>
      ) : (
        href && (
          <Link
            to={href}
            className="group inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {more}
            <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )
      )}
    </div>
  )
}
