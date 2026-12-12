import { BarChart3, BookPlus, Eye, FileText, Megaphone, PenLine, Save, Send } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover } from '@/components/common/BookCover'
import { ImageUpload } from '@/components/common/ImageUpload'
import { PromoApplyForm } from '@/components/promo/PromoApplyForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { CATEGORIES } from '@/config/site'
import { countWords, formatCount } from '@/lib/utils'
import { AuthorApplication, ReviewQueue } from './AuthorApplications'
import { readDraft, useBookService, type Draft } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { apiCreateBook, apiPublishChapter, apiRequest } from '@/lib/api'
import { toast } from 'sonner'
import { bookTitleError, chapterContentError, synopsisError } from '@/lib/content-rules'
import type { Book, CategoryId, Chapter } from '@/types'

export default function CreatorPage() {
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  if (me?.role === 'reader') return <AuthorApplication key={me.id} />
  if (!me) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-xl">作者登录</p>
        <p className="mt-2 text-sm text-muted-foreground">投稿需通过作者身份审核</p>
        <Button className="mt-4" onClick={() => setAuthOpen(true)}>
          登录 / 注册
        </Button>
      </div>
    )
  }

  return <Workspace key={me.id} userId={me.id} admin={me.role === 'admin'} />
}

function Workspace({ userId, admin }: { userId: string; admin: boolean }) {
  const [myBooks, setMyBooks] = useState<Book[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading')
  const [revision, setRevision] = useState(0)
  const [tab, setTab] = useState('works')
  const [createOpen, setCreateOpen] = useState(false)
  const [bookId, setBookId] = useState('')
  const activeBook = myBooks.find((b) => b.id === bookId) ?? myBooks[0]
  const draftKey = userId + ':' + activeBook?.id

  useEffect(() => {
    let active = true
    setLoadState('loading')
    apiRequest<Book[]>('creator/books').then((books) => {
      if (!active) return
      setMyBooks(books)
      setLoadState('ready')
    }).catch(() => { if (active) setLoadState('error') })
    return () => { active = false }
  }, [revision])

  function onPublished(chapter: Chapter) {
    setMyBooks((books) => books.map((b) => b.id !== chapter.bookId ? b : {
      ...b, chapters: b.chapters + 1, updatedAt: chapter.publishedAt,
    }))
  }

  if (loadState !== 'ready') return (
    <div className="py-16 text-center" role="status">
      {loadState === 'loading' ? '正在加载作品…' : <Button variant="outline" onClick={() => setRevision((r) => r + 1)}>作品加载失败，重试</Button>}
    </div>
  )
  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">创作中心</h1>
          <p className="mt-1 text-sm text-muted-foreground">用爱发电：创建作品、发布章节、申请站内推广</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <BookPlus className="size-4" />
          创建新作品
        </Button>
      </header>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="works" className="gap-1.5">
            <FileText className="size-3.5" />
            我的作品
          </TabsTrigger>
          <TabsTrigger value="write" className="gap-1.5">
            <PenLine className="size-3.5" />
            写章节
          </TabsTrigger>
          <TabsTrigger value="stats" className="gap-1.5">
            <BarChart3 className="size-3.5" />
            数据看板
          </TabsTrigger>
          <TabsTrigger value="promo" className="gap-1.5">
            <Megaphone className="size-3.5" />
            推广位申请
          </TabsTrigger>
          {admin && <TabsTrigger value="applications">作者审核</TabsTrigger>}
          {admin && <TabsTrigger value="tieba">吧友审核</TabsTrigger>}
        </TabsList>
        {admin && <TabsContent value="applications" className="mt-4"><ReviewQueue kind="author" /></TabsContent>}
        {admin && <TabsContent value="tieba" className="mt-4"><ReviewQueue kind="tieba" /></TabsContent>}

        {/* 作品 */}
        <TabsContent value="works" className="mt-4">
          {myBooks.length === 0 ? (
            <EmptyState
              icon="book"
              title="还没有作品"
              description="创建第一本书，发布第一章，作品会出现在展览与你的主页"
              action={
                <Button onClick={() => setCreateOpen(true)}>
                  <BookPlus className="size-4" />
                  创建新作品
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {myBooks.map((b) => (
                <div key={b.id} className="flex gap-3.5 rounded-lg border border-border/70 bg-card p-4">
                  <BookCover book={b} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link to={`/book/${b.id}`} className="truncate text-base font-bold hover:text-primary">
                        {b.title}
                      </Link>
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{b.category}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{b.synopsis}</p>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                      <span>{b.chapters} 章</span>
                      <span>{formatCount(b.views)} 阅读</span>
                      <span>更新于 <TimeAgo date={b.updatedAt} /></span>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="xs"
                        onClick={() => {
                          setBookId(b.id)
                          setTab('write')
                        }}
                      >
                        <PenLine className="size-3" />
                        写章节
                      </Button>
                      <Button asChild size="xs" variant="outline">
                        <Link to={`/book/${b.id}`}>查看书页</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* 写作 */}
        <TabsContent value="write" className="mt-4">
          {!activeBook ? (
            <EmptyState icon="book" title="先创建一部作品，再来写章节" />
          ) : (
            <ChapterEditor key={draftKey} draftKey={draftKey} book={activeBook} onBookChange={setBookId}
              books={myBooks} onPublished={onPublished} />
          )}
        </TabsContent>

        {/* 数据 */}
        <TabsContent value="stats" className="mt-4">
          <StatsBoard books={myBooks} />
        </TabsContent>

        {/* 推广 */}
        <TabsContent value="promo" className="mt-4">
          <PromoApplyForm />
        </TabsContent>
      </Tabs>

      <CreateBookDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(book) => {
        setMyBooks((books) => [book, ...books])
        setBookId(book.id)
        setTab('write')
      }} />
    </div>
  )
}

function ChapterEditor({
  draftKey,
  book,
  onPublished,
  books,
  onBookChange,
}: {
  book: Book
  draftKey: string
  onPublished: (chapter: Chapter) => void
  books: { id: string; title: string }[]
  onBookChange: (id: string) => void
}) {
  const bookId = book.id
  const [draft] = useState(() => readDraft(draftKey))
  const pending = useRef<Draft | undefined>(draft)
  const [publishing, setPublishing] = useState(false)
  const [title, setTitle] = useState(draft?.title ?? '')
  const [content, setContent] = useState(draft?.content ?? '')
  const [savedAt, setSavedAt] = useState<string | null>(draft?.updatedAt ?? null)
  const words = countWords(content)
  const paragraphs = content.split(/\n\s*\n|\n/).filter((p) => p.trim()).length

  function save() {
    const updatedAt = new Date().toISOString()
    try {
      const previous = pending.current
      const requestId = previous?.title === title && previous.content === content ? previous.requestId : undefined
      pending.current = { title, content, updatedAt, requestId }
      useBookService.getState().saveDraft(draftKey, pending.current)
      setSavedAt(updatedAt)
    } catch {
      setSavedAt(null)
      toast.error('未能保存本机草稿，请先备份正文')
    }
  }

  const flush = useEffectEvent(() => {
    if (publishing || (!title && !content && !pending.current)) return
    if (pending.current?.title !== title || pending.current.content !== content) save()
  })
  useEffect(() => {
    const onHide = () => flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      flush()
    }
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(() => flush(), 800)
    return () => window.clearTimeout(timer)
  }, [title, content])

  async function publish() {
    if (publishing || !title.trim() || !content.trim()) return
    const message = chapterContentError(content)
    if (message) return toast.error(message)
    const previous = pending.current
    const existingId = previous?.title === title && previous.content === content ? previous.requestId : undefined
    const requestId = existingId ?? crypto.randomUUID()
    pending.current = { title, content, requestId, updatedAt: new Date().toISOString() }
    save()
    setPublishing(true)
    try {
      const chapter = await apiPublishChapter(bookId, title.trim(), content, requestId)
      onPublished(chapter)
      const store = useBookService.getState()
      try {
        if (readDraft(draftKey)?.requestId === requestId) store.clearDraft(draftKey)
      } catch { toast.warning('章节已发布，本机草稿未能清除') }
      pending.current = undefined
      setTitle('')
      setContent('')
      setSavedAt(null)
      toast.success('章节已发布', { description: chapter.title })
    } catch (err) {
      toast.error('未确认发布，请先核对目录', { description: err instanceof Error ? err.message : '请稍后重试' })
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="rounded-lg border border-border/70 bg-card p-5">
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <div className="space-y-1.5">
            <Label>作品</Label>
            <Select value={bookId} disabled={publishing} onValueChange={(id) => { if (title || content) save(); onBookChange(id) }}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {books.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ch-title">章节标题</Label>
            <Input disabled={publishing} id="ch-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：第一章 山中一日" maxLength={40} />
          </div>
        </div>

        <Textarea
          disabled={publishing}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="在这里写作。每行一段，发布时会自动按段落切分。"
          rows={18}
          className="mt-4 resize-y text-base leading-relaxed"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {words} 字 · {paragraphs} 段
            {savedAt && <span className="ml-2">草稿已保存 <TimeAgo date={savedAt} /></span>}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={save} disabled={publishing}>
              <Save className="size-3.5" />
              保存草稿
            </Button>
            <Button size="sm" disabled={publishing || !title.trim() || !content.trim()} onClick={publish}>
              <Send className="size-3.5" />
              {publishing ? '发布中…' : '发布章节'}
            </Button>
          </div>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="rounded-lg border border-border/70 bg-card p-4">
          <h3 className="text-base font-bold">发布提示</h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
            <li>· 每行会成为一个段落，阅读页支持点击段落发段评。</li>
            <li>· 发布后可以在书页与阅读页立即看到。</li>
            <li>· 草稿只保存在本机浏览器里。</li>
          </ul>
        </div>
        {book && (
          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">当前作品</h3>
            <div className="mt-3 flex gap-3">
              <BookCover book={book} size="xs" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{book.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{book.chapters} 章 · {book.status === 'done' ? '完结' : '连载'}</p>
                <Button asChild variant="link" size="xs" className="mt-1 px-0">
                  <Link to={`/book/${book.id}`}>查看书页</Link>
                </Button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  )
}

function StatsBoard({ books }: { books: Book[] }) {
  const totals = books.reduce(
    (acc, b) => ({ views: acc.views + b.views, chapters: acc.chapters + b.chapters, followers: acc.followers + b.followers }),
    { views: 0, chapters: 0, followers: 0 },
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="总阅读" value={formatCount(totals.views)} icon={<Eye className="size-4" />} />
        <Metric label="总章节" value={formatCount(totals.chapters)} icon={<FileText className="size-4" />} />
        <Metric label="收藏" value={formatCount(totals.followers)} icon={<BookPlus className="size-4" />} />
        <Metric label="作品数" value={formatCount(books.length)} icon={<BarChart3 className="size-4" />} />
      </div>


      {books.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">创建作品后这里会显示数据</p>}
    </div>
  )
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border/70 bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-bold">{value}</p>
    </div>
  )
}

function CreateBookDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (book: Book) => void }) {
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<CategoryId>('玄幻')
  const [tags, setTags] = useState('')
  const [synopsis, setSynopsis] = useState('')
  const [tagline, setTagline] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!title.trim() || busy) return
    const message = bookTitleError(title) ?? synopsisError(synopsis)
    if (message) return toast.error(message)
    setBusy(true)
    const input = {
      title,
      category,
      tags: tags.split(/[,，\s]+/).filter(Boolean).slice(0, 5),
      synopsis: synopsis.trim(),
      tagline,
      coverUrl: coverUrl || undefined,
    }
    try {
      const book = await apiCreateBook(input)
      setTitle('')
      setTags('')
      setSynopsis('')
      setTagline('')
      setCoverUrl('')
      onOpenChange(false)
      onCreated(book)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="">创建新作品</DialogTitle>
          <DialogDescription>创建后可立即发布章节。封面请上传 2:3 的图片，建议 600×900</DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 sm:grid-cols-[160px_1fr]">
          <div className="mx-auto sm:mx-0">
            <ImageUpload value={coverUrl} onChange={setCoverUrl} label="封面" hint="2:3，≤ 4MB" />
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="book-title">书名</Label>
              <Input id="book-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="给你的故事起个名字" maxLength={20} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>分类</Label>
                <Select value={category} onValueChange={(v) => setCategory(v as CategoryId)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="book-tags">标签</Label>
                <Input id="book-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="空格分隔，如：群像 慢热" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="book-tagline">一句话推荐语</Label>
              <Input id="book-tagline" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="会显示在分享海报与推荐位上" maxLength={40} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="book-synopsis">简介（至少 20 字）</Label>
              <Textarea id="book-synopsis" value={synopsis} onChange={(e) => setSynopsis(e.target.value)} rows={3} maxLength={300} />
            </div>
          </div>
        </div>

        <Button onClick={() => void submit()} disabled={title.trim().length < 2 || synopsis.trim().length < 20 || busy}>
          {busy ? '创建中…' : '创建作品'}
        </Button>
      </DialogContent>
    </Dialog>
  )
}
