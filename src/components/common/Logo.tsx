import { Sparkles } from 'lucide-react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { SITE } from '@/config/site'
import { cn } from '@/lib/utils'

interface LogoProps {
  className?: string
  /** 只显示图标 */
  compact?: boolean
  /** 显示副标题 */
  tagline?: boolean
}

export function Logo({ className, compact = false, tagline = true }: LogoProps) {
  return (
    <Link to="/" className={cn('group inline-flex items-center gap-2', className)} aria-label={SITE.name}>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground transition-transform duration-200 group-hover:rotate-12">
        <Sparkles className="size-4" />
      </span>
      {!compact && (
        <>
          <span className="text-sm font-semibold tracking-tight">{SITE.name}</span>
          {tagline && <span className="hidden rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground xl:inline">{SITE.tagline}</span>}
        </>
      )}
    </Link>
  )
}
