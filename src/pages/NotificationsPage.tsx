import { CheckCheck, Ellipsis, ListChecks, MailOpen, RefreshCw, Search, Settings2, Trash2, X } from 'lucide-react'
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { NotificationItem } from '@/components/notification/NotificationItem'
import { useInbox } from '@/components/notification/use-inbox'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMediaQuery } from '@/hooks/use-media-query'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens, standardEase } from '@/motion/tokens'
import { NOTIFICATION_META } from '@/services/notification.service'
import { useCurrentUser } from '@/services/user.service'
import type { Notification } from '@/types'
import { noticeGroups, noticeSearchLimit, type NoticeFilter } from '../../shared/contracts/notifications'
import './notifications.css'

const Preferences = lazy(() => import('@/components/notification/NotificationPrefsPanel').then(module => ({ default: module.NotificationPrefsPanel })))
const categories = [
  ['all', '全部'], ['interaction', '互动'], ['update', '更新'], ['creation', '创作'],
  ['review', '审核'], ['support', '客服'], ['service', '系统'],
] as const satisfies readonly [NoticeFilter, string][]
type Category = typeof categories[number][0]
type InboxState = ReturnType<typeof useInbox>

function NotificationSettings() {
  const wide = useMediaQuery('(min-width: 48rem)')
  return <Sheet>
    <SheetTrigger asChild><Button className="notice-settings" variant="ghost" size="icon-lg" aria-label="通知设置" title="通知设置"><Settings2 /></Button></SheetTrigger>
    <SheetContent side={wide ? 'right' : 'bottom'} closeProps={{ 'aria-label': '关闭通知设置' }} className="notice-sheet breeze-m3">
      <SheetHeader>
        <SheetTitle>通知设置</SheetTitle>
        <SheetDescription>管理实时提醒、免打扰和已读清理。</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-6">
        <Suspense fallback={<p role="status" data-loading-placeholder="">正在打开设置…</p>}><Preferences /></Suspense>
      </div>
    </SheetContent>
  </Sheet>
}

function grouped(items: Notification[]) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const groups = new Map<string, Notification[]>()
  for (const item of items) {
    const date = new Date(item.createdAt)
    const label = date >= today ? '今天' : date >= yesterday ? '昨天' : '更早'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(item)
  }
  return [...groups]
}

function SelectionBar({ inbox }: { inbox: InboxState }) {
  const { count, disabled, data, pageChecked, toggle, batch } = inbox
  const pageItems = data?.items ?? []
  return <fieldset disabled={disabled} className="notice-selection">
    <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" disabled={!pageItems.length} checked={pageChecked}
      ref={node => { if (node) node.indeterminate = !pageChecked && pageItems.some(item => inbox.checked(item.id)) }}
      onChange={event => toggle(pageItems.map(item => item.id), event.target.checked)} />本页全选</label>
    {!!data?.total && !inbox.all && <Button size="sm" variant="ghost" onClick={inbox.selectAll}>跨页全选 {data.total} 条</Button>}
    <span role="status" className="mr-auto tabular-nums">已选 {count} 条</span>
    <Button size="sm" disabled={!count} onClick={() => batch('read')}><CheckCheck />已读</Button>
    <Button size="sm" variant="outline" disabled={!count} onClick={() => batch('unread')}><MailOpen />标为未读</Button>
    <Button size="sm" variant="ghost" className="text-destructive" disabled={!count} onClick={() => batch('delete')}><Trash2 />删除</Button>
  </fieldset>
}

function NoticeSearch({ inbox }: { inbox: InboxState }) {
  const field = useRef<HTMLInputElement>(null)
  function clear() {
    inbox.search('', false)
    field.current?.focus()
  }
  return <div role="search" aria-label="检索通知" className="notice-search">
    <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input ref={field} type="search" aria-label="搜索通知" placeholder="搜索标题或内容" value={inbox.input}
      maxLength={noticeSearchLimit} disabled={inbox.busy} autoComplete="off" spellCheck={false}
      onCompositionStart={event => inbox.search(event.currentTarget.value, true)}
      onCompositionEnd={event => inbox.search(event.currentTarget.value, false)}
      onChange={event => inbox.search(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.key === 'Escape' && inbox.input && !inbox.composing && !event.nativeEvent.isComposing) {
          event.preventDefault()
          clear()
        }
      }}
      className="h-10 rounded-full [&>input]:h-full [&>input]:px-10 [&>input]:text-sm [&>input::-webkit-search-cancel-button]:hidden" />
    {inbox.input && <Button variant="ghost" size="icon-sm" className="absolute top-1/2 right-1.5 -translate-y-1/2"
      disabled={inbox.busy} aria-label="清空搜索" onClick={clear}><X /></Button>}
  </div>
}

function MessageList({ inbox, category }: { inbox: InboxState; category: Category }) {
  const { data, loading, disabled, selecting, error } = inbox
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef<{ order: number; key: string; rows: Map<string, number> } | null>(null)
  const order = categories.findIndex(([value]) => value === category)
  const key = [inbox.filter, inbox.unread, inbox.page, inbox.input.trim()].join(':')
  useLayoutEffect(() => {
    const list = root.current
    if (!list || loading || !data || error) return
    const before = previous.current
    const rows = new Map<string, number>()
    const nodes = list.querySelectorAll<HTMLElement>('[data-notice-id]')
    for (const node of nodes) rows.set(node.dataset.noticeId!, node.offsetTop)
    previous.current = { order, key, rows }
    if (!before || document.documentElement.dataset.motion !== 'full') return
    const options = { duration: motionTokens.duration.enter * 1000, easing: standardEase }
    if (before.key !== key) {
      const distance = Math.sign(order - before.order) * 16
      animateOwned(list, 'filter', [{ opacity: .45, transform: 'translateX(' + distance + 'px)' }, { opacity: 1, transform: 'none' }], options)
    } else if ([...before.rows.keys()].some(id => !rows.has(id))) {
      for (const node of nodes) {
        const id = node.dataset.noticeId!
        const start = before.rows.get(id)
        if (start !== undefined && start !== rows.get(id)) animateOwned(node, 'reflow', [
          { transform: 'translateY(' + (start - rows.get(id)!) + 'px)' }, { transform: 'none' },
        ], options)
      }
    }
    return () => {
      stopMotion(list, 'filter')
      for (const node of nodes) stopMotion(node, 'reflow')
    }
  }, [data, key, order, loading, error])
  return <div className="notice-results" aria-busy={loading} data-refreshing={loading && !!data || undefined}>
    {error ? <div className="flex items-center justify-center gap-3 py-10" role="alert">{error}<Button onClick={inbox.retry}>重试</Button></div> :
      <div ref={root} className="notice-groups" inert={loading}>
        {data && (data.items.length ? grouped(data.items).map(([label, items]) => <section key={label} aria-label={label}>
          <h2>{label}</h2>
          <div className="grid gap-0.5">{items.map(item => <NotificationItem key={item.id} n={item} disabled={disabled}
            selected={selecting ? inbox.checked(item.id) : undefined}
            onSelect={selecting ? () => inbox.toggle([item.id], !inbox.checked(item.id)) : undefined}
            onRead={inbox.read} />)}</div>
        </section>) : inbox.searching
          ? <EmptyState icon="search" title="没有匹配的通知" description="换个关键词，或调整分类和未读筛选。" />
          : <EmptyState icon="inbox" title={inbox.unread ? '没有未读通知' : '暂无通知'} />)}
      </div>}
    {loading && !data && <div className="notice-placeholder" data-loading-placeholder="" role="status"><span className="sr-only">加载中…</span><i /><i /><i /></div>}
  </div>
}

function Inbox() {
  const inbox = useInbox()
  const heading = useRef<HTMLDivElement>(null)
  const summary = useRef<HTMLParagraphElement>(null)
  function showTop() {
    summary.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'start', behavior: document.documentElement.dataset.motion === 'full' ? 'smooth' : 'instant' })
  }
  const [category, setCategory] = useState<Category>('all')
  const { filter, selecting, disabled, busy, data, page, pages, counts, searching } = inbox
  const children = category === 'interaction' || category === 'service' ? noticeGroups[category] : []
  return <div ref={heading} className="notice-center breeze-m3">
    {inbox.confirmation}
    <PageHeading title="通知中心" artwork="notifications" description={inbox.totalUnread ? '共 ' + inbox.totalUnread + ' 条未读' : '没有未读消息'}>
      <Button size="sm" disabled={disabled || selecting || !data?.total || !counts[filter]} onClick={() => inbox.batch('read', true)}>
        <CheckCheck />{searching ? '匹配项已读' : filter === 'all' ? '全部已读' : '此类已读'}
      </Button>
      <NotificationSettings />
    </PageHeading>
    <Tabs value={category} onValueChange={value => { setCategory(value as Category); inbox.choose(value as Category) }}>
      <TabsList aria-label="通知分类" className="w-full justify-start">
        {categories.map(([value, label]) => <TabsTrigger key={value} disabled={busy} value={value}>
          {label}{!!counts[value] && <span className="notice-count">{counts[value] > 99 ? '99+' : counts[value]}</span>}
        </TabsTrigger>)}
      </TabsList>
    </Tabs>
    {children.length > 0 && <div role="group" aria-label="细分通知" className="notice-subtypes no-scrollbar">
      {[category, ...children].map(value => <Button size="sm" disabled={busy} key={value} aria-pressed={filter === value} variant={filter === value ? 'secondary' : 'ghost'}
        onClick={() => inbox.choose(value)}>{value === category ? '全部' : NOTIFICATION_META[value as keyof typeof NOTIFICATION_META].label}</Button>)}
    </div>}
    <div className="notice-tools">
      <div className="notice-query">
        <NoticeSearch inbox={inbox} />
        <p role="status" tabIndex={-1} ref={summary} className="rounded-sm text-muted-foreground tabular-nums focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
          {inbox.composing ? '输入中…' : inbox.loading ? '加载中…' : !inbox.error && data && `${searching ? '找到' : '共'} ${data.total} 条通知`}
        </p>
      </div>
      <label className="mr-auto flex items-center gap-2">只看未读<Switch aria-label="只看未读" disabled={busy} checked={inbox.unread} onCheckedChange={inbox.showUnread} /></label>
      <Button size="sm" variant={selecting ? 'secondary' : 'ghost'} disabled={busy || (!selecting && (disabled || !data?.items.length))} onClick={inbox.select}>
        {selecting ? <><X />取消选择</> : <><ListChecks />选择</>}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="更多通知操作" disabled={busy || selecting}><Ellipsis /></Button>} />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={inbox.reset}><RefreshCw />刷新通知</DropdownMenuItem>
          {!searching && <DropdownMenuItem disabled={disabled} onClick={inbox.clearRead}><Trash2 />清除已读</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {selecting && <SelectionBar inbox={inbox} />}
    {inbox.incoming && !selecting && <div className="notice-arrival" role="status"><Button size="sm" disabled={busy} onClick={() => { inbox.reset(); showTop() }}>有新通知，点击查看</Button></div>}
    <MessageList inbox={inbox} category={category} />
    {pages > 1 && <nav className="notice-pages" aria-label="通知分页">
      <Button size="sm" variant="outline" disabled={disabled || page === 1} onClick={() => { inbox.setPage(page - 1); showTop() }}>上一页</Button>
      <span>{page} / {pages}</span>
      <Button size="sm" variant="outline" disabled={disabled || page >= pages} onClick={() => { inbox.setPage(page + 1); showTop() }}>下一页</Button>
    </nav>}
  </div>
}

export default function NotificationsPage() {
  const user = useCurrentUser()
  return user ? <Inbox key={user.id} /> : <EmptyState icon="inbox" title="登录后查看通知" />
}
