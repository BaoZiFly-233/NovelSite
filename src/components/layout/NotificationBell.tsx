import { Bell, CheckCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { LevelBadge } from '@/components/common/LevelBadge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { levelProgress, useLevelService } from '@/services/level.service'
import { unreadCount, useNotificationService } from '@/services/notification.service'
import { NotificationItem } from '../notification/NotificationItem'

/** 顶部铃铛：未读角标 + 通知预览面板 */
export function NotificationBell() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const items = useNotificationService((s) => s.items)
  const ping = useNotificationService((s) => s.ping)
  const markRead = useNotificationService((s) => s.markRead)
  const markAllRead = useNotificationService((s) => s.markAllRead)
  const unread = unreadCount(items)
  const [ring, setRing] = useState(false)
  const [tab, setTab] = useState<'all' | 'unread'>('all')

  useEffect(() => {
    if (ping === 0) return
    setRing(true)
    const t = window.setTimeout(() => setRing(false), 900)
    return () => window.clearTimeout(t)
  }, [ping])

  const list = (tab === 'unread' ? items.filter((n) => !n.read) : items).slice(0, 8)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative text-muted-foreground" aria-label={`通知${unread ? `，${unread} 条未读` : ''}`}>
          <Bell className={cn('size-4 origin-top transition-transform', ring && 'animate-bounce text-primary')} />
          {unread > 0 && (
            <span className="absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-semibold text-primary-foreground">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">通知</span>
            {unread > 0 && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">{unread} 未读</span>}
          </div>
          <Button variant="ghost" size="xs" onClick={() => markAllRead('all')} disabled={unread === 0}>
            <CheckCheck className="size-3.5" />
            全部已读
          </Button>
        </div>
        <div className="flex gap-1 border-b px-3 py-1.5">
          {(['all', 'unread'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                'rounded-md px-2 py-0.5 text-xs transition-colors',
                tab === t ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60',
              )}
            >
              {t === 'all' ? '全部' : '未读'}
            </button>
          ))}
        </div>
        <ScrollArea className="max-h-[400px]">
          {list.length ? (
            <div className="divide-y divide-border/50 p-1">
              {list.map((n) => (
                <NotificationItem key={n.id} n={n} onRead={markRead} onClose={() => setOpen(false)} compact />
              ))}
            </div>
          ) : (
            <p className="px-4 py-10 text-center text-xs text-muted-foreground">没有未读通知</p>
          )}
        </ScrollArea>
        <div className="border-t p-1.5">
          <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => {
            setOpen(false)
            navigate('/notifications')
          }}>
            查看全部通知
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** 等级小徽章：显示当前等级与升级进度 */
export function LevelChip() {
  const exp = useLevelService((s) => s.exp)
  const { level, next, percent, remain } = levelProgress(exp)
  return (
    <Link
      to="/level"
      className="hidden items-center gap-2 rounded-md border border-border px-2 py-1 transition-colors hover:bg-muted sm:inline-flex"
      title={next ? `距离 LV${next.level} 还差 ${remain} 经验` : '已满级'}
    >
      <LevelBadge level={level.level} size="sm" />
      <span className="flex flex-col gap-0.5">
        <span className="text-[10px] leading-none text-muted-foreground">{next ? `差 ${remain} 升级` : '满级'}</span>
        <span className="h-1 w-12 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full transition-all" style={{ width: `${percent}%`, background: level.color }} />
        </span>
      </span>
    </Link>
  )
}
