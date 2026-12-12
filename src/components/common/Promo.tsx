import { ArrowRight, Award, BookOpen, Heart, Megaphone, Sparkles, Users } from 'lucide-react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Promo } from '@/types'

const ICONS: Record<string, typeof Sparkles> = { Sparkles, BookOpen, Users, Heart, Megaphone, Award }

/** 推广位卡片（中性卡片 + 图标 + 徽标） */
export function PromoCard({ promo, className }: { promo: Promo; className?: string }) {
  const Icon = ICONS[promo.icon] ?? Sparkles
  return (
    <Link
      to={promo.href}
      className={cn(
        'group flex flex-col gap-2 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-accent/50',
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <Badge variant="secondary" className="text-[10px]">
          {promo.badge}
        </Badge>
      </div>
      <h3 className="truncate text-sm font-semibold">{promo.title}</h3>
      <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{promo.subtitle}</p>
      <span className="mt-auto inline-flex items-center gap-1 pt-1 text-xs font-medium text-primary">
        {promo.cta}
        <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  )
}

/** 通栏推广条 */
export function PromoBanner({ promo, className }: { promo: Promo; className?: string }) {
  const Icon = ICONS[promo.icon] ?? Sparkles
  return (
    <div className={cn('flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center', className)}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="text-[10px]">
            {promo.badge}
          </Badge>
          <h3 className="truncate text-sm font-semibold">{promo.title}</h3>
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{promo.subtitle}</p>
      </div>
      <Button asChild size="sm" variant="outline" className="shrink-0">
        <Link to={promo.href}>
          {promo.cta}
          <ArrowRight className="size-3.5" />
        </Link>
      </Button>
    </div>
  )
}
