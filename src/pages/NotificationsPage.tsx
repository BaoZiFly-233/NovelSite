import { BellRing, CheckCheck, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { EmptyState } from '@/components/common/EmptyState'
import { NotificationItem } from '@/components/notification/NotificationItem'
import { NotificationPrefsPanel } from '@/components/notification/NotificationPrefsPanel'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { NOTIFICATION_META, NOTIFICATION_TABS, unreadCount, useNotificationService } from '@/services/notification.service'
import type { NotificationType } from '@/types'

export default function NotificationsPage() {
  const items = useNotificationService((s) => s.items)
  const prefs = useNotificationService((s) => s.prefs)
  const markRead = useNotificationService((s) => s.markRead)
  const markAllRead = useNotificationService((s) => s.markAllRead)
  const remove = useNotificationService((s) => s.remove)
  const clearRead = useNotificationService((s) => s.clearRead)
  const setPref = useNotificationService((s) => s.setPref)
  const simulate = useNotificationService((s) => s.simulate)
  const [type, setType] = useState<'all' | NotificationType>('all')
  const [onlyUnread, setOnlyUnread] = useState(false)
  const failed = useNotificationService((state) => state.failed)
  const refresh = useNotificationService((state) => state.refresh)
  useEffect(() => { void refresh() }, [refresh])

  const unread = unreadCount(items)
  const filtered = useMemo(
    () => items.filter((n) => (type === 'all' || n.type === type) && (!onlyUnread || !n.read)),
    [items, type, onlyUnread],
  )
  const countBy = (t: 'all' | NotificationType) => items.reduce((n, item) => n + (!item.read && (t === 'all' || item.type === t) ? 1 : 0), 0)

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">通知中心</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            最近 {items.length} 条通知{unread > 0 && ` · ${unread} 条未读`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={unread === 0} onClick={() => markAllRead(type)}>
            <CheckCheck className="size-3.5" />
            {type === 'all' ? '全部已读' : `${NOTIFICATION_META[type].label}已读`}
          </Button>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearRead}>
            <Trash2 className="size-3.5" />
            清除已读
          </Button>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Tabs value={type} onValueChange={(v) => setType(v as typeof type)} className="min-w-full flex-1 sm:min-w-0">
              <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
                {NOTIFICATION_TABS.map((t) => {
                  const c = countBy(t.id)
                  return (
                    <TabsTrigger key={t.id} value={t.id} className="gap-1" aria-label={c > 0 ? `${t.label}，${c} 条未读` : t.label}>
                      {t.label}
                      {c > 0 && <span className="rounded-full bg-primary/10 px-1.5 text-[10px] text-primary max-sm:hidden">{c}</span>}
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </Tabs>
            <label className="ml-auto flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              只看未读
              <Switch checked={onlyUnread} onCheckedChange={setOnlyUnread} aria-label="只看未读" />
            </label>
          </div>

          <div className="overflow-hidden rounded-lg border border-border/70 bg-card">
            {failed ? <Button variant="outline" onClick={refresh}>通知加载失败，重试</Button> : filtered.length > 0 ? (
              <div className="divide-y divide-border/40 p-1">
                {filtered.map((n) => (
                  <NotificationItem key={n.id} n={n} onRead={markRead} onRemove={remove} />
                ))}
              </div>
            ) : (
              <EmptyState icon="inbox" title="没有符合条件的通知" />
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <NotificationPrefsPanel />

          {import.meta.env.DEV && (
            <div className="rounded-lg border border-dashed border-border p-4">
              <h3 className="text-base font-bold">演示工具</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                真实后端接入后，通知由服务端推送。这里可以手动模拟一条他人互动。
              </p>
              <label className="mt-3 flex cursor-pointer items-center justify-between gap-3">
                <span className="text-sm">模拟实时互动</span>
                <Switch checked={prefs.demoRealtime} onCheckedChange={(v) => setPref('demoRealtime', v)} aria-label="模拟实时互动" />
              </label>
              <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => simulate()}>
                <BellRing className="size-3.5" />
                模拟一条新通知
              </Button>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
