import { ArrowUpRight, Copy, ListChecks, Pencil, Search, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/common/EmptyState'
import { TimeAgo } from '@/components/common/TimeAgo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { ApiError, type ApiPage } from '@/lib/api'
import { RouteLink } from '@/lib/RouteLink'
import { copyText } from '@/lib/utils'
import { saveThought, searchNotes, type ShelfNote } from '@/services/notes.service'
import { useReaderService } from '@/services/reader.service'
import { noteSearchLimit, noteThoughtLimit } from '../../../shared/contracts/library'
import { formatNoteCollection } from './note-collection'

interface EditorProps {
  note: ShelfNote
  summary: React.RefObject<HTMLElement | null>
  onChange: (updated?: ShelfNote) => void
}

function ThoughtEditor({ note, summary, onChange }: EditorProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const saving = useRef(false)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ message: string; stale: boolean }>()
  const field = useId()
  const title = note.thought ? '编辑想法' : '补写想法'
  const value = draft.trim()
  const disabled = !value || value === note.thought || busy || failure?.stale

  function changeOpen(next: boolean) {
    if (saving.current) return
    if (next) {
      setDraft(note.thought ?? '')
      setFailure(undefined)
    } else if (failure?.stale) onChange()
    setOpen(next)
  }

  async function save() {
    if (disabled || saving.current) return
    saving.current = true
    setBusy(true)
    setFailure(undefined)
    try {
      const updated = await saveThought(note, value)
      if (!trigger.current) return
      setOpen(false)
      onChange(updated)
      toast.success('想法已保存')
    } catch (error) {
      if (!trigger.current) return
      const stale = error instanceof ApiError && ['NOTE_CHANGED', 'NOTE_NOT_FOUND', 'NOTE_UNCONFIRMED'].includes(error.code)
      setFailure({ message: error instanceof Error ? error.message : '保存失败，请重试', stale })
    } finally {
      saving.current = false
      if (trigger.current) setBusy(false)
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button ref={trigger} size="sm" variant="ghost" className="rounded-full text-primary"><Pencil />{title}</Button>
    </DialogTrigger>
    <DialogContent className="breeze-m3 max-h-[88dvh] overflow-y-auto [overflow-wrap:anywhere] sm:max-w-lg" closeProps={{ disabled: busy }}
      finalFocus={() => trigger.current && !trigger.current.closest('[inert]') ? trigger.current : summary.current}>
      <DialogHeader className="pr-9">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>《{note.bookTitle}》 · {note.chapterTitle}</DialogDescription>
      </DialogHeader>
      {note.text && <blockquote className="max-h-[18dvh] overflow-auto border-l-2 border-primary/50 pl-3 text-sm leading-relaxed text-muted-foreground">{note.text}</blockquote>}
      <form className="min-w-0 space-y-3" onSubmit={event => { event.preventDefault(); void save() }}>
        <div className="flex items-center justify-between text-sm">
          <label htmlFor={field} className="font-medium">我的想法</label>
          <span className="text-xs text-muted-foreground tabular-nums">{draft.length} / {noteThoughtLimit}</span>
        </div>
        <Textarea id={field} value={draft} onChange={event => setDraft(event.target.value)} rows={5}
          disabled={busy} autoComplete="off" maxLength={noteThoughtLimit} placeholder="写下重读时的感受…"
          className="[&>textarea]:max-h-[32dvh] [&>textarea]:min-h-28" />
        {failure && <p role="alert" className="text-sm text-destructive">{failure.message}
          {failure.stale && '。请先复制草稿，关闭后将重新加载。'}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => changeOpen(false)}>{failure?.stale ? '关闭并刷新' : '取消'}</Button>
          {failure?.stale
            ? <Button type="button" onClick={async () => { if (await copyText(draft)) toast.success('草稿已复制'); else toast.error('复制失败，请手动复制') }}>复制草稿</Button>
            : <Button type="submit" disabled={disabled} loading={busy}>保存</Button>}
        </div>
      </form>
    </DialogContent>
  </Dialog>
}

interface SearchRequest { q: string; page: number; typing?: boolean }

function CopyNotes({ notes }: { notes: ShelfNote[] }) {
  const [busy, setBusy] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  async function copy() {
    if (!notes.length || busy) return
    setBusy(true)
    try {
      await navigator.clipboard.writeText(formatNoteCollection(notes))
      if (button.current) toast.success(`已复制 ${notes.length} 条摘抄`)
    } catch {
      if (button.current) toast.error('复制失败，请检查浏览器剪贴板权限后重试')
    } finally {
      setBusy(false)
    }
  }
  return <Button ref={button} size="sm" disabled={!notes.length} loading={busy} onClick={copy}>
    <Copy />复制为纯文本
  </Button>
}

export default function ShelfNotes() {
  const [input, setInput] = useState('')
  const [request, setRequest] = useState<SearchRequest>({ q: '', page: 1 })
  // 勾选只属于这一次查询结果。替换结果或保存想法时一并清空。
  const [result, setResult] = useState<{ request: SearchRequest; value?: ApiPage<ShelfNote>; selected?: string[] }>()
  const [removing, setRemoving] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const summary = useRef<HTMLParagraphElement>(null)
  const { ask, confirmation } = useConfirmation(summary)
  const loading = result?.request !== request
  const { data, meta } = result?.value ?? {}
  const selected = loading || removing ? undefined : result?.selected
  function select(ids?: string[]) {
    if (result && !loading && !removing) setResult({ ...result, selected: ids })
  }
  const reload = () => setRequest(({ q, page }) => ({ q, page }))

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void searchNotes(request.q, request.page, controller.signal).then(value => {
        if (controller.signal.aborted) return
        if (!request.q) useReaderService.setState({ noteCount: value.meta.total })
        if (request.page > value.meta.totalPages) {
          setRequest({ q: request.q, page: value.meta.totalPages })
          return
        }
        setResult({ request, value })
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ request })
      })
    }, request.typing ? 250 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [request])

  function search(text: string) {
    setInput(text)
    const q = text.trim()
    if (request.q !== q) setRequest({ q, page: 1, typing: !!q })
  }

  function turn(page: number) {
    setRequest({ q: request.q, page })
    summary.current?.focus({ preventScroll: true })
    summary.current?.scrollIntoView({ block: 'start' })
  }

  function changed(note?: ShelfNote) {
    if (note && result?.value) {
      const value = result.value
      setResult({ request, value: { ...value, data: value.data.map(item => item.id === note.id ? note : item) } })
      if (!request.q) return
    }
    // 修改想法可能会让条目退出搜索结果。
    reload()
  }

  function remove(note: ShelfNote) {
    ask({ title: '删除这条笔记？', description: `《${note.bookTitle}》中这处划线和想法将一起删除，无法恢复。`, action: '确认删除', destructive: true }, async () => {
      select()
      setRemoving(note.id)
      try {
        if (await useReaderService.getState().removeNote(note.id) && summary.current) {
          toast.success('笔记已删除')
          reload()
        }
      } finally {
        setRemoving('')
      }
    })
  }

  return <section aria-label="划线与想法" className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div role="search" aria-label="搜索我的笔记" className="relative w-full sm:max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={searchField} type="search" value={input} aria-label="搜索笔记" autoComplete="off" maxLength={noteSearchLimit}
          placeholder="书名、作者、章节、划线或想法" onChange={event => search(event.target.value)}
          className="h-10 rounded-full [&>input]:h-full [&>input]:px-10 [&>input]:text-sm" />
        {input && <Button variant="ghost" size="icon-sm" className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full"
          aria-label="清空搜索" onClick={() => { search(''); searchField.current?.focus() }}><X /></Button>}
      </div>
      <p tabIndex={-1} ref={summary} role="status" className="scroll-mt-32 rounded-sm text-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
        {loading ? '正在加载笔记…' : meta && `${request.q ? '找到' : '共'} ${meta.total} 条笔记`}
      </p>
    </div>
    {!loading && !data && <EmptyState title="笔记加载失败" action={<Button variant="outline" onClick={reload}>重试</Button>} />}
    {!loading && data?.length === 0 && (request.q
      ? <EmptyState icon="search" title="没有匹配的笔记" description="换个关键词，或清空搜索查看全部笔记。" />
      : <EmptyState icon="file" title="还没有笔记" description="在阅读页选中文字，点「划线」或「写想法」就能记下来。" />)}
    {!loading && !removing && !!data?.length && <div className={selected
      ? 'sticky top-20 z-10 flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-2 shadow-sm'
      : 'flex justify-end'}>
      <Button variant="outline" size="sm" onClick={() => select(selected ? undefined : [])}>
        {selected ? <><X />退出整理</> : <><ListChecks />整理摘抄</>}
      </Button>
      {selected && <>
        <span role="status" className="mr-auto text-sm tabular-nums">本页已选 {selected.length} / {data.length} 条</span>
        <CopyNotes notes={data.filter(note => selected.includes(note.id))} />
      </>}
    </div>}
    <div aria-busy={loading} inert={loading || !!removing} data-refreshing={loading && !!data?.length || undefined} className="space-y-3">
      {data?.map((note, index) => <article key={note.id} data-note-id={note.id} className="shelf-entry space-y-3 p-4 sm:px-5">
        {selected && <label className="flex min-h-9 w-fit cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 scroll-mt-48 accent-primary" checked={selected.includes(note.id)}
            onChange={event => select(event.target.checked ? [...selected, note.id] : selected.filter(id => id !== note.id))} />
          选择第 {index + 1} 条<span className="sr-only">{note.bookTitle} · {note.chapterTitle}</span>
        </label>}
        <RouteLink to={`/read/${encodeURIComponent(note.bookId)}/${encodeURIComponent(note.chapterId)}?para=${note.paraIndex}`}
          className="group block w-fit max-w-full rounded-lg hover:text-primary">
          <span className="text-sm font-semibold">{note.bookTitle} · {note.chapterTitle}</span>
          <ArrowUpRight aria-hidden="true" className="ml-1 inline size-4 text-primary" />
          <span className="sr-only">回到原文</span>
          <span className="mt-1 block text-xs text-muted-foreground">{note.bookAuthor}</span>
        </RouteLink>
        {note.text && <blockquote className="border-l-2 border-primary/50 pl-3 text-sm leading-6 text-muted-foreground">{note.text}</blockquote>}
        {note.thought && <p className="text-sm leading-6 whitespace-pre-wrap">{note.thought}</p>}
        <footer className="flex flex-wrap items-center gap-2">
          <span className="mr-auto text-xs text-muted-foreground">
            {note.updatedAt !== note.createdAt && '编辑于 '}<TimeAgo date={note.updatedAt} />
          </span>
          <ThoughtEditor note={note} summary={summary} onChange={changed} />
          <Button variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground hover:text-destructive" onClick={() => remove(note)} aria-label="删除笔记"><Trash2 /></Button>
        </footer>
      </article>)}
    </div>
    {meta && meta.totalPages > 1 && <nav aria-label="笔记分页" className="flex flex-wrap items-center justify-center gap-4 py-2 text-sm">
      <Button size="sm" variant="outline" disabled={loading || !!removing || meta.page === 1} onClick={() => turn(meta.page - 1)}>上一页</Button>
      <span className="text-muted-foreground tabular-nums">{meta.page} / {meta.totalPages}</span>
      <Button size="sm" variant="outline" disabled={loading || !!removing || !meta.hasMore} onClick={() => turn(meta.page + 1)}>下一页</Button>
    </nav>}
    {confirmation}
  </section>
}
