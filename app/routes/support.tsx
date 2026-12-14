import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'
import { FeedbackForm } from '@/components/common/FeedbackForm'
import { toast } from 'sonner'
import { feedbackPath, siteCategories, ticketCategories, ticketStates, type Ticket, type TicketThread } from '../../shared/contracts/support'
import { apiRequest } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { TimeAgo } from '@/components/common/TimeAgo'
import './support.css'

function Thread({ ticket, refresh }: { ticket: Ticket; refresh: () => void }) {
  const path = `support/${encodeURIComponent(ticket.id)}`
  const [thread, setThread] = useState<TicketThread>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<TicketThread>(path, 'GET', undefined, controller.signal).then(setThread).catch(() => {
      if (!controller.signal.aborted) setError('读取失败，请重新展开')
    })
    return () => controller.abort()
  }, [path, ticket.updatedAt])
  if (!thread) return <p>{error || '正在加载…'}</p>
  return <form className="space-y-3 border-t pt-4" onSubmit={async event => {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    try {
      await apiRequest(path, 'POST', Object.fromEntries(new FormData(form)))
      form.reset()
      refresh()
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : '回复失败') }
    finally { setBusy(false) }
  }}>
    {ticket.origin !== '/' && <Link className="text-primary [overflow-wrap:anywhere]" to={ticket.origin}>{ticket.title || ticket.origin} {ticket.chapterTitle} ↗</Link>}
    {thread.device && <div className="support-device [overflow-wrap:anywhere]">浏览器：{thread.device.browser}<br />屏幕：{thread.device.screen}</div>}
    {thread.messages.map(item => <div key={item.id} className="rounded-xl bg-muted/60 p-3">
      <strong>{item.name}</strong> · <TimeAgo date={item.createdAt} />
      <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.content}</p>
    </div>)}
    {thread.image && [thread.image, ...thread.additionalImages ?? []].map((src, index) => <img key={index} src={src} alt={`反馈截图 ${index + 1}`} className="max-h-[60vh] rounded-xl object-contain" />)}
    <Textarea required name="content" aria-label="回复反馈" placeholder="补充说明或回复…" maxLength={2000} />
    <div className="flex gap-3">
      {ticket.canManage && <select className="rounded-lg border bg-card px-2" name="status" aria-label="处理状态" defaultValue={ticket.status === 'open' ? 'processing' : ticket.status}>
        {Object.entries(ticketStates).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
      <Button disabled={busy} type="submit">回复</Button>
    </div>
  </form>
}

function Records({ canManage }: { canManage: boolean }) {
  const [params, setParams] = useSearchParams()
  const [response, setResponse] = useState<{ query: string; items?: Ticket[] }>()
  const [page, setPage] = useState(1)
  const [version, reload] = useState(0)
  const refresh = () => reload(value => value + 1)
  const active = params.get('ticket')
  const mine = params.get('scope') === 'mine'
  const query = active ? `ticket=${encodeURIComponent(active)}` : `page=${page}${mine ? '&scope=mine' : ''}`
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
    void apiRequest<Ticket[]>(`support?${query}`, 'GET', undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setResponse({ query, items: result })
      if (active || mine || page > 1) records.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    }).catch(() => {
      if (!controller.signal.aborted) setResponse({ query })
    })
    return () => controller.abort()
  }, [active, page, version, mine, query])
  return <>
    <h2 ref={records} className="scroll-mt-24 text-xl font-bold" id="my-feedback">{mine ? '我的反馈' : '反馈与处理记录'}</h2>
    {active && <Button variant="outline" onClick={() => selectTicket()}>返回反馈列表</Button>}
    {mine && canManage && !active && <Button variant="outline" onClick={() => { setPage(1); setParams({}) }}>全部可处理的反馈</Button>}
    {failed ? <Button variant="outline" onClick={refresh}>加载失败，重新读取</Button> : !items && <p role="status">正在读取反馈…</p>}
    {items?.length === 0 && <p className="text-muted-foreground">{active ? '反馈不存在或无权查看' : '暂无反馈'}</p>}
    {items?.filter(item => !active || active === item.id).map(item => <article key={item.id} className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <button className="grid w-full gap-2 text-left" aria-expanded={item.id === active} onClick={() => selectTicket(item.id === active ? undefined : item.id)}>
        <span className="text-primary">{ticketCategories[item.category]} · {ticketStates[item.status]}　<TimeAgo date={item.updatedAt} /></span>
        {item.subject && <strong className="[overflow-wrap:anywhere]">{item.subject}</strong>}
        <span className="truncate">{item.summary}</span>
      </button>
      {item.id === active && <Thread ticket={item} refresh={refresh} />}
    </article>)}
    {!active && <div className="flex gap-2">{page > 1 && <Button variant="outline" onClick={() => setPage(page-1)}>上一页</Button>}{items?.length === 20 && <Button variant="outline" onClick={() => setPage(page+1)}>下一页</Button>}</div>}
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
  return <div className="support-page space-y-6">
    <title>帮助与反馈 · 海风团</title>
    <header>
      <p className="mb-4 text-sm font-semibold tracking-wide text-primary">我们一起让海风团更好用</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold sm:text-[32px]">帮助与反馈</h1>
        <button onClick={showMine} className="min-h-10 cursor-pointer text-sm text-primary underline underline-offset-4">查看我的反馈</button>
      </div>
      <p className="mt-1 text-sm leading-6 sm:text-base">反馈界面、加载和阅读问题，跟进处理结果。</p>
    </header>
    <FeedbackForm key={`${session.version}:${initialCategory}:${origin}`} initialCategory={initialCategory} origin={origin} signedIn={!!user} onSubmitted={id => {
      const next = new URLSearchParams(params)
      next.set('ticket', id)
      next.set('scope', 'mine')
      setParams(next, { preventScrollReset: true })
    }} />
    {user && <Records key={`${user.id}:${mine}`} canManage={user.role === 'author' || user.role === 'admin'} />}
    <aside className="space-y-2 rounded-2xl bg-muted/60 p-5 text-sm leading-relaxed"><h2 className="text-base font-semibold">无法登录或需要账号申诉？</h2>
      <p>请说明用户名、问题和相关时间，请勿发送密码或验证码。</p>
      <a className="break-all text-primary underline" href="mailto:help@support.haifengtuan.com">help@support.haifengtuan.com</a>
    </aside>
  </div>
}
