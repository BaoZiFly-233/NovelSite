import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'
import { FeedbackForm } from '@/components/common/FeedbackForm'
import { PageHeading } from '@/components/common/PageHeading'
import { ImageZoom } from '@/components/common/ImageZoom'
import { MaterialButton } from '@/components/ui/material-button'
import { toast } from 'sonner'
import { canWork } from '../../shared/contracts/staff'
import { deliveryStates, feedbackPath, siteCategories, supportQueues, ticketCategories, ticketStates, type SupportInbox, type Ticket, type TicketAgent, type TicketThread } from '../../shared/contracts/support'
import { ApiError, apiRequest } from '@/lib/api'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { TimeAgo } from '@/components/common/TimeAgo'
import './support.css'

function Assignment({ ticket, agents, refresh }: { ticket: Ticket; agents: TicketAgent[]; refresh: () => void }) {
  const user = useCurrentUser()!
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState(ticket.assignee ?? user.id)
  const canTransfer = user.role === 'admin' || ticket.assignee === user.id
  const assign = async (assignee: string | null) => {
    setBusy(true)
    try {
      await apiRequest(`support/${encodeURIComponent(ticket.id)}/assignment`, 'PATCH', { assignee, previous: ticket.assignee, updatedAt: ticket.updatedAt })
      toast.success(assignee === user.id ? '已领取' : assignee ? '已转交' : '已放回未分配队列')
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : '分配失败') }
    finally { setBusy(false); refresh() }
  }
  return <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-muted/60 p-3">
    <span className="mr-auto">负责人：{agents.find(agent => agent.id === ticket.assignee)?.name || '未分配'}</span>
    {!ticket.assignee && <Button disabled={busy} onClick={() => void assign(user.id)}>领取</Button>}
    {canTransfer && <>
      <select className="h-10 max-w-48 rounded-xl border bg-card px-3" aria-label="选择负责人" value={target} onChange={event => setTarget(event.target.value)}>
        {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}{agent.id === user.id ? '（我）' : ''}</option>)}
      </select>
      <Button variant="outline" disabled={busy || target === ticket.assignee || (!ticket.assignee && target === user.id)} onClick={() => void assign(target)}>转交</Button>
      {ticket.assignee && <Button variant="ghost" disabled={busy} onClick={() => void assign(null)}>释放</Button>}
    </>}
  </div>
}

function Thread({ ticket, refresh, inbox }: { ticket: Ticket; refresh: () => void; inbox: boolean }) {
  const path = `support/${encodeURIComponent(ticket.id)}`
  const [thread, setThread] = useState<TicketThread>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, reload] = useState(0)
  const request = useRef<{ key: string; id: string } | null>(null)
  const retry = async (id: number) => {
    setBusy(true)
    try {
      const result = await apiRequest<{ delivery: keyof typeof deliveryStates }>(`${path}/mail/${id}`, 'POST')
      toast(deliveryStates[result.delivery])
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : '重试失败') }
    finally { setBusy(false); reload(value => value + 1) }
  }
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<TicketThread>(path, 'GET', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) { setThread(result); setError('') }
    }).catch(() => {
      if (!controller.signal.aborted) setError('读取失败，请重新展开')
    })
    return () => controller.abort()
  }, [path, ticket.updatedAt, version])
  if (!thread || error) return <p>{error || '正在加载…'}</p>
  return <form className="space-y-3 border-t pt-4" onSubmit={async event => {
    event.preventDefault()
    if (busy || (inbox && !ticket.canManage)) return
    const form = event.currentTarget
    setBusy(true)
    try {
      const data = new FormData(form)
      const body = { ...Object.fromEntries(data), email: data.has('email'), updatedAt: ticket.updatedAt }
      const key = JSON.stringify(body)
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() }
      const result = await apiRequest<{ delivery?: keyof typeof deliveryStates }>(path, 'POST', { ...body, requestId: request.current.id })
      request.current = null
      toast(result.delivery ? '站内已回复 · ' + deliveryStates[result.delivery] : '回复已发送')
      form.reset()
      refresh()
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '回复失败')
      if (reason instanceof ApiError && reason.code === 'TICKET_CHANGED') refresh()
    }
    finally { setBusy(false) }
  }}>
    {ticket.origin !== '/' && <Link className="text-primary [overflow-wrap:anywhere]" to={ticket.origin}>{ticket.title || ticket.origin} {ticket.chapterTitle} ↗</Link>}
    {thread.device && <div className="support-device [overflow-wrap:anywhere]">浏览器：{thread.device.browser}<br />屏幕：{thread.device.screen}</div>}
    {thread.messages.map(item => <div key={item.id} className="rounded-xl bg-muted/60 p-3">
      <strong>{item.name}</strong> · <TimeAgo date={item.createdAt} />
      <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.content}</p>
      {inbox && item.delivery && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{deliveryStates[item.delivery]}</span>
        {item.canRetry && ticket.canManage && <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => void retry(item.id)}>重试邮件</Button>}
      </div>}
    </div>)}
    {thread.image && <div className="flex flex-wrap gap-3">{[thread.image, ...thread.additionalImages ?? []].map((src, index) => <ImageZoom key={index} label={`缩放反馈截图 ${index + 1}`}><img src={src} alt={`反馈截图 ${index + 1}`} className="size-28 rounded-xl bg-muted object-contain" /></ImageZoom>)}</div>}
    {inbox && !ticket.canManage ? <p className="text-muted-foreground">其他客服正在跟进，转交给你后即可处理。</p> : <>
    <Textarea required name="content" aria-label="回复反馈" placeholder="补充说明或回复…" maxLength={2000} />
    <div className="flex flex-wrap items-center gap-3">
      {ticket.canManage && <select key={ticket.status} className="h-10 rounded-xl border bg-card px-3" name="status" aria-label="处理状态" defaultValue={ticket.status === 'open' ? 'processing' : ticket.status}>
        {Object.entries(ticketStates).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
      {inbox && thread.canEmail && <label className="flex items-center gap-2"><input type="checkbox" name="email" />同时发送到已验证邮箱</label>}
      <Button className="ml-auto" disabled={busy} type="submit">{busy ? '正在处理…' : '回复'}</Button>
    </div></>}
  </form>
}

function Records({ canManage, inbox = false }: { canManage: boolean; inbox?: boolean }) {
  const [params, setParams] = useSearchParams()
  const [response, setResponse] = useState<{ query: string; items?: Ticket[]; agents?: TicketAgent[]; hasMore?: boolean }>()
  const [queue, setQueue] = useState('active')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [version, reload] = useState(0)
  const refresh = () => reload(value => value + 1)
  const active = params.get('ticket')
  const mine = params.get('scope') === 'mine'
  const query = active ? `ticket=${encodeURIComponent(active)}${mine ? '&scope=mine' : ''}` : inbox
    ? new URLSearchParams({ queue, status, q: search, page: String(page) }).toString()
    : `page=${page}${mine ? '&scope=mine' : ''}`
  const items = response?.query === query ? response.items : undefined
  const failed = response?.query === query && !items
  const records = useRef<HTMLHeadingElement>(null)
  function selectTicket(id?: string) {
    const next = new URLSearchParams(params)
    if (id) next.set('ticket', id)
    else next.delete('ticket')
    setParams(next, { preventScrollReset: true })
  }
  useEffect(() => {
    const controller = new AbortController()
    const path = inbox ? 'support/inbox?' : 'support?'
    void apiRequest<Ticket[] | SupportInbox>(path + query, 'GET', undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setResponse(Array.isArray(result) ? { query, items: result, hasMore: result.length === 20 } : { query, ...result })
      if (active || mine || page > 1) records.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    }).catch(() => {
      if (!controller.signal.aborted) setResponse({ query })
    })
    return () => controller.abort()
  }, [active, page, version, mine, query, inbox])
  return <>
    <h2 ref={records} className="scroll-mt-24 text-xl font-bold" id="my-feedback">{inbox ? '处理队列' : mine ? '我的反馈' : '反馈与处理记录'}</h2>
    {inbox && !active && <div className="space-y-3">
      <Tabs value={queue} onValueChange={value => { setQueue(String(value)); setStatus(''); setPage(1) }}>
        <TabsList aria-label="处理队列" className="justify-start">
          {Object.entries(supportQueues).map(([key, label]) => <TabsTrigger key={key} value={key}>{label}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <form className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault()
        setPage(1)
        setSearch(String(new FormData(event.currentTarget).get('q') ?? '').trim())
        refresh()
      }}>
        <div className="min-w-44 flex-1"><Input type="search" name="q" defaultValue={search} maxLength={80} aria-label="搜索反馈" placeholder="工单号、标题、书名或回复内容" /></div>
        <select className="h-10 rounded-xl border bg-card px-3 text-sm" aria-label="筛选处理状态" value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}>
          <option value="">{queue === 'all' ? '所有状态' : '未结束'}</option>
          {Object.entries(ticketStates).filter(([key]) => queue === 'all' || !['closed','resolved'].includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <Button type="submit">查询</Button>
      </form>
    </div>}
    {active && <Button variant="outline" onClick={() => selectTicket()}>返回反馈列表</Button>}
    {mine && canManage && !active && <Button variant="outline" onClick={() => { setPage(1); setParams({}) }}>全部可处理的反馈</Button>}
    {failed ? <Button variant="outline" onClick={refresh}>加载失败，重新读取</Button> : !items && <p role="status">正在读取反馈…</p>}
    {items?.length === 0 && <p className="text-muted-foreground">{active ? '反馈不存在或无权查看' : '暂无反馈'}</p>}
    {items?.filter(item => !active || active === item.id).map(item => <article key={item.id} className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <button className="grid w-full gap-2 text-left" aria-expanded={item.id === active} onClick={() => selectTicket(item.id === active ? undefined : item.id)}>
        <span className="text-primary">{ticketCategories[item.category]} · {ticketStates[item.status]}　<TimeAgo date={item.updatedAt} />{inbox && <span className="ml-2 text-muted-foreground">{response?.agents?.find(agent => agent.id === item.assignee)?.name || '未分配'}</span>}</span>
        {item.subject && <strong className="[overflow-wrap:anywhere]">{item.subject}</strong>}
        <span className="truncate">{item.summary}</span>
      </button>
      {inbox && item.id === active && <Assignment key={item.assignee} ticket={item} agents={response?.agents ?? []} refresh={refresh} />}
      {item.id === active && <Thread inbox={inbox} ticket={item} refresh={refresh} />}
    </article>)}
    {!active && <div className="flex gap-2">{page > 1 && <Button variant="outline" onClick={() => setPage(page-1)}>上一页</Button>}{items && response?.hasMore && <Button variant="outline" onClick={() => setPage(page+1)}>下一页</Button>}</div>}
  </>
}

export default function Support() {
  const user = useCurrentUser()
  const [params, setParams] = useSearchParams()
  const category = params.get('category') ?? ''
  const initialCategory = category === 'chapter' || Object.hasOwn(siteCategories, category) ? category : 'interface'
  const origin = feedbackPath(params.get('from')) || '/'
  const [session, setSession] = useState({ owner: user?.id, version: 0 })
  if (session.owner !== user?.id) setSession({ owner: user?.id, version: session.version + (session.owner ? 1 : 0) })
  const mine = params.get('scope') === 'mine'
  const showMine = () => {
    if (!user) return useUIStore.getState().setAuthOpen(true)
    if (mine && !params.has('ticket')) return document.getElementById('my-feedback')?.scrollIntoView()
    const next = new URLSearchParams(params)
    next.delete('ticket')
    next.set('scope', 'mine')
    setParams(next, { preventScrollReset: true })
  }
  if (user && canWork(user, 'support') && params.get('scope') === 'inbox') return <div className="support-page space-y-5">
    <title>客服收件箱 · 海风团</title>
    <PageHeading artwork="support" title="客服收件箱" description="领取反馈、联系读者，跟进处理结果。">
      <Button asChild variant="outline"><Link to="/support">帮助与反馈</Link></Button>
    </PageHeading>
    <Records key={user.id} canManage inbox />
  </div>
  return <div className="support-page space-y-6">
    <title>帮助与反馈 · 海风团</title>
    <PageHeading artwork="support" title="帮助与反馈" description="反馈界面、加载和阅读问题，跟进处理结果。">
      <MaterialButton className="breeze-m3" onClick={showMine}>查看我的反馈</MaterialButton>
      {canWork(user, 'support') && <Button asChild variant="outline"><Link to="/support?scope=inbox">客服收件箱</Link></Button>}
    </PageHeading>
    <FeedbackForm key={`${session.version}:${initialCategory}:${origin}`} initialCategory={initialCategory} origin={origin} signedIn={!!user} onSubmitted={id => {
      const next = new URLSearchParams(params)
      next.set('ticket', id)
      next.set('scope', 'mine')
      setParams(next, { preventScrollReset: true })
    }} />
    {user && <Records key={`${user.id}:${mine}`} canManage={user.role === 'author' || canWork(user, 'support')} />}
    <aside className="space-y-2 rounded-2xl bg-muted/60 p-5 text-sm leading-relaxed"><h2 className="text-base font-semibold">无法登录或需要账号申诉？</h2>
      <p>请说明用户名、问题和相关时间，请勿发送密码或验证码。</p>
      <a className="break-all text-primary underline" href="mailto:help@support.haifengtuan.com">help@support.haifengtuan.com</a>
    </aside>
  </div>
}
