import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp, FolderInput, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ChapterPagination } from '@/components/book/ChapterPagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { apiRequest, getApiToken } from '@/lib/api'
import { WorkExport } from './WorkExport'
import type { Book } from '@/types'
import type { Submission } from '../../shared/contracts/editorial'
import { outlineLabels, outlineLimit, type Outline, type OutlineAction, type OutlineChange } from '../../shared/contracts/outline'

const pageSize = 50
const selectStyle = 'h-10 min-w-0 max-w-full rounded-xl border bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring'

export default function OutlinePanel({ book, books, onBookChange, review, onChanged }: {
  book: Book; books: Book[]; onBookChange: (id: string) => void; review: boolean; onChanged: () => void
}) {
  const { ask, confirmation } = useConfirmation()
  const [outline, setOutline] = useState<Outline>()
  const [refresh, setRefresh] = useState(0)
  const [trash, setTrash] = useState(false)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [previewPage, setPreviewPage] = useState<number | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const focusRow = useRef<number | null>(null)
  const [selected, setSelected] = useState(new Set<string>())
  const [volume, setVolume] = useState('')
  const [before, setBefore] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [session] = useState(getApiToken)
  const request = useRef<{ body: string; id: string } | null>(null)
  const path = 'creator/books/' + encodeURIComponent(book.id)
  const visible = useMemo(() => outline?.chapters.filter(chapter => chapter.status === 'published') ?? [], [outline])
  const results = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return outline?.chapters.filter(chapter => (chapter.status === 'deleted') === trash &&
      (!keyword || (chapter.volume + ' ' + chapter.title).toLowerCase().includes(keyword))) ?? []
  }, [outline, query, trash])
  const preview = previewPage !== null
  const chapters = useMemo(() => preview ? results.filter(item => selected.has(item.id)) : results, [preview, results, selected])
  const currentPage = previewPage ?? page
  const totalPages = Math.ceil(chapters.length / pageSize)
  const rows = chapters.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const allSelected = rows.length > 0 && rows.every(chapter => selected.has(chapter.id))
  const volumes = useMemo(() => Array.from(new Set(visible.map(chapter => chapter.volume).filter(Boolean))), [visible])
  const target = visible.find(chapter => chapter.id === before && !selected.has(chapter.id))

  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<Outline>(path + '/outline', 'GET', undefined, controller.signal).then(value => {
      if (!controller.signal.aborted) setOutline(value)
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '目录读取失败') })
    return () => controller.abort()
  }, [path, refresh])

  useLayoutEffect(() => {
    if (focusRow.current === null) return
    const field = list.current?.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[focusRow.current]
    focusRow.current = null
    field?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'center' })
  }, [currentPage, chapters])

  function locate(index: number) {
    focusRow.current = index % pageSize
    setPage(Math.floor(index / pageSize))
    setPreviewPage(null)
  }

  function clearSelection() {
    setPreviewPage(null)
    setSelected(new Set())
  }

  function reset() {
    clearSelection()
    setBefore('')
    setPage(0)
    setError('')
  }

  function select(ids: string[], checked: boolean) {
    const next = new Set(selected)
    for (const id of ids) {
      if (checked) next.add(id)
      else next.delete(id)
    }
    if (next.size > outlineLimit) return toast.error(`一次最多选择 ${outlineLimit} 章`)
    if (next.has(before)) setBefore('')
    setSelected(next)
  }

  function removeFromPreview(index: number) {
    const item = rows[index]
    if (selected.size === 1) locate(results.indexOf(item))
    else {
      // 删除末项后聚焦前一章，必要时回到上一页。
      const nextIndex = Math.min(currentPage * pageSize + index, selected.size - 2)
      focusRow.current = nextIndex % pageSize
      setPreviewPage(Math.floor(nextIndex / pageSize))
    }
    select([item.id], false)
  }

  async function apply(change: OutlineChange) {
    if (busy || session !== getApiToken()) return
    setBusy(true)
    setError('')
    try {
      if (review) {
        const body = JSON.stringify(change)
        if (request.current?.body !== body) request.current = { body, id: crypto.randomUUID() }
        const result = await apiRequest<Submission>(path + '/submissions', 'POST', { kind: 'outline', outline: change, requestId: request.current.id })
        if (result.bookId !== book.id || !result.id) throw new Error('请到投稿记录核对本次申请')
        request.current = null
        toast.success('目录调整已提交，进度见投稿记录')
      } else {
        const result = await apiRequest<Outline>(path + '/outline', 'PATCH', change)
        if (!result.version || result.version === change.version) throw new Error('目录更新未确认，请刷新')
        setOutline(result)
        toast.success(`已更新 ${change.ids.length} 章`)
        onChanged()
      }
      reset()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '请刷新目录后核对结果') }
    finally { setBusy(false) }
  }

  function confirm(action: OutlineAction) {
    if (!outline || busy || !selected.size) return
    const change: OutlineChange = { action, ids: [...selected], version: outline.version }
    let description = `已选 ${selected.size} 章。`
    if (action === 'volume') {
      change.volume = volume.trim()
      description += change.volume ? `移至「${change.volume}」，章节顺序保持不变。` : '移出当前分卷，保留章节顺序。'
    } else if (action === 'move') {
      change.beforeId = target?.id ?? null
      description += target ? `按原顺序移至「${target.title}」之前。` : '按原顺序移到目录末尾。'
    } else description += action === 'trash' ? '读者将无法阅读这些章节，可在回收站恢复。' : '恢复到原章节位置，重新出现在目录。'
    ask({ title: outlineLabels[action] + '？', description: description + (review ? '通过双审后生效。' : ''),
      action: review ? '提交目录审核' : '确认' + outlineLabels[action], destructive: action === 'trash' }, () => void apply(change))
  }

  return <section className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
    {confirmation}
    <div className="min-w-0 space-y-4 rounded-3xl border bg-card p-4 sm:p-6">
      <header className="flex flex-wrap items-center gap-2">
        <select aria-label="卷章所属作品" value={book.id} disabled={busy} onChange={event => onBookChange(event.target.value)} className={selectStyle + ' flex-1'}>
          {books.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <Button size="icon" variant="ghost" aria-label="刷新目录" disabled={busy} onClick={() => { reset(); setOutline(undefined); setRefresh(value => value + 1) }}><RefreshCw /></Button>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {[false, true].map(bin => <Button key={String(bin)} size="sm" aria-pressed={bin === trash} variant={bin === trash ? 'secondary' : 'ghost'} disabled={busy}
          onClick={() => { if (bin !== trash) { reset(); setQuery(''); setTrash(bin) } }}>{bin ? '回收站' : '已发布'} · {bin ? (outline?.chapters.length ?? 0) - visible.length : visible.length}</Button>)}
        <Input className="min-w-32 flex-1" aria-label="搜索卷章" placeholder="按卷名或章节名查找" value={query} onChange={event => { setQuery(event.target.value); setPage(0); clearSelection() }} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!outline ? !error && <p data-loading-placeholder="" role="status">正在读取目录…</p> : !rows.length ? <p className="py-8 text-center text-sm text-muted-foreground">{query ? '没有匹配的章节' : trash ? '回收站为空' : '暂无已发布章节'}</p> : <>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {!preview && <label className="flex items-center gap-2"><input type="checkbox" checked={allSelected} disabled={busy} onChange={event => select(rows.map(item => item.id), event.target.checked)} />本页全选</label>}
          {!preview && results.length > pageSize && results.length <= outlineLimit && <Button size="xs" variant="ghost" disabled={busy} onClick={() => select(results.map(item => item.id), true)}>选择全部 {results.length} 章</Button>}
          <Button size="sm" variant={preview ? 'secondary' : 'outline'} aria-pressed={preview} disabled={busy || !selected.size}
            onClick={() => setPreviewPage(preview ? null : 0)}>仅看已选 · {selected.size}</Button>
          <Button size="xs" variant="ghost" disabled={busy || !selected.size} onClick={clearSelection}>清除选择</Button>
        </div>
        {preview && <p className="text-xs text-muted-foreground">按目录顺序显示已选章节。取消勾选可移除，点击定位可返回对应页。</p>}
        <ol ref={list} aria-label={preview ? '已选章节' : '卷章列表'} data-reveal-list="row"
          className="max-h-[56svh] divide-y overflow-y-auto overscroll-contain" key={preview ? 'selected-' + currentPage : currentPage}>
          {rows.map((item, index) => <li key={item.id} className="flex items-center gap-1">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-2 py-3 hover:bg-muted has-checked:bg-primary/10 focus-within:inset-ring-2 focus-within:inset-ring-ring motion-safe:transition-colors">
              <input type="checkbox" disabled={busy} aria-label={'选择章节 ' + item.title} className="size-4 shrink-0 accent-primary" checked={selected.has(item.id)} onChange={event => preview ? removeFromPreview(index) : select([item.id], event.target.checked)} />
              <span className="text-sm text-muted-foreground tabular-nums">{item.index + 1}</span>
              <span className="min-w-0 flex-1 break-words text-sm">{item.title}</span>
              <span className="max-w-1/3 truncate text-xs text-muted-foreground" title={item.volume}>{item.volume || '未分卷'}</span>
            </label>
            {preview && <Button size="sm" variant="ghost" disabled={busy} aria-label={'定位章节 ' + item.title} onClick={() => locate(results.indexOf(item))}>定位</Button>}
          </li>)}
        </ol>
        <ChapterPagination key={JSON.stringify([trash, query, preview])} loading={busy}
          meta={{ page: currentPage + 1, totalPages, hasMore: currentPage + 1 < totalPages }}
          onPage={value => preview ? setPreviewPage(value - 1) : setPage(value - 1)} />
      </>}
    </div>
    <aside className="min-w-0 space-y-4 rounded-3xl bg-muted/50 p-5 lg:sticky lg:top-24">
      <h3 className="font-semibold" role="status">已选 {selected.size} 章</h3>
      <p className="text-xs text-muted-foreground">{review ? '目录调整通过双审后生效。' : '确认后立即更新目录。'}每次最多 {outlineLimit} 章。</p>
      <fieldset data-reveal-list="option" disabled={busy || !selected.size} className="min-w-0 space-y-3">
        {trash ? <Button onClick={() => confirm('restore')}><RotateCcw />恢复章节</Button> : <>
          <label className="grid gap-2 text-sm">目标分卷<Input list="existing-volumes" placeholder="新建或选择分卷，留空移出" value={volume} maxLength={80} onChange={event => setVolume(event.target.value)} /></label>
          <datalist id="existing-volumes">{volumes.map(name => <option key={name} value={name} />)}</datalist>
          <Button variant="secondary" onClick={() => confirm('volume')}><FolderInput />移入分卷</Button>
          <label className="grid min-w-0 gap-2 text-sm">移动到<select className={selectStyle} value={before} onChange={event => setBefore(event.target.value)}>
            <option value="">目录末尾</option>
            {visible.filter(item => !selected.has(item.id)).map(item => <option key={item.id} value={item.id}>{item.index + 1} · {item.title} 之前</option>)}
          </select></label>
          <Button variant="secondary" onClick={() => confirm('move')}><ArrowDownUp />调整次序</Button>
          <div className="border-t pt-3"><Button variant="ghost" className="text-destructive" onClick={() => confirm('trash')}><Trash2 />移入回收站</Button></div>
        </>}
      </fieldset>
      <WorkExport key={book.id} book={book} />
    </aside>
  </section>
}
