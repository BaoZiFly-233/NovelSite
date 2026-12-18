import { BookPlus, FileText, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest } from '@/lib/api'

interface Target { id: string; title: string; author: string; owner: string }
interface Draft { title: string; content: string; imageCount?: number }

export function NovelImport() {
  const [query, setQuery] = useState('')
  const [targets, setTargets] = useState<Target[]>([])
  const [bookId, setBookId] = useState('')
  const [chapters, setChapters] = useState<Draft[]>([])
  const [index, setIndex] = useState(0)
  const [archive, setArchive] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const book = targets.find(item => item.id === bookId)
  const chapter = chapters[index]

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void apiRequest<Target[]>(`admin/novel-import/books?q=${encodeURIComponent(query.trim())}`, 'GET', undefined, controller.signal)
        .then(items => { if (!controller.signal.aborted) setTargets(items) })
        .catch(() => { if (!controller.signal.aborted) setError('作品加载失败，请重新搜索') })
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query])

  async function preview(file: File) {
    setError('')
    setResult('')
    setChapters([])
    setIndex(0)
    setArchive(/\.(zip|epub)$/i.test(file.name) ? file : undefined)
    if (file.size > 6 * 1024 * 1024) return setError('文件超过 6 MB，请分卷导入')
    const data = new FormData()
    data.append('file', file)
    setBusy(true)
    try { setChapters(await apiRequest<Draft[]>('admin/novel-import/preview', 'POST', data)) }
    catch (failure) { setError(failure instanceof Error ? failure.message : '文稿解析失败') }
    finally { setBusy(false) }
  }

  async function confirm() {
    if (busy || !book) return
    setBusy(true)
    setError('')
    try {
      const data = new FormData()
      if (archive) {
        data.set('file', archive)
        data.set('bookId', bookId)
        data.set('owner', book.owner)
      }
      const response = await apiRequest<{ added: number; skipped: number }>('admin/novel-import', 'POST', archive ? data : { bookId, owner: book.owner, chapters })
      setArchive(undefined)
      setResult(`《${book.title}》 · ${book.author} 的存稿箱新增 ${response.added} 章，跳过重复 ${response.skipped} 章。未发布。`)
      setChapters([])
    } catch (failure) { setError(failure instanceof Error ? failure.message : '导入未确认，请核对存稿箱') }
    finally { setBusy(false) }
  }

  function edit(patch: Partial<Draft>) {
    setChapters(items => items.map((item, position) => position === index ? { ...item, ...patch } : item))
  }

  return <section className="space-y-4 border-t pt-5">
    <h2 className="flex items-center gap-2 font-semibold"><FileText size={18} />小说导入</h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
      <label className="grid gap-2 text-sm"><span className="flex items-center gap-2"><Search size={15} />搜索作品</span>
        <Input placeholder="书名、作者或作品 ID" value={query} onChange={event => { setQuery(event.target.value); setBookId(''); setTargets([]) }} />
      </label>
      <label className="grid min-w-0 gap-2 text-sm">目标作品
        <select aria-label="目标作品" className="h-10 w-full rounded-md border bg-background px-2" value={bookId} onChange={event => setBookId(event.target.value)}>
          <option value="">{targets.length ? '选择作品和作者' : '暂无匹配作品'}</option>
          {targets.map(item => <option value={item.id} key={item.id}>{item.title} · {item.author} ({item.id})</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm sm:col-span-2">文稿 · MD、TXT、DOC、DOCX、EPUB、ZIP · 最大 6 MB
        <Input type="file" aria-label="选择小说文稿" accept=".md,.txt,.doc,.docx,.zip,.epub" onChange={event => {
          const file = event.target.files?.[0]
          if (file) void preview(file)
          event.target.value = ''
        }} />
      </label>
      {chapter && <div className="grid min-w-0 gap-4 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="min-w-0"><h3 className="mb-2 text-sm font-medium">分章预览 · {chapters.length} 章</h3>
          <div className="max-h-40 overflow-y-auto sm:max-h-96">{chapters.map((item, position) => <button key={position} type="button" aria-pressed={position === index} onClick={() => setIndex(position)} className="block w-full truncate rounded-md px-3 py-2 text-left text-sm hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary">{position + 1}. {item.title || '缺少标题'}</button>)}</div>
        </div>
        <div className="min-w-0 space-y-3">
          {archive && <p className="text-xs leading-relaxed text-muted-foreground">本章 {chapter.imageCount ?? 0} 张插画。将从原文件导入全部章节（含备份里的未公开稿），导入后可在存稿箱修改。</p>}
          <Input readOnly={!!archive} aria-label="章节标题" value={chapter.title} maxLength={80} onChange={event => edit({ title: event.target.value })} />
          <Textarea readOnly={!!archive} className="min-h-64 leading-7" aria-label="章节正文" value={chapter.content} onChange={event => edit({ content: event.target.value })} />
          <Button disabled={!book || busy} onClick={() => void confirm()}><BookPlus />确认导入 {chapters.length} 章到存稿箱</Button>
        </div>
      </div>}
    </fieldset>
    {busy && <p role="status">{chapters.length ? '正在保存…' : '正在解析文稿…'}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {result && <p role="status">{result}</p>}
  </section>
}
