import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Send } from 'lucide-react'
import { apiRequest, assetUrl } from '@/lib/api'
import { RouteLink } from '@/lib/RouteLink'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { submissionKinds, submissionStates, type EditorialList, type ReleaseMode, type RevisionContent, type Submission, type SubmissionKind } from '../../shared/contracts/editorial'
import type { Book } from '@/types'
import { IllustrationEditor } from './IllustrationEditor'
import { IllustratedText } from '@/components/book/IllustratedText'
import { moveArt } from '../../shared/contracts/illustrations'

const message = (reason: unknown) => reason instanceof Error ? reason.message : '操作未确认，请先核对投稿进度'
const releases = { immediate: '通过后立即发布', hold: '通过后保留为存稿', schedule: '通过后定时发布' }
interface SubmissionInput {
  kind: SubmissionKind
  title?: string
  content?: string
  pages?: string[]
  illustrations?: RevisionContent['illustrations']
  chapterId?: string
  baseVersion?: string
}

export function SubmitButton({ bookId, draft, disabled, onSuccess }: {
  bookId: string; draft: SubmissionInput; disabled?: boolean; onSuccess?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<ReleaseMode>('immediate')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<{ payload: string; id: string } | null>(null)
  const chapter = draft.kind === 'chapter' || draft.kind === 'revise'
  const label = chapter ? '提交审核' : '提交申请'

  async function send() {
    if (busy || disabled) return
    const time = Date.parse(date)
    if (mode === 'schedule' && (!Number.isFinite(time) || time <= Date.now())) return setError('请选择未来的发布时间')
    const body = { ...draft, mode, scheduledAt: mode === 'schedule' ? new Date(time).toISOString() : undefined }
    const payload = JSON.stringify([bookId, body])
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() }
    setBusy(true)
    setError('')
    try {
      const result = await apiRequest<Submission>(`creator/books/${encodeURIComponent(bookId)}/submissions`, 'POST', { ...body, requestId: request.current.id })
      if (!result?.id || result.bookId !== bookId) throw new Error('未收到投稿确认，请核对投稿进度')
      toast.success(`${result.title} · ${submissionStates[result.status]}`, { description: '可在创作中心的投稿记录查看进度。' })
      request.current = null
      setOpen(false)
      onSuccess?.()
    } catch (reason) { setError(message(reason)) }
    finally { setBusy(false) }
  }

  return <>
    <Button size="sm" disabled={disabled || busy} onClick={() => { setError(''); setOpen(true) }}><Send />{label}</Button>
    <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{draft.title || submissionKinds[draft.kind]}</DialogTitle>
          <DialogDescription>{chapter ? '本次提交会保留当前稿件。后续编辑草稿不会改变待审内容。' : '初审和复审通过后，将更新作品状态。'}</DialogDescription>
        </DialogHeader>
        {chapter && <fieldset data-reveal-list="option" disabled={busy} className="space-y-3 text-sm">
          <legend className="mb-3 font-medium">发布时间</legend>
          {Object.entries(releases).map(([value, text]) => <label key={value} className="flex items-center gap-2">
            <input className="size-4 accent-primary" type="radio" name="release" checked={mode === value} onChange={() => setMode(value as ReleaseMode)} />{text}
          </label>)}
          {mode === 'schedule' && <><Input type="datetime-local" aria-label="定时发布时间" value={date} onChange={event => setDate(event.target.value)} />
            <p className="text-xs text-muted-foreground">使用本地时间。若复审晚于计划时间，将在复审通过时发布。</p></>}
        </fieldset>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
          <Button disabled={busy || disabled} onClick={() => void send()}>{busy ? '正在提交…' : '确认' + label}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}

export function SubmissionPanel({ book, books, onBookChange }: { book: Book; books: Book[]; onBookChange: (id: string) => void }) {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [response, setResponse] = useState<{ revision: number; data: EditorialList<Submission> }>()
  const result = response?.data
  const refreshing = !!result && response?.revision !== revision
  const [error, setError] = useState('')
  const [kind, setKind] = useState<SubmissionKind>('unlist')
  const [reason, setReason] = useState('')
  const refresh = () => { setRevision(count => count + 1); setError('') }
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<EditorialList<Submission>>(`creator/books/${encodeURIComponent(book.id)}/submissions?page=${page}`, 'GET', undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResponse({ revision, data }) })
      .catch(reason => { if (!controller.signal.aborted) setError(message(reason)) })
    return () => controller.abort()
  }, [book.id, page, revision])
  return <section className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
    <div className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <select className="h-10 min-w-0 rounded-xl border bg-background px-3" aria-label="查看作品投稿" value={book.id} onChange={event => onBookChange(event.target.value)}>
          {books.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select><Button variant="outline" onClick={refresh}>刷新进度</Button>
      </div>
      {error ? <p role="alert" className="text-destructive">{error}</p> : !result ? <p data-loading-placeholder="" role="status">正在读取投稿…</p>
        : !result.items.length ? <p className="rounded-3xl bg-muted/60 p-8 text-center text-muted-foreground">本书暂无投稿记录</p>
          : <div className="space-y-4" aria-busy={refreshing} inert={refreshing} data-refreshing={refreshing || undefined}>{result.items.map(item => <RecordCard key={item.id} item={item} refresh={refresh} />)}</div>}
      {(page > 1 || result?.more) && <div className="flex gap-2">
        <Button disabled={refreshing || page === 1} onClick={() => { setPage(page - 1); refresh() }}>上一页</Button>
        <Button disabled={refreshing || !result?.more} onClick={() => { setPage(page + 1); refresh() }}>下一页</Button>
      </div>}
    </div>
    <aside className="space-y-3 rounded-3xl bg-muted/50 p-5">
      <h3 className="font-semibold">作品状态申请</h3>
      <select className="h-10 w-full rounded-xl border bg-background px-3 text-sm" aria-label="申请类型" value={kind} onChange={event => setKind(event.target.value as SubmissionKind)}>
        {Object.entries(submissionKinds).filter(([key]) => !['chapter', 'revise', 'outline'].includes(key)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      <Textarea aria-label="申请原因" placeholder="请填写申请原因" value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
      <SubmitButton bookId={book.id} draft={{ kind, content: reason }} disabled={!reason.trim()} onSuccess={() => { setReason(''); setPage(1); refresh() }} />
    </aside>
  </section>
}

function RecordCard({ item, refresh }: { item: Submission; refresh: () => void }) {
  const [detail, setDetail] = useState<RevisionContent & { baseVersion?: string }>()
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const { ask, confirmation } = useConfirmation()
  const path = 'creator/submissions/' + item.id
  const ready = ['approved','scheduled','failed'].includes(item.status)
  const pending = ['initial','final'].includes(item.status)
  const returned = ['returned','withdrawn'].includes(item.status)
  const [uploading, setUploading] = useState(false)
  const canEdit = returned && detail && !detail.pages.length && ['chapter','revise'].includes(item.kind)

  async function operate(action: string, scheduledAt?: string | null) {
    if (busy) return
    setBusy(true)
    try {
      if (action === 'read') {
        const snapshot = await apiRequest<RevisionContent & { baseVersion?: string }>(path)
        setDetail(snapshot)
        return
      }
      const result = await apiRequest<Submission>(path, 'PATCH', { action, version: item.version, scheduledAt })
      if (result.id !== item.id) throw new Error('稿件状态未确认，请刷新记录')
      toast.success(submissionStates[result.status])
      refresh()
    } catch (reason) { toast.error(message(reason)) }
    finally { setBusy(false) }
  }
  return <article data-reveal="row" className="space-y-3 rounded-3xl border bg-card p-5">
    {confirmation}
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h3 className="break-words font-semibold">{item.title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{submissionKinds[item.kind]} · {new Date(item.createdAt).toLocaleString()}</p>
      </div>
      <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">{submissionStates[item.status]}</span>
    </header>
    {item.note && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted p-3 text-sm">审核意见 · {item.note}</p>}
    {item.scheduledAt && (pending || item.status === 'scheduled') && <p className="text-sm">计划发布于 {new Date(item.scheduledAt).toLocaleString()}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {item.publishedChapterId && <RouteLink className="text-sm text-primary underline" to={`/read/${item.bookId}/${item.publishedChapterId}`}>查看已发布章节</RouteLink>}
      <Button variant="outline" size="sm" disabled={busy || uploading} onClick={() => detail ? setDetail(undefined) : void operate('read')}>{detail ? '收起' : '查看提交内容'}</Button>
      {(ready || pending) && <Button variant="ghost" size="sm" disabled={busy} onClick={() => ask({ title: '撤回稿件？', description: '撤回后保留投稿记录，发布计划也会取消。', action: '撤回' }, () => operate('withdraw'))}>撤回</Button>}
      {ready && <Button size="sm" disabled={busy} onClick={() => ask({ title: '立即发布？', description: '审核通过的版本将公开给读者。', action: '确认发布' }, () => operate('publish'))}>立即发布</Button>}
    </div>
    {ready && <div className="flex flex-wrap items-center gap-2">
      <Input className="max-w-60" type="datetime-local" aria-label="调整发布时间" value={date} onChange={event => setDate(event.target.value)} />
      <Button variant="outline" size="sm" disabled={busy || !Number.isFinite(Date.parse(date))} onClick={() => void operate('schedule', new Date(date).toISOString())}>设置定时</Button>
      {item.status === 'scheduled' && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void operate('schedule', null)}>取消定时</Button>}
    </div>}
    {detail && (canEdit ? <div className="space-y-3">
      <p className="text-xs text-muted-foreground">可在副本上修改后重新提交。关闭前请保存修改。</p>
      <Input aria-label="重新提交的标题" value={detail.title} maxLength={80} onChange={event => setDetail({ ...detail, title: event.target.value })} />
      <Textarea rows={10} aria-label="重新提交的正文" value={detail.content} onChange={event => setDetail({ ...detail, content: event.target.value, illustrations: moveArt(detail.illustrations ?? [], detail.content, event.target.value) })} />
      <IllustrationEditor content={detail.content} illustrations={detail.illustrations} onChange={illustrations => setDetail({ ...detail, illustrations })} onBusy={setUploading} />
      <SubmitButton bookId={item.bookId} draft={{ kind: item.kind, chapterId: item.chapterId ?? undefined, title: detail.title, content: detail.content, illustrations: detail.illustrations, baseVersion: detail.baseVersion }}
        disabled={uploading || !detail.title.trim() || !detail.content.trim()} onSuccess={refresh} />
    </div> : <div className="max-h-96 space-y-2 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-7"><IllustratedText {...detail} />
      {detail.pages.map((url, index) => <img key={index} alt={`第 ${index + 1} 页`} src={assetUrl(url)} loading="lazy" />)}
    </div>)}
  </article>
}
