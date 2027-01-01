import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { apiRequest, getApiToken } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PanelSelect } from '@/components/ui/panel-select'
import { RouteLink as Link } from '@/lib/RouteLink'
import type { Chapter } from '@/types'
import { SubmitButton } from './SubmissionTools'
import { equalArt } from '../../shared/contracts/illustrations'
import type { Illustration } from '../../shared/contracts/reader'

interface Manuscript {
  id: string
  bookId: string
  title: string
  content: string
  illustrations?: Illustration[]
  status: 'draft' | 'scheduled' | 'published' | 'failed'
  scheduledAt: string | null
  chapterId: string | null
  error: string | null
  updatedAt: string
}

const statusLabels = { draft: '待发布', scheduled: '已定时', failed: '发布失败', published: '已发布' }
const statuses = [{ value: '', label: '全部状态' }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))]
const orders = [{ value: 'default', label: '默认顺序' }, { value: 'schedule', label: '定时从早到晚' }]

function scheduleTime(item: Manuscript) {
  return item.status === 'scheduled' && item.scheduledAt ? Date.parse(item.scheduledAt) : Number.MAX_SAFE_INTEGER
}

export function ManuscriptBox({ bookId, title, content, illustrations, disabled, onRestore, onPublished, review }: {
  review: boolean
  bookId: string; title: string; content: string; disabled: boolean
  illustrations: Illustration[]
  onRestore: (title: string, content: string, illustrations: Illustration[]) => void; onPublished: (chapter: Chapter) => void
}) {
  const { ask, confirmation } = useConfirmation()
  const [items, setItems] = useState<Manuscript[]>([])
  const searchField = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [order, setOrder] = useState('default')
  const ordered = useMemo(() => order === 'schedule'
    ? [...items].sort((a, b) => scheduleTime(a) - scheduleTime(b)) : items, [items, order])
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase()
    return new Set(items.filter(item => (!status || item.status === status) && (!term || item.title.toLowerCase().includes(term))))
  }, [items, query, status])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [session] = useState(getApiToken)
  const [schedule, setSchedule] = useState<Record<string, string>>({})
  const [request, setRequest] = useState<{ title: string; content: string; illustrations: Illustration[]; id: string }>()
  const editor = useRef({ title, content, illustrations, onRestore, mounted: false })
  useLayoutEffect(() => {
    editor.current = { title, content, illustrations, onRestore, mounted: true }
    return () => { editor.current.mounted = false }
  }, [title, content, illustrations, onRestore])

  function startNext(savedTitle: string, savedContent: string) {
    const current = editor.current
    if (!current.mounted) return
    if (current.title === savedTitle && current.content === savedContent && equalArt(current.illustrations, illustrations)) current.onRestore('', '', [])
    else toast.warning('存稿已保存；编辑区有新修改，已为你保留')
  }
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<Manuscript[]>(`creator/manuscripts/${encodeURIComponent(bookId)}`, 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted && session === getApiToken()) { setItems(result); setState('ready') } })
      .catch(() => { if (!controller.signal.aborted) setState('error') })
    return () => controller.abort()
  }, [bookId, revision, session])

  async function action(callback: () => Promise<unknown>) {
    if (busy || session !== getApiToken()) return
    setBusy(true)
    try {
      await callback()
      if (session === getApiToken()) { setRevision(value => value + 1); toast.success('存稿箱已更新') }
    } catch (error) { toast.error(error instanceof Error ? error.message : '操作失败，请刷新后重试') }
    finally { setBusy(false) }
  }

  async function storeCurrent(startNew: boolean) {
    const requestId = request?.title === title && request.content === content && equalArt(request.illustrations, illustrations) ? request.id : crypto.randomUUID()
    setRequest({ title, content, illustrations, id: requestId })
    await action(async () => {
      await apiRequest(`creator/manuscripts/${encodeURIComponent(bookId)}`, 'POST', { title, content, illustrations, requestId })
      if (startNew && session === getApiToken()) startNext(title, content)
    })
  }

  return <section aria-label="多章存稿箱" className="rounded-lg border border-border/70 bg-card p-4">
    {confirmation}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-bold">多章存稿箱</h3>
      <Button variant="outline" size="sm" disabled={disabled || busy || !title.trim() || !content.trim()} onClick={() => void storeCurrent(false)}>存入当前章节</Button>
    </div>
    <Button className="mt-2" variant="ghost" size="xs" disabled={disabled || busy || !title.trim() || !content.trim()} onClick={() => void storeCurrent(true)}>存入并开始下一章</Button>
    <p className="mt-2 text-xs text-muted-foreground">每章独立保存；定时按所选本地时间执行，通常在 30 秒内发布。取消后可载入编辑。</p>
    {state === 'loading' ? <p role="status" className="mt-3 text-sm">加载存稿中…</p> : state === 'error' ?
      <Button variant="link" onClick={() => setRevision(value => value + 1)}>存稿加载失败，重试</Button> : !items.length ?
      <p className="mt-3 text-sm text-muted-foreground">暂无存稿，写好后可存入多个章节。</p> :
      <div className="mt-3 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input ref={searchField} type="search" aria-label="搜索存稿标题" placeholder="搜索存稿标题" autoComplete="off"
            spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} />
          <PanelSelect compact label="存稿状态" value={status} onChange={setStatus} items={statuses} />
          <PanelSelect compact label="存稿排序" value={order} onChange={setOrder} items={orders} />
          <div className="flex w-full flex-wrap items-center justify-between gap-1">
            <p role="status" className="text-xs text-muted-foreground tabular-nums">
              {matches.size ? `显示 ${matches.size} / ${items.length} 章` : '没有匹配的存稿'}
            </p>
            <Button size="xs" variant="ghost" disabled={!query && !status && order === 'default'} onClick={() => {
              setQuery('')
              setStatus('')
              setOrder('default')
              searchField.current?.focus()
            }}>重置筛选</Button>
          </div>
        </div>
      {/* 保留每篇存稿的投稿选项和重试编号，筛选只改变可见性。 */}
      {ordered.map(item => <div key={item.id} hidden={!matches.has(item)} className="space-y-2 border-t pt-3">
        <p className="text-sm font-medium wrap-anywhere">{item.title} <span className="font-normal text-muted-foreground">· {statusLabels[item.status]}</span></p>
        {item.scheduledAt && <p className="text-xs text-muted-foreground">{new Date(item.scheduledAt).toLocaleString()}</p>}
        {item.error && <p role="alert" className="text-xs text-destructive">{item.error}</p>}
        {item.status === 'published' ? <Link className="text-sm text-primary" to={`/read/${bookId}/${item.chapterId}`}>阅读已发布章节</Link> : <>
          <div className="flex flex-wrap gap-2">
            <Button size="xs" variant="outline" disabled={disabled || busy || item.status === 'scheduled'} onClick={() => {
              ask({ title: '载入存稿副本？', description: `「${item.title}」将替换编辑区的内容，请先保存当前修改。`, action: '载入副本' }, () => onRestore(item.title, item.content, item.illustrations ?? []))
            }}>载入副本编辑</Button>
            {review ? <SubmitButton bookId={bookId} draft={{ kind: 'chapter', title: item.title, content: item.content, illustrations: item.illustrations }} disabled={disabled || busy} /> :
            <Button size="xs" disabled={disabled || busy} onClick={() => {
              ask({ title: '立即发布章节？', description: `发布后读者将能看到「${item.title}」。`, action: '立即发布' }, () => action(async () => {
                const result = await apiRequest<{ chapter: Chapter; replayed?: boolean }>(`creator/manuscripts/${item.id}/publish`, 'POST')
                if (!result.replayed && session === getApiToken()) onPublished(result.chapter)
              }))
            }}>立即发布</Button>}
            {item.status === 'scheduled' ? <Button size="xs" variant="outline" disabled={busy} onClick={() => void action(() =>
              apiRequest(`creator/manuscripts/${item.id}/schedule`, 'PATCH', { scheduledAt: null, baseVersion: item.updatedAt }))}>取消定时</Button> :
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => {
                ask({ title: '删除存稿？', description: `删除「${item.title}」后无法恢复。`, action: '删除存稿', destructive: true }, () => action(() => apiRequest(`creator/manuscripts/${item.id}`, 'DELETE', { baseVersion: item.updatedAt })))
              }}>删除</Button>}
          </div>
          {!review && item.status !== 'scheduled' && <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1"><Label htmlFor={`schedule-${item.id}`}>发布时间（本地时间）</Label>
              <Input id={`schedule-${item.id}`} type="datetime-local" value={schedule[item.id] ?? ''} onChange={event => setSchedule(previous => ({ ...previous, [item.id]: event.target.value }))} /></div>
            <Button size="sm" variant="outline" disabled={disabled || busy || !schedule[item.id]} onClick={() => {
              const timestamp = new Date(schedule[item.id]).getTime()
              if (!Number.isFinite(timestamp) || timestamp <= Date.now()) return toast.error('请选择未来的发布时间')
              void action(() => apiRequest(`creator/manuscripts/${item.id}/schedule`, 'PATCH', { scheduledAt: new Date(timestamp).toISOString(), baseVersion: item.updatedAt }))
            }}>设为定时发布</Button>
          </div>}
        </>}
      </div>)}</div>}
    <Button className="mt-3" size="xs" variant="ghost" disabled={busy} onClick={() => setRevision(value => value + 1)}>刷新存稿状态</Button>
  </section>
}
