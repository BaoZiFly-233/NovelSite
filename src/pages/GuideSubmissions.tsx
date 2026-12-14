import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { guideRoutes, type GuideSubmission, type PendingGuide, type ReadingGuide } from '../../shared/contracts/guide'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest } from '@/lib/api'
import type { Book } from '@/types'

const empty: ReadingGuide = { route: guideRoutes[0], source: '原创', count: 2, pace: '', relations: '', cast: [] }

export function GuideEditor({ book }: { book: Book }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <Button size="xs" variant="outline" onClick={() => setOpen(true)}>收录资料</Button>
    <DialogContent className="max-h-[86dvh] overflow-y-auto sm:max-w-xl">
      <DialogTitle>收录资料 · {book.title}</DialogTitle>
      <DialogDescription>请先阅读<a href="/standards" target="_blank" rel="noreferrer" className="text-primary underline">《收录公约》</a>。新版导引核查通过前，读者仍可查看上次通过的资料。</DialogDescription>
      {open && <GuideForm book={book} close={() => setOpen(false)} />}
    </DialogContent>
  </Dialog>
}

function GuideForm({ book, close }: { book: Book; close: () => void }) {
  const path = `creator/books/${encodeURIComponent(book.id)}/guide`
  const [guide, setGuide] = useState<ReadingGuide>()
  const [submission, setSubmission] = useState<GuideSubmission | null>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<GuideSubmission | null>(path, 'GET', undefined, controller.signal).then(result => {
      setSubmission(result)
      setGuide(result?.guide ?? empty)
    }).catch(() => { if (!controller.signal.aborted) setError('读取失败，请重新打开') })
    return () => controller.abort()
  }, [path])
  if (!guide) return <p role="status">{error || '正在读取收录资料…'}</p>
  const update = (patch: Partial<ReadingGuide>) => setGuide({ ...guide, ...patch })
  const pending = submission?.status === 'pending'
  return <form className="space-y-3 text-sm" onSubmit={async event => {
    event.preventDefault()
    if (busy || pending) return
    const authorization = new FormData(event.currentTarget).get('authorization')
    setBusy(true)
    try {
      const result = await apiRequest<{status: string}>(path, 'POST', { ...guide, authorization })
      if (result.status !== 'pending') throw new Error('未确认提交，请重新打开核对')
      toast.success('收录资料已提交核查')
      close()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '提交失败') }
    finally { setBusy(false) }
  }}>
    {submission && <p className="rounded-xl bg-muted p-3">{{ approved: '已核查', pending: '待核查', rejected: '已退回' }[submission.status]}　{submission.note}</p>}
    <fieldset disabled={pending || busy} className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(['source', 'route'] as const).map(key => <Select key={key} disabled={pending || busy} value={guide[key]} onValueChange={value => update({ [key]: value })}>
          <SelectTrigger aria-label={key === 'source' ? '作品来源' : '篇幅与路线'}><SelectValue /></SelectTrigger>
          <SelectContent>{(key === 'source' ? ['原创', '授权转载'] : guideRoutes).map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
        </Select>)}
      </div>
      {guide.source === '授权转载' && <label className="block">原作者及授权说明（仅审核可见）<Textarea required name="authorization" maxLength={2000} defaultValue={submission?.authorization} /></label>}
      <label className="block">最终女主人数<Input type="number" min={1} required value={guide.count || ''} onChange={event => update({ count: Number(event.target.value) })} /></label>
      <label className="block">感情节奏<Input required maxLength={500} value={guide.pace} onChange={event => update({ pace: event.target.value })} /></label>
      <label className="block">相处方式<Input required={guide.count > 1} maxLength={500} value={guide.relations} onChange={event => update({ relations: event.target.value })} /></label>
      {guide.cast.map((person, index) => {
        const edit = (patch: Partial<typeof person>) => update({ cast: guide.cast.map(item => item === person ? { ...item, ...patch } : item) })
        return <div key={person.id || index} className="space-y-2 rounded-xl border p-3">
          <div className="flex items-center justify-between">人物 {index + 1}<Button size="sm" type="button" variant="ghost" onClick={() => update({ cast: guide.cast.filter(item => item !== person) })}>移除</Button></div>
          <Input required aria-label="姓名" placeholder="姓名" maxLength={60} value={person.name} onChange={event => edit({ name: event.target.value })} />
          <Input required aria-label="人物介绍" placeholder="身份与人物属性" maxLength={500} value={person.traits} onChange={event => edit({ traits: event.target.value })} />
          <label>初登场章序（从 1 开始）<Input required type="number" min={1} value={person.chapterIndex + 1 || ''} onChange={event => edit({ chapterIndex: Number(event.target.value) - 1 })} /></label>
        </div>
      })}
      {!pending && <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" disabled={!book.chapters || guide.cast.length >= guide.count} onClick={() => update({ cast: [...guide.cast, { id: '', name: '', traits: '', chapterId: '', chapterIndex: 0 }] })}>添加已登场人物</Button>
        <Button type="submit">{busy ? '提交中…' : '提交核查'}</Button>
      </div>}
    </fieldset>
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </form>
}

export function GuideQueue() {
  const [items, setItems] = useState<PendingGuide[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<PendingGuide[]>('admin/guides', 'GET', undefined, controller.signal).then(setItems)
      .catch(() => { if (!controller.signal.aborted) setError('队列读取失败，请刷新') })
    return () => controller.abort()
  }, [])
  if (!items?.length) return <p role="status">{error || (items ? '暂无待核查资料' : '读取中…')}</p>
  return <div className="max-w-2xl space-y-5">{items.map(({ id, title, author, guide, authorization }) => <form key={id} className="space-y-3 rounded-2xl border p-5 text-sm [overflow-wrap:anywhere]" onSubmit={async event => {
    event.preventDefault()
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const note = String(new FormData(event.currentTarget).get('note') ?? '').trim()
    if (action === 'reject' && !note) return toast.error('请填写退回原因')
    if (!action || busy) return
    setBusy(true)
    try {
      const result = await apiRequest<{id: string}>(`admin/guides/${id}`, 'PATCH', { action, note })
      if (result.id !== id) throw new Error('请刷新核对审核状态')
      setItems(list => list?.filter(item => item.id !== id))
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : '审核失败') }
    finally { setBusy(false) }
  }}>
    <h2 className="font-semibold">《{title}》 · {author}</h2>
    <p>{guide.source} · {guide.route} · 最终 {guide.count} 位</p>
    {authorization && <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">授权说明　{authorization}</p>}
    <p>感情节奏　{guide.pace}</p><p>相处方式　{guide.relations || '未填写'}</p>
    {guide.cast.map(person => <p key={person.name}>{person.name} · 第 {person.chapterIndex + 1} 章 · {person.traits}</p>)}
    <Textarea name="note" aria-label="审核意见" maxLength={500} placeholder="审核意见，退回时必填" />
    <div className="flex gap-2"><Button type="submit" value="reject" variant="outline" disabled={busy}>退回</Button><Button type="submit" value="approve" disabled={busy}>核查通过</Button></div>
  </form>)}</div>
}
