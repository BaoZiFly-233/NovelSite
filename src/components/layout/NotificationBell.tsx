import { ArrowRight, Bell, BellOff, CheckCheck, RefreshCw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { RouteLink } from '@/lib/RouteLink'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { useNotificationService } from '@/services/notification.service'
import { useCurrentUser } from '@/services/user.service'
import { NotificationItem } from '../notification/NotificationItem'

/** 顶部铃铛：未读角标 + 通知预览面板 */
type BellProps = { open: boolean; onOpenChange: (open: boolean) => void }

export function NotificationBell(props: BellProps) {
  const me = useCurrentUser()
  return me ? <AccountNotifications key={me.id} {...props} /> : null
}

function AccountNotifications({ open, onOpenChange }: BellProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const items = useNotificationService((s) => s.items)
  const ping = useNotificationService((s) => s.ping)
  const markRead = useNotificationService((s) => s.markRead)
  const markAllRead = useNotificationService((s) => s.markAllRead)
  const unread = useNotificationService((s) => s.unread)
  const failed = useNotificationService((state) => state.failed)

  useEffect(() => {
    if (!open) return
    const state = useNotificationService.getState()
    if (!state.items.length || state.failed) void state.refresh()
  }, [open])

  const lists = { all: items.slice(0, 8), unread: items.filter(item => !item.read).slice(0, 8) }

  return (
    <Popover modal={false} open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<Button ref={trigger} variant="ghost" size="icon-lg" title="通知" className="breeze-tool breeze-bell relative" aria-label={`通知${unread ? `，${unread} 条未读` : ''}`}>
          <Bell key={ping} className={cn('size-5 origin-top', ping > 0 && 'bell-arrival')} />
          {unread > 0 && (
            <span className="absolute top-0 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground ring-2 ring-background">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>} />
      <PopoverContent aria-label="通知" align="end" sideOffset={10} collisionPadding={12} className="notification-popover w-[min(380px,calc(100vw-24px))] gap-0 overflow-hidden p-0"
        finalFocus={() => {
          if (document.activeElement === document.body || document.activeElement?.closest('.notification-popover')) {
            trigger.current?.focus({ preventScroll: true })
          }
          return false
        }}>
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <h2 className="flex items-center gap-2 text-lg font-bold"><span className="grid size-9 place-items-center rounded-[15px] bg-primary/10 text-primary"><Bell className="size-5" aria-hidden /></span>通知</h2>
          <Button variant="ghost" size="sm" className="text-xs text-primary" onClick={() => markAllRead('all')} disabled={unread === 0}>
            <CheckCheck className="size-3.5" />
            全部已读
          </Button>
        </div>
        <Tabs defaultValue="all">
          <TabsList aria-label="筛选通知" className="mx-3" activateOnFocus>
            <TabsTrigger value="all">全部</TabsTrigger>
            <TabsTrigger value="unread">未读{unread > 0 && <span className="text-xs text-primary tabular-nums">{unread}</span>}</TabsTrigger>
          </TabsList>
          {(['all', 'unread'] as const).map(filter => <TabsContent key={filter} value={filter}>
            <ScrollArea className="notification-list">
              {failed && <div role="status" className="flex items-center justify-center gap-3 p-3 text-sm text-muted-foreground">
                通知更新失败<Button size="sm" variant="outline" onClick={() => void useNotificationService.getState().refresh()}><RefreshCw />重试</Button>
              </div>}
              {lists[filter].length ? <div className="grid gap-0.5 px-3 pt-2 pb-2">
                {lists[filter].map(item => <NotificationItem key={item.id} n={item} onRead={markRead} onClose={() => onOpenChange(false)} compact />)}
              </div> : !failed && <div role="status" className="grid justify-items-center gap-3 py-10 text-sm text-muted-foreground">
                <BellOff className="size-6" />{filter === 'unread' ? '没有未读通知' : '暂无通知'}
              </div>}
            </ScrollArea>
          </TabsContent>)}
        </Tabs>
        <div className="p-3 pt-2">
          <Button asChild className="h-11 w-full rounded-full text-sm">
            <RouteLink to="/notifications" onClick={() => onOpenChange(false)}>查看全部通知<ArrowRight /></RouteLink>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
