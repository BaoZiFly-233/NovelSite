import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMotionMode } from '@/lib/route-motion'
import { RouteLink as Link } from '@/lib/RouteLink'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ANNOUNCEMENTS } from '@/config/site'

const KEY = 'zhiyuan-announcement-dismissed'

/** 顶部公告条：站内活动 / 更新 / 招募 轮播 */
export function AnnouncementBar() {
  const motion = useMotionMode()
  const [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (dismissed || motion !== 'full') return
    const t = window.setInterval(() => setIndex((v) => (v + 1) % ANNOUNCEMENTS.length), 5500)
    return () => window.clearInterval(t)
  }, [dismissed, motion])

  if (dismissed) return null
  const a = ANNOUNCEMENTS[index] ?? ANNOUNCEMENTS[0]!

  return (
    <div className="border-b border-border bg-muted/40">
      <div className="mx-auto flex h-8 max-w-[1280px] items-center gap-2 px-3 sm:px-6">
        <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px]">
          {a.tag}
        </Badge>
        <Link
          key={a.id}
          to={a.href}
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground transition-colors hover:text-foreground animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none"
        >
          {a.text}
        </Link>
        <span className="hidden shrink-0 text-[10px] text-muted-foreground tabular-nums sm:inline">
          {index + 1}/{ANNOUNCEMENTS.length}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground"
          onClick={() => {
            setDismissed(true)
            try {
              sessionStorage.setItem(KEY, '1')
            } catch {
              /* ignore */
            }
          }}
          aria-label="关闭公告"
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
