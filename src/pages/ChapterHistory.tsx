import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, apiRequest, getApiToken } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { RouteLink as Link } from '@/lib/RouteLink'
import type { Outline, OutlineChapter } from '../../shared/contracts/outline'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { SubmitButton } from './SubmissionTools'
import { IllustrationEditor } from './IllustrationEditor'
import { ManuscriptComparison, type Manuscript } from '@/components/book/ManuscriptComparison'
import { moveArt } from '../../shared/contracts/illustrations'

interface SavedChapter extends Manuscript { id: string; updatedAt: string }
interface Revision { id: string; title: string; updatedAt: string; size: number }

function chapterLabel(chapter: OutlineChapter) {
  return `${chapter.volume ? chapter.volume + ' · ' : ''}第 ${chapter.index + 1} 章 · ${chapter.title}`
}

function ChapterFinder({ chapters, chapterId, disabled, onSelect, onRefresh }: {
  chapters: OutlineChapter[]
  chapterId: string
  disabled: boolean
  onSelect: (id: string) => void
  onRefresh: () => void
}) {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const hint = useId()
  const keyword = query.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!keyword) return chapters
    const terms = keyword.split(/\s+/)
    return chapters.filter(chapter => {
      const label = chapterLabel(chapter).toLowerCase()
      return terms.every(term => label.includes(term))
    })
  }, [chapters, keyword])
  const active = chapters.find(chapter => chapter.id === chapterId)
  const visible = active && matches.includes(active)

  if (!chapters.length) return <p className="mt-3 text-sm text-muted-foreground">暂无已发布章节</p>
  return <div className="mt-3 space-y-2">
    {chapters.length > 1 && <>
      <div className="flex items-center gap-2">
        <Input ref={search} type="search" autoComplete="off" aria-label="搜索已发布章节" aria-describedby={hint}
          placeholder="搜索卷名、章节名" className="flex-1" value={query} onChange={event => setQuery(event.target.value)} />
        <Button type="button" size="sm" variant="ghost" aria-label="清除章节搜索" disabled={!query}
          onClick={() => { setQuery(''); search.current?.focus() }}>清除</Button>
      </div>
      <p id={hint} role="status" className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {!keyword ? `共 ${chapters.length} 章` : matches.length ? `匹配 ${matches.length} / ${chapters.length} 章` : '没有匹配的章节'}
        {active && !visible && `，仍选中「${chapterLabel(active)}」`}
      </p>
    </>}
    <div className="flex items-center gap-2">
      <select disabled={disabled || !matches.length} aria-label="选择已发布章节" aria-describedby={chapters.length > 1 ? hint : undefined}
        className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" value={visible ? chapterId : ''} onChange={event => {
          const id = event.target.value
          if (id !== chapterId && matches.some(chapter => chapter.id === id)) onSelect(id)
        }}>
        {!visible && <option value="" disabled>{matches.length ? '请选择匹配的章节' : '请更换关键词或清除搜索'}</option>}
        {matches.map(chapter => <option key={chapter.id} value={chapter.id}>{chapterLabel(chapter)}</option>)}
      </select>
      <Button type="button" size="sm" variant="outline" disabled={disabled || !active} onClick={onRefresh}>刷新</Button>
    </div>
  </div>
}

export function ChapterHistory({ bookId, review }: { bookId: string; review: boolean }) {
  const { ask, confirmation } = useConfirmation()
  const [chapters, setChapters] = useState<OutlineChapter[] | null>(null)
  const [chapterId, setChapterId] = useState('')
  const [current, setCurrent] = useState<SavedChapter | null>(null)
  const [versions, setVersions] = useState<Revision[]>([])
  const [selected, setSelected] = useState<SavedChapter | null>(null)
  const [edit, setEdit] = useState<Manuscript | null>(null)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [session] = useState(getApiToken)
  const reading = useRef<AbortController | null>(null)

  function updateChapter(manuscript: SavedChapter) {
    setCurrent(manuscript)
    setChapters(list => list?.map(chapter => chapter.id === manuscript.id ? { ...chapter, title: manuscript.title } : chapter) ?? null)
  }

  const refresh = useCallback(async (targetId: string) => {
    if (!targetId || session !== getApiToken()) return
    reading.current?.abort()
    const controller = new AbortController()
    reading.current = controller
    const valid = () => !controller.signal.aborted && session === getApiToken()
    setBusy(true)
    setError('')
    try {
      const [manuscript, history] = await Promise.all([
        apiRequest<SavedChapter>(`creator/chapters/${targetId}`, 'GET', undefined, controller.signal),
        apiRequest<Revision[]>(`creator/chapters/${targetId}/versions`, 'GET', undefined, controller.signal),
      ])
      if (!valid()) return
      if (manuscript.id !== targetId) throw new Error('章节与选择不符，请重新读取')
      // 正文与历史都可用后再切换，读取失败时保留原章节和编辑内容。
      setChapterId(targetId)
      updateChapter(manuscript)
      setVersions(history)
      setSelected(null)
      setEdit(null)
    } catch (err) { if (valid()) setError(err instanceof Error ? err.message : '读取章节修订失败') }
    finally { if (valid()) setBusy(false) }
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
    return () => { controller.abort(); reading.current?.abort() }
  }, [bookId, session, refresh])

  async function compare(version: Revision) {
    setBusy(true)
    setError('')
    try {
      const snapshot = await apiRequest<SavedChapter>(`creator/chapters/${chapterId}/versions/${version.id}`)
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
      const restored = await apiRequest<SavedChapter>(`creator/chapters/${chapterId}/versions/${selected.id}/restore`, 'POST', { baseVersion: current.updatedAt })
      if (session !== getApiToken()) return
      updateChapter(restored)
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
    {chapters ? <ChapterFinder chapters={chapters} chapterId={chapterId} disabled={busy || uploading}
      onSelect={id => leaveEdit('切换章节', () => void refresh(id))}
      onRefresh={() => leaveEdit('刷新章节', () => void refresh(chapterId))} />
      : !error && <p role="status" className="mt-3 text-sm text-muted-foreground">读取章节目录中…</p>}
    {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
    {busy && <p className="mt-2 text-sm text-muted-foreground" role="status">读取修订中…</p>}
    {!!current && <p className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">当前：{current.title} · {new Date(current.updatedAt).toLocaleString()}</p>}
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
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">修订对比</p>
        <Button size="xs" disabled={busy || !!edit} onClick={() => void restore()}>{review ? '载入为修订草稿' : '恢复此版本'}</Button></div>
      <ManuscriptComparison key={selected.id} before={selected} after={current} labels={['历史修订', '当前章节']} fullText="both" />
    </div>}
  </section>
}
