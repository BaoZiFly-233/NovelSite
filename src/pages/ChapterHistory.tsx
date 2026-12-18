import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, apiRequest, getApiToken } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { RouteLink as Link } from '@/lib/RouteLink'
import type { Outline, OutlineChapter } from '../../shared/contracts/outline'
import { paragraphDiff } from '@/lib/paragraph-diff'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { SubmitButton } from './SubmissionTools'
import { IllustrationEditor } from './IllustrationEditor'
import { IllustrationChanges } from '@/components/book/IllustratedText'
import { moveArt } from '../../shared/contracts/illustrations'
import type { Illustration } from '../../shared/contracts/reader'

interface Manuscript { id: string; title: string; content: string; updatedAt: string; illustrations?: Illustration[] }
interface Revision { id: string; title: string; updatedAt: string; size: number }

export function ChapterHistory({ bookId, review }: { bookId: string; review: boolean }) {
  const { ask, confirmation } = useConfirmation()
  const [chapters, setChapters] = useState<OutlineChapter[]>([])
  const [chapterId, setChapterId] = useState('')
  const [current, setCurrent] = useState<Manuscript | null>(null)
  const [versions, setVersions] = useState<Revision[]>([])
  const [selected, setSelected] = useState<Manuscript | null>(null)
  const [edit, setEdit] = useState<Pick<Manuscript, 'title' | 'content' | 'illustrations'> | null>(null)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [session] = useState(getApiToken)
  const diff = useMemo(() => current && selected ? paragraphDiff(selected.content, current.content) : [], [current, selected])

  const refresh = useCallback(async (targetId: string) => {
    if (!targetId || session !== getApiToken()) return
    setBusy(true)
    setError('')
    try {
      const [manuscript, history] = await Promise.all([
        apiRequest<Manuscript>(`creator/chapters/${targetId}`),
        apiRequest<Revision[]>(`creator/chapters/${targetId}/versions`),
      ])
      if (session === getApiToken()) { setCurrent(manuscript); setVersions(history); setSelected(null); setEdit(null) }
    } catch (err) { if (session === getApiToken()) setError(err instanceof Error ? err.message : '读取章节修订失败') }
    finally { setBusy(false) }
  }, [session])

  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<Outline>(`creator/books/${encodeURIComponent(bookId)}/outline`, 'GET', undefined, controller.signal)
      .then(outline => {
        if (controller.signal.aborted || session !== getApiToken()) return
        const result = outline.chapters.filter(chapter => chapter.status === 'published').reverse()
        setChapters(result)
        setChapterId(result[0]?.id ?? '')
        if (result[0]) void refresh(result[0].id)
      })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '读取章节目录失败') })
    return () => controller.abort()
  }, [bookId, session, refresh])

  async function compare(version: Revision) {
    setBusy(true)
    setError('')
    try {
      const snapshot = await apiRequest<Manuscript>(`creator/chapters/${chapterId}/versions/${version.id}`)
      if (session === getApiToken()) setSelected({ ...snapshot, id: version.id })
    } catch (err) { setError(err instanceof Error ? err.message : '读取修订版本失败') }
    finally { setBusy(false) }
  }

  function restore() {
    if (!selected) return
    if (review) {
      setEdit({ title: selected.title, content: selected.content, illustrations: selected.illustrations ?? [] })
      setSelected(null)
      return
    }
    ask({ title: '恢复章节修订？', description: `将恢复「${selected.title}」，当前版本会先保存为一条新修订。`, action: '恢复修订' }, restoreSelected)
  }

  async function restoreSelected() {
    if (!current || !selected || busy || session !== getApiToken()) return
    setBusy(true)
    setError('')
    try {
      const restored = await apiRequest<Manuscript>(`creator/chapters/${chapterId}/versions/${selected.id}/restore`, 'POST', { baseVersion: current.updatedAt })
      if (session !== getApiToken()) return
      setCurrent(restored)
      setSelected(null)
      setVersions(await apiRequest<Revision[]>(`creator/chapters/${chapterId}/versions`))
      toast.success('已恢复修订；恢复前版本已保留')
    } catch (err) {
      if (session === getApiToken()) setError(err instanceof ApiError && err.code === 'CHAPTER_CONFLICT' ? '章节刚被其他操作修改，请刷新后重新对比。' : err instanceof Error ? err.message : '恢复失败')
    } finally { setBusy(false) }
  }

  async function saveEdit() {
    if (!edit || !current || busy || session !== getApiToken()) return
    setBusy(true)
    try {
      await apiRequest(`chapters/${chapterId}`, 'PATCH', { ...edit, baseVersion: current.updatedAt })
      await refresh(chapterId)
      toast.success('章节已修改，原版本已留档')
    } catch (err) { setError(err instanceof Error ? err.message : '保存失败，请核对当前版本') }
    finally { setBusy(false) }
  }

  function leaveEdit(action: string, proceed: () => void) {
    if (!edit) return proceed()
    ask({ title: '放弃未保存的修改？', description: `${action}后，当前编辑的内容将丢失。`, action, destructive: true }, proceed)
  }

  return <section className="rounded-lg border border-border/70 bg-card p-4">
    {confirmation}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">已发布章节修订</h3>
      {chapterId && <Link className="text-sm text-primary" to={`/read/${bookId}/${chapterId}`}>查看章节</Link>}
    </div>
    <p className="mt-1 text-xs text-muted-foreground">保留每章最近 20 次修订。恢复时检查当前版本，避免覆盖并发修改。</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <select disabled={busy || uploading} aria-label="选择已发布章节" className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" value={chapterId} onChange={event => {
        const nextId = event.target.value
        leaveEdit('切换章节', () => {
          setChapterId(nextId)
          void refresh(nextId)
        })
      }}>
        {!chapters.length && <option value="">暂无已发布章节</option>}
        {chapters.map(chapter => <option key={chapter.id} value={chapter.id}>{chapter.volume && chapter.volume + ' · '}第 {chapter.index + 1} 章 · {chapter.title}</option>)}
      </select>
      <Button size="sm" variant="outline" disabled={busy || uploading || !chapterId} onClick={() => leaveEdit('刷新章节', () => void refresh(chapterId))}>刷新</Button>
    </div>
    {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
    {busy && <p className="mt-2 text-sm text-muted-foreground" role="status">读取修订中…</p>}
    {!!current && <p className="mt-2 text-xs text-muted-foreground">当前：{current.title} · {new Date(current.updatedAt).toLocaleString()}</p>}
    {current && !edit && <Button size="sm" className="mt-2" variant="outline" disabled={busy} onClick={() => setEdit({ title: current.title, content: current.content, illustrations: current.illustrations ?? [] })}>编辑已发布章节</Button>}
    {edit && <div className="mt-3 space-y-2">
      <Input aria-label="修改章节标题" value={edit.title} maxLength={80} disabled={busy} onChange={event => setEdit({ ...edit, title: event.target.value })} />
      <Textarea aria-label="修改章节正文" rows={12} value={edit.content} disabled={busy} onChange={event => setEdit({ ...edit, content: event.target.value, illustrations: moveArt(edit.illustrations ?? [], edit.content, event.target.value) })} />
      <IllustrationEditor content={edit.content} illustrations={edit.illustrations} onChange={illustrations => setEdit({ ...edit, illustrations })} disabled={busy} onBusy={setUploading} />
      {review ? <SubmitButton bookId={bookId} draft={{ kind: 'revise', chapterId, baseVersion: current?.updatedAt, ...edit }}
        disabled={busy || uploading || !current || !edit.title.trim() || !edit.content.trim()} onSuccess={() => setEdit(null)} />
        : <Button size="sm" disabled={busy || uploading || !edit.title.trim() || !edit.content.trim()} onClick={() => void saveEdit()}>保存修订</Button>}
      <Button size="sm" variant="ghost" disabled={busy || uploading} onClick={() => leaveEdit('放弃修改', () => setEdit(null))}>取消编辑</Button>
    </div>}
    {versions.length ? <div className="mt-2 space-y-1">{versions.map(version => <div key={version.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm">
      <span className="min-w-0 truncate">{version.title} · {version.size} 字符 · {new Date(version.updatedAt).toLocaleString()}</span>
      <Button size="xs" variant={selected?.updatedAt === version.updatedAt ? 'secondary' : 'ghost'} disabled={busy} onClick={() => void compare(version)}>对比</Button>
    </div>)}</div> : current && <p className="mt-2 text-sm text-muted-foreground">暂无历史修订；后续编辑时会自动留档。</p>}
    {selected && current && <div className="mt-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">修订对比：{selected.title} → {current.title}</p>
        <Button size="xs" disabled={busy || !!edit} onClick={() => void restore()}>{review ? '载入为修订草稿' : '恢复此版本'}</Button></div>
      <IllustrationChanges previous={selected.illustrations} next={current.illustrations} />
      <div className="mt-2 max-h-80 space-y-1 overflow-auto">
        {diff.map((change, index) => <p key={`${index}-${change.kind}`} className={`rounded px-2 py-1 text-sm whitespace-pre-wrap ${change.kind === 'added' ? 'bg-green-500/10 text-green-800 dark:text-green-300' : change.kind === 'removed' ? 'bg-red-500/10 text-red-800 line-through dark:text-red-300' : 'text-muted-foreground'}`}>
          <span className="mr-2 font-mono">{change.kind === 'added' ? '+' : change.kind === 'removed' ? '−' : ' '}</span>{change.text}
        </p>)}
      </div>
    </div>}
  </section>
}
