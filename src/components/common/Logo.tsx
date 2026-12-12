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
      <img src="/brand/sea-pen.svg" alt="" width="28" height="34" className="shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5 dark:brightness-0 dark:invert" />
      {!compact && (
        <>
          <span className="text-sm font-semibold">{SITE.name}</span>
          {tagline && <span className="hidden rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground xl:inline">{SITE.tagline}</span>}
        </>
      )}
    </Link>
  )
}
