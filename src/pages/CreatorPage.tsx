import { BarChart3, BookPlus, Eye, FileText, Megaphone, PenLine, Save, Send } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { MaterialButton } from '@/components/ui/material-button'
import { useConfirmation } from '@/components/ui/use-confirmation'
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
import { GuideEditor, GuideQueue } from './GuideSubmissions'
import { readDraft, useBookService, type Draft } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { ApiError, apiCreateBook, apiPublishChapter, apiRequest, getApiToken } from '@/lib/api'
import { DraftTools } from './DraftTools'
import { ManuscriptBox } from './ManuscriptBox'
import { ChapterHistory } from './ChapterHistory'
import { ComicEditor } from './ComicEditor'
import { toast } from 'sonner'
import { bookTitleError, chapterContentError, synopsisError } from '../../shared/contracts/content-rules.ts'
import type { Book, CategoryId, Chapter } from '@/types'

export default function CreatorPage() {
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  if (me?.role === 'reader') return <AuthorApplication key={me.id} />
  if (!me) {
    return (
      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
        <PageHeading artwork="creator" title="创作中心" description="注册后可直接阅读，无需邀请码。登录后提交创作计划，由网站管理员审核作者资格。">
          <MaterialButton className="breeze-m3" onClick={() => setAuthOpen(true)}>登录 / 注册</MaterialButton>
          <Button variant="outline" asChild><Link to="/standards">收录公约</Link></Button>
        </PageHeading>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {[
            ['申请作者认证', '提交创作计划或原创试读片段，审核结果会发到通知中心。'],
            ['创建作品', '填写书名、简介和分类，保存草稿，预览章节。'],
            ['完善阅读导引', '补充作品路线与人物初登场章节，导引核查通过后公开。'],
          ].map(([title, text], index) => <li key={title} className="rounded-2xl bg-muted/60 p-5">
            <h2 className="font-semibold"><span className="me-3 text-sm text-primary">0{index + 1}</span>{title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p>
          </li>)}
        </ol>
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
    apiRequest<Book[]>('creator/books').then((books) => {
      if (!active) return
      setMyBooks(books)
      setLoadState('ready')
    }).catch(() => { if (active) setLoadState('error') })
    return () => { active = false }
  }, [revision])

  function onPublished(_chapter: Chapter) {
    const session = getApiToken()
    void apiRequest<Book[]>('creator/books').then(books => {
      if (session === getApiToken()) setMyBooks(books)
    }).catch(() => toast.warning('章节已发布，作品数据请稍后刷新'))
  }

  if (loadState !== 'ready') return (
    <div className="py-16 text-center" role="status">
      {loadState === 'loading' ? '正在加载作品…' : <Button variant="outline" onClick={() => { setLoadState('loading'); setRevision((r) => r + 1) }}>作品加载失败，重试</Button>}
    </div>
  )
  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <PageHeading title="创作中心" artwork="creator" description={`我的作品 ${myBooks.length} 部 · 管理章节、草稿与收录资料`}>
        <Button onClick={() => setCreateOpen(true)}>
          <BookPlus className="size-4" />
          创建新作品
        </Button>
      </PageHeading>

      <Tabs className="mt-5" value={tab} onValueChange={setTab}>
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="works" className="gap-1.5">
            <FileText className="size-3.5" />
            我的作品
          </TabsTrigger>
          <TabsTrigger value="write" className="gap-1.5">
            <PenLine className="size-3.5" />
            {activeBook?.format === 'comic' ? '上传漫画' : '写章节'}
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
          {admin && <TabsTrigger value="guides">收录核查</TabsTrigger>}
          {admin && <TabsTrigger value="tieba">吧友审核</TabsTrigger>}
        </TabsList>
        {admin && <TabsContent value="applications" className="mt-4"><ReviewQueue kind="author" /></TabsContent>}
        {admin && <TabsContent value="guides" className="mt-4"><GuideQueue /></TabsContent>}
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
                <div key={b.id} data-book-card="" className="flex gap-3.5 rounded-lg border border-border/70 bg-card p-4">
                  <BookCover book={b} size="sm" zoom />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link to={`/book/${b.id}`} className="truncate text-base font-bold hover:text-primary">
                        {b.title}
                      </Link>
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{b.category}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{b.synopsis}</p>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                      <span>{b.format === 'comic' ? `漫画 · ${b.chapters} 话 · ${b.pageCount ?? 0} 页` : `${b.chapters} 章`}</span>
                      <span>{formatCount(b.views)} 阅读</span>
                      <span>更新于 <TimeAgo date={b.updatedAt} /></span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <GuideEditor book={b} />
                      <Button
                        size="xs"
                        onClick={() => {
                          setBookId(b.id)
                          setTab('write')
                        }}
                      >
                        <PenLine className="size-3" />
                        {b.format === 'comic' ? '上传漫画' : '写章节'}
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
          ) : activeBook.format === 'comic' ? (
            <ComicEditor key={draftKey} draftKey={`${draftKey}:comic`} book={activeBook} books={myBooks} onBookChange={setBookId} onPublished={onPublished} />
          ) : (
            <div className="space-y-6"><ChapterEditor key={draftKey} draftKey={draftKey} book={activeBook} onBookChange={setBookId}
              books={myBooks} onPublished={onPublished} /><ChapterHistory key={activeBook.id} bookId={activeBook.id} /></div>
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

function measureManuscript(content: string) {
  return {
    words: countWords(content),
    paragraphs: content.split(/\n\s*\n|\n/).filter((part) => part.trim()).length,
  }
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
  const { ask, confirmation } = useConfirmation()
  const [draft] = useState(() => readDraft(draftKey))
  const pending = useRef<Draft | undefined>(draft)
  const [publicationPending, setPublicationPending] = useState(!!draft?.requestId)
  const [session] = useState(getApiToken)
  const path = 'creator/drafts/' + encodeURIComponent(bookId)
  const [sync, setSync] = useState<'loading' | 'offline' | 'dirty' | 'saving' | 'saved' | 'conflict'>('loading')
  const [remote, setRemote] = useState<Draft | null>(null)
  const version = useRef(draft?.baseVersion ?? null)
  const busy = useRef(false)
  const edited = useRef(false)
  const alive = useRef(true)
  const [publishing, setPublishing] = useState(false)
  const [title, setTitle] = useState(draft?.title ?? '')
  const [content, setContent] = useState(draft?.content ?? '')
  const [savedAt, setSavedAt] = useState<string | null>(draft?.updatedAt ?? null)
  const measuredContent = useRef(draft?.content ?? '')
  const [stats, setStats] = useState(() => measureManuscript(measuredContent.current))

  function refreshStats(nextContent: string) {
    if (nextContent === measuredContent.current) return
    measuredContent.current = nextContent
    const measured = measureManuscript(nextContent)
    setStats(previous => previous.words === measured.words && previous.paragraphs === measured.paragraphs ? previous : measured)
  }

  function save(synced = false) {
    refreshStats(content)
    const updatedAt = new Date().toISOString()
    try {
      const previous = pending.current
      const requestId = previous?.title === title && previous.content === content ? previous.requestId : undefined
      pending.current = { title, content, updatedAt, requestId, baseVersion: version.current, synced }
      useBookService.getState().saveDraft(draftKey, pending.current)
      setSavedAt(updatedAt)
    } catch {
      setSavedAt(null)
      toast.error('未能保存本机草稿，请先备份正文')
    }
  }

  function change(nextTitle: string, nextContent: string) {
    if (pending.current?.requestId) return
    edited.current = true
    setTitle(nextTitle)
    setContent(nextContent)
    setSavedAt(null)
    setSync(previous => previous === 'saved' ? 'dirty' : previous)
  }

  function adopt(value: Draft | null) {
    setPublicationPending(false)
    version.current = value?.updatedAt ?? null
    edited.current = false
    setTitle(value?.title ?? '')
    setContent(value?.content ?? '')
    setSavedAt(value?.updatedAt ?? null)
    refreshStats(value?.content ?? '')
    pending.current = value ? { ...value, baseVersion: value.updatedAt, synced: true } : undefined
    try {
      if (pending.current) useBookService.getState().saveDraft(draftKey, pending.current)
      else useBookService.getState().clearDraft(draftKey)
    } catch { toast.warning('本机副本更新失败') }
    setSync('saved')
  }

  const reconcile = useEffectEvent((value: Draft | null) => {
    const prior = pending.current
    if (!edited.current && !prior?.requestId && (!prior || prior.synced)) return adopt(value)
    if (prior?.requestId) {
      setRemote(value)
      setSync('conflict')
    } else if (value && value.title === title && value.content === content) {
      version.current = value.updatedAt
      save(true)
      setSync('saved')
    } else if ((value?.updatedAt ?? null) !== version.current || prior?.requestId) {
      setRemote(value)
      setSync('conflict')
    } else setSync('dirty')
  })

  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    if (session === getApiToken()) {
      void apiRequest<Draft | null>(path, 'GET', undefined, controller.signal).then(value => {
        if (!controller.signal.aborted) reconcile(value)
      }).catch(() => { if (!controller.signal.aborted) setSync('offline') })
    }
    return () => { controller.abort(); alive.current = false }
  }, [path, refresh, session])

  function retry() {
    setSync('loading')
    setRefresh(previous => previous + 1)
  }

  useEffect(() => {
    if (sync !== 'offline') return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [sync])

  const acknowledge = useEffectEvent((result: Draft) => {
    version.current = result.updatedAt
    const matches = result.title === title && result.content === content
    edited.current = !matches
    save(matches)
    setSync(matches ? 'saved' : 'dirty')
  })

  useEffect(() => {
    if (sync !== 'dirty' || publishing || pending.current?.requestId) return
    const timer = window.setTimeout(() => {
      if (busy.current || session !== getApiToken()) return
      busy.current = true
      setSync('saving')
      void apiRequest<Draft>(path, 'PUT', { title, content, baseVersion: version.current }).then(value => {
        if (alive.current && session === getApiToken()) acknowledge(value)
      }).catch(error => {
        if (!alive.current || session !== getApiToken()) return
        if (error instanceof ApiError && error.code === 'DRAFT_CONFLICT') retry()
        else setSync('offline')
      }).finally(() => { busy.current = false })
    }, 1600)
    return () => window.clearTimeout(timer)
  }, [sync, title, content, path, publishing, session])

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
    if (publishing || busy.current || sync === 'loading' || (sync === 'conflict' && !pending.current?.requestId) || session !== getApiToken() || !title.trim() || !content.trim()) return
    const message = chapterContentError(content)
    if (message) return toast.error(message)
    const previous = pending.current
    const existingId = previous?.title === title && previous.content === content ? previous.requestId : undefined
    const requestId = existingId ?? crypto.randomUUID()
    busy.current = true
    save()
    setPublishing(true)
    try {
      if (!existingId) {
        const result = await apiRequest<Draft>(path, 'PUT', { title: title.trim(), content, baseVersion: version.current })
        version.current = result.updatedAt
      }
      if (!alive.current || session !== getApiToken()) throw new Error('登录账号或作品已更改')
      pending.current = { title, content, requestId, updatedAt: new Date().toISOString(), baseVersion: version.current }
      setPublicationPending(true)
      useBookService.getState().saveDraft(draftKey, pending.current)
      const chapter = await apiPublishChapter(bookId, title.trim(), content, requestId)
      const store = useBookService.getState()
      try {
        if (readDraft(draftKey)?.requestId === requestId) store.clearDraft(draftKey)
      } catch { toast.warning('章节已发布，本机草稿未能清除') }
      if (!alive.current || session !== getApiToken()) return
      onPublished(chapter)
      pending.current = undefined
      setPublicationPending(false)
      version.current = null
      edited.current = false
      setSync('saved')
      setTitle('')
      setContent('')
      refreshStats('')
      setSavedAt(null)
      toast.success('章节已发布', { description: chapter.title })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DRAFT_CONFLICT') retry()
      else setSync('offline')
      toast.error('未确认发布，请先核对目录', { description: err instanceof Error ? err.message : '请稍后重试' })
    } finally {
      busy.current = false
      setPublishing(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      {confirmation}
      <div className="rounded-lg border border-border/70 bg-card p-5">
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <div className="space-y-1.5">
            <Label>作品</Label>
            <Select value={bookId} disabled={publishing} onValueChange={onBookChange}>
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
            <Input disabled={publishing || publicationPending} id="ch-title" value={title} onChange={(event) => change(event.target.value, content)} placeholder="如：第一章 山中一日" maxLength={80} />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div role="status" className="text-xs text-muted-foreground">
            {{ loading: '核对云端草稿中…', saving: '同步中…', dirty: '待同步', conflict: '版本冲突', saved: '已与云端同步', offline: '云端同步中断' }[sync]}
            {sync === 'offline' && <Button variant="link" size="xs" onClick={retry} disabled={publishing}>重新同步</Button>}
          </div>
          <DraftTools path={path} title={title} content={content} disabled={publishing || sync === 'loading' || sync === 'conflict'} onRestore={change} />
        </div>
        {sync === 'conflict' && <div className="mt-3 rounded-lg border p-4 text-sm" role="alert">
          <strong>本机和云端的草稿不同，请先核对版本和已发布目录。</strong>
          <p className="mt-2">{remote ? `云端 · ${remote.title || '无标题'}` : '云端没有这份草稿，可能已发布或删除。'}</p>
          <pre className="my-2 max-h-48 overflow-auto font-sans whitespace-pre-wrap">{remote?.content}</pre>
          <div className="flex flex-wrap gap-2">
            {publicationPending ? <Button size="sm" disabled={publishing} onClick={publish}>核对原发布请求</Button> :
              <Button size="sm" onClick={() => { version.current = remote?.updatedAt ?? null; save(); setSync('dirty') }}>保留本机并同步</Button>}
            <Button size="sm" variant="outline" disabled={publishing || publicationPending} onClick={() => ask({ title: '放弃本机修改？', description: '将以云端草稿为准，未同步的修改将丢失。', action: '放弃修改', destructive: true }, () => adopt(remote))}>放弃本机修改</Button>
          </div>
        </div>}
        <Textarea
          disabled={publishing || publicationPending}
          value={content}
          onChange={(event) => change(title, event.target.value)}
          placeholder="在这里写作。每行一段，发布时会自动按段落切分。"
          rows={18}
          className="mt-4 resize-y text-base leading-relaxed"
        />
        {publicationPending && <p className="mt-2 text-sm text-muted-foreground" role="status">上次发布尚未确认，正文已暂时锁定。点击核对并重试，将沿用原请求避免重复发布。</p>}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {stats.words} 字 · {stats.paragraphs} 段
            {savedAt && <span className="ml-2">草稿已保存 <TimeAgo date={savedAt} /></span>}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => save(sync === 'saved')} disabled={publishing}>
              <Save className="size-3.5" />
              保存草稿
            </Button>
            <Button size="sm" disabled={publishing || ['loading', 'saving', 'conflict'].includes(sync) || !title.trim() || !content.trim()} onClick={publish}>
              <Send className="size-3.5" />
              {publishing ? '发布中…' : publicationPending ? '核对并重试原请求' : '发布章节'}
            </Button>
          </div>
        </div>
      </div>

      <aside className="space-y-4">
        <ManuscriptBox bookId={bookId} title={title} content={content} disabled={publishing || publicationPending || ['loading', 'conflict'].includes(sync)} onRestore={change} onPublished={onPublished} />
        <div className="rounded-lg border border-border/70 bg-card p-4">
          <h3 className="text-base font-bold">发布提示</h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
            <li>· 每行会成为一个段落，阅读页支持点击段落发段评。</li>
            <li>· 发布后可以在书页与阅读页立即看到。</li>
            <li>· 云端保留最近 20 次修订。</li>
          </ul>
        </div>
        {book && (
          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">当前作品</h3>
            <div className="mt-3 flex gap-3">
              <BookCover book={book} size="xs" zoom />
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
  const [format, setFormat] = useState<'novel' | 'comic'>('novel')
  const [tags, setTags] = useState('')
  const [contentHints, setContentHints] = useState('')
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
      format,
      category,
      tags: [...new Set([...tags.split(/[,，\s]+/).filter(Boolean).map(tag => tag.slice(0, 20)),
        ...contentHints.split(/[,，\s]+/).filter(Boolean).map(hint => `提示·${hint}`.slice(0, 20))])].slice(0, 7),
      synopsis: synopsis.trim(),
      tagline,
      coverUrl: coverUrl || undefined,
    }
    try {
      const book = await apiCreateBook(input)
      setFormat('novel')
      setTitle('')
      setTags('')
      setContentHints('')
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
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="作品形式">
              {(['novel', 'comic'] as const).map(kind => <Button key={kind} disabled={busy} aria-pressed={format === kind}
                variant={format === kind ? 'default' : 'secondary'} onClick={() => setFormat(kind)}>{kind === 'comic' ? '漫画' : '小说'}</Button>)}
            </div>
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
              <Label htmlFor="book-content-hints">内容提示（可选）</Label>
              <Input id="book-content-hints" value={contentHints} onChange={event => setContentHints(event.target.value)} placeholder="如：暴力描写 悲伤情节，空格分隔" />
              <p className="text-xs text-muted-foreground">提示、标签与分类合计最多 8 个，每个最多 20 字。</p>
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
