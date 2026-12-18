import { ArrowLeft, ArrowRight, ImagePlus, Send, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PanelSelect } from '@/components/ui/panel-select'
import { apiPublishComic, assetUrl, getApiToken, uploadImage } from '@/lib/api'
import { readDraft, useBookService } from '@/services/book.service'
import { SubmitButton } from './SubmissionTools'
import type { Book, Chapter } from '@/types'

interface ComicDraft {
  title: string
  pages: string[]
  requestId?: string
}

function restore(key: string): ComicDraft {
  const draft = readDraft(key)
  if (draft) {
    try {
      const pages: unknown = JSON.parse(draft.content)
      if (Array.isArray(pages) && pages.length <= 100 && pages.every(url => typeof url === 'string')) {
        return { title: draft.title, pages, requestId: draft.requestId }
      }
    } catch {}
  }
  return { title: draft?.title ?? '', pages: [] }
}

interface ComicEditorProps {
  review: boolean
  draftKey: string
  book: Book
  books: Book[]
  onBookChange: (id: string) => void
  onPublished: (chapter: Chapter) => void
}

export function ComicEditor({ draftKey, book, books, onBookChange, onPublished, review }: ComicEditorProps) {
  const [draft, setDraft] = useState(() => restore(draftKey))
  const { title, pages } = draft
  const [busy, setBusy] = useState('')
  const [remaining, setRemaining] = useState<File[]>([])
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])

  function save(next: ComicDraft) {
    setDraft(next)
    try {
      useBookService.getState().saveDraft(draftKey, { title: next.title, content: JSON.stringify(next.pages),
        requestId: next.requestId, updatedAt: new Date().toISOString() })
      return true
    } catch {
      toast.error('无法保存漫画草稿，请检查浏览器存储空间', { id: 'comic-draft' })
      return false
    }
  }

  function move(index: number, offset: number) {
    const ordered = [...pages]
    ordered.splice(index, 1)
    if (offset) ordered.splice(index + offset, 0, pages[index]!)
    save({ title, pages: ordered })
  }

  async function upload(files: File[]) {
    if (!files.length || operation.current) return
    if (files.length + pages.length > 100) return toast.error('每话最多 100 页')
    const session = getApiToken()
    const controller = new AbortController()
    operation.current = controller
    setError('')
    setRemaining([])
    let ordered = pages
    let index = 0
    try {
      for (const file of files) {
        setBusy(`正在上传 ${index + 1} / ${files.length}`)
        const url = await uploadImage(file, 'comic', controller.signal, true)
        if (controller.signal.aborted || session !== getApiToken()) return
        ordered = [...ordered, url]
        save({ title, pages: ordered })
        index++
      }
    } catch (reason) {
      if (controller.signal.aborted || session !== getApiToken()) return
      setRemaining(files.slice(index))
      setError(`${files[index]?.name} 上传失败。${reason instanceof Error ? reason.message : '请稍后重试'}`)
    } finally {
      operation.current = null
      setBusy('')
    }
  }

  async function publish() {
    if (operation.current || !title.trim() || !pages.length || remaining.length) return
    const requestId = draft.requestId ?? crypto.randomUUID()
    if (!save({ title, pages, requestId })) return
    const session = getApiToken()
    const controller = new AbortController()
    operation.current = controller
    setBusy('正在发布…')
    setError('')
    try {
      const chapter = await apiPublishComic(book.id, title.trim(), pages, requestId, controller.signal)
      if (controller.signal.aborted || session !== getApiToken()) return
      setDraft({ title: '', pages: [] })
      try {
        if (readDraft(draftKey)?.requestId === requestId) useBookService.getState().clearDraft(draftKey)
      } catch { toast.warning('本话已发布，本机草稿未清除') }
      toast.success(`《${chapter.title}》已发布，共 ${pages.length} 页`)
      onPublished(chapter)
    } catch (reason) {
      if (!controller.signal.aborted && session === getApiToken()) setError(reason instanceof Error ? reason.message : '未收到发布确认，请重试')
    } finally {
      operation.current = null
      setBusy('')
    }
  }

  return <section className="space-y-5 rounded-3xl border bg-card p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <PanelSelect label="切换作品" value={book.id} disabled={!!busy} onChange={onBookChange}
        items={books.map(item => ({ value: item.id, label: item.title }))} />
      <span className="text-sm text-muted-foreground" role="status">{busy || `第 ${book.chapters + 1} 话 · ${pages.length} / 100 页`}</span>
    </div>
    <Input aria-label="本话标题" placeholder="输入本话标题" maxLength={80} value={title} disabled={!!busy} onChange={event => save({ title: event.target.value, pages })} />
    <div className="rounded-2xl border border-dashed bg-muted/30 p-5 text-center">
      <input ref={input} type="file" hidden multiple accept="image/jpeg,image/png,image/webp" onChange={event => {
        const files = Array.from(event.target.files ?? []).sort((left, right) => left.name.localeCompare(right.name, 'zh', { numeric: true }))
        event.target.value = ''
        void upload(files)
      }} />
      <Button variant="secondary" disabled={!!busy || !!remaining.length || pages.length >= 100} onClick={() => input.current?.click()}><ImagePlus />批量添加画页</Button>
      <p className="mt-3 text-xs text-muted-foreground">按文件名数字顺序添加，可手动调整。支持 JPG、PNG、WebP，每张最大 4 MB。</p>
    </div>
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      <span className="break-all">{error}</span>
      {!!remaining.length && <><Button variant="secondary" onClick={() => void upload(remaining)}>重试剩余 {remaining.length} 页</Button>
        <Button variant="ghost" onClick={() => { setRemaining([]); setError('') }}>放弃未上传页</Button></>}
    </div>}
    <ol className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3">
      {pages.map((url, index) => <li key={`${index}:${url}`} className="relative rounded-2xl bg-muted p-1.5">
        <img className="aspect-[2/3] w-full rounded-xl object-contain" loading="lazy" src={assetUrl(url)} alt={`第 ${index + 1} 页`} />
        <span className="absolute top-3 left-3 rounded-full bg-black/70 px-2 text-xs text-white">{index + 1}</span>
        <div className="mt-1 flex justify-around">
          <Button variant="ghost" size="icon-sm" disabled={!!busy || !index} aria-label={`前移第 ${index + 1} 页`} onClick={() => move(index, -1)}><ArrowLeft /></Button>
          <Button variant="ghost" size="icon-sm" disabled={!!busy || index === pages.length - 1} aria-label={`后移第 ${index + 1} 页`} onClick={() => move(index, 1)}><ArrowRight /></Button>
          <Button variant="ghost" size="icon-sm" disabled={!!busy} aria-label={`移除第 ${index + 1} 页`} onClick={() => move(index, 0)}><Trash2 /></Button>
        </div>
      </li>)}
    </ol>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">标题和页序保存在本机。未发布的图片上传 7 天后可能被清理。</p>
      {review ? <SubmitButton bookId={book.id} draft={{ kind: 'chapter', title, pages }} disabled={!!busy || !!remaining.length || !title.trim() || !pages.length} />
        : <Button disabled={!!busy || !!remaining.length || !title.trim() || !pages.length} onClick={() => void publish()}><Send />{draft.requestId ? '重试发布' : '发布本话'}</Button>}
    </div>
  </section>
}
