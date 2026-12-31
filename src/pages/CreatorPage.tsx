import { BarChart3, BookPlus, Eye, FileText, Megaphone, PenLine, Search, X } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { MaterialButton } from '@/components/ui/material-button'
import { TimeAgo } from '@/components/common/TimeAgo'
import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover } from '@/components/common/BookCover'
import { ImageUpload } from '@/components/common/ImageUpload'
import { PromoApplyForm } from '@/components/promo/PromoApplyForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PanelSelect } from '@/components/ui/panel-select'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import type { CategorySetting } from '../../shared/contracts/curation'
import { formatCount } from '@/lib/utils'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { AuthorApplication } from './AuthorApplications'
import { GuideEditor } from './GuideSubmissions'
import { SubmissionPanel } from './SubmissionTools'
import type { PublicationOptions } from '../../shared/contracts/editorial'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { apiCreateBook, apiRequest, getApiToken } from '@/lib/api'
import { ComicEditor } from './ComicEditor'
import { toast } from 'sonner'
import { bookTitleError, synopsisError } from '../../shared/contracts/content-rules.ts'
import type { Book, CategoryId, Chapter } from '@/types'

const ChapterEditor = lazy(() => import('./ChapterEditor'))
const OutlinePanel = lazy(() => import('./OutlinePanel'))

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

  return <Workspace key={me.id} userId={me.id} />
}

function Workspace({ userId }: { userId: string }) {
  const [params, setParams] = useSearchParams()
  const { bookId: focusedId } = useParams()
  const navigate = useNavigate()
  const [review, setReview] = useState(false)
  const [myBooks, setMyBooks] = useState<Book[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading')
  const [revision, setRevision] = useState(0)
  const requestedTab = params.get('tab') ?? ''
  const tab = ['write', 'outline', 'stats', 'submissions', 'promo'].includes(requestedTab) ? requestedTab : 'works'
  const [createOpen, setCreateOpen] = useState(false)
  const bookId = params.get('book')
  const activeBook = myBooks.find((book) => book.id === (focusedId ?? bookId)) ?? (focusedId ? undefined : myBooks[0])
  const draftKey = userId + ':' + activeBook?.id

  function openTab(next: string, id = activeBook?.id) {
    const search = new URLSearchParams()
    if (next !== 'works') search.set('tab', next)
    if (id) search.set('book', id)
    setParams(search, { preventScrollReset: true })
  }

  function selectBook(id: string) {
    if (focusedId) void navigate('/creator/write/' + encodeURIComponent(id))
    else openTab(tab, id)
  }

  useEffect(() => {
    let active = true
    Promise.all([apiRequest<Book[]>('creator/books'), apiRequest<PublicationOptions>('creator/publishing')]).then(([books, policy]) => {
      if (!active) return
      setReview(policy.policy === 'double')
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
    <div data-loading-placeholder={loadState === 'loading' || undefined} className="py-16 text-center" role="status">
      {loadState === 'loading' ? '正在加载作品…' : <Button variant="outline" onClick={() => { setLoadState('loading'); setRevision((r) => r + 1) }}>作品加载失败，重试</Button>}
    </div>
  )
  const writing = !activeBook ? <EmptyState icon="book" title={focusedId ? '作品不存在或不属于当前账号' : '先创建一部作品，再来写章节'}
    action={focusedId ? <Button asChild><Link to="/creator">返回创作中心</Link></Button> : undefined} /> :
    activeBook.format === 'comic' ? <ComicEditor key={draftKey} review={review} draftKey={`${draftKey}:comic`} book={activeBook} books={myBooks} onBookChange={selectBook} onPublished={onPublished} /> :
    <Suspense fallback={<p role="status" data-loading-placeholder="" className="py-10 text-center">正在打开编辑器…</p>}>
      <ChapterEditor key={draftKey} focused={!!focusedId} draftKey={draftKey} book={activeBook} onBookChange={selectBook}
        review={review} onReviewRequired={() => setReview(true)} books={myBooks} onPublished={onPublished} />
    </Suspense>
  if (focusedId) return <div className="mx-auto max-w-5xl px-3 py-6 sm:px-6">
    {activeBook?.format === 'comic' && <Button variant="ghost" asChild><Link to="/creator">返回创作中心</Link></Button>}
    {writing}
  </div>
  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <PageHeading title="创作中心" artwork="creator" description={`我的作品 ${myBooks.length} 部 · 管理章节、草稿与收录资料`}>
        <Button onClick={() => setCreateOpen(true)}>
          <BookPlus className="size-4" />
          创建新作品
        </Button>
      </PageHeading>

      <Tabs className="mt-5" value={tab} onValueChange={next => openTab(next)}>
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="works" className="gap-1.5">
            <FileText className="size-3.5" />
            我的作品
          </TabsTrigger>
          <TabsTrigger value="write" className="gap-1.5">
            <PenLine className="size-3.5" />
            {activeBook?.format === 'comic' ? '上传漫画' : '写章节'}
          </TabsTrigger>
          <TabsTrigger value="outline">卷章管理</TabsTrigger>
          <TabsTrigger value="stats" className="gap-1.5">
            <BarChart3 className="size-3.5" />
            数据看板
          </TabsTrigger>
          <TabsTrigger value="promo" className="gap-1.5">
            <Megaphone className="size-3.5" />
            推广位申请
          </TabsTrigger>
          <TabsTrigger value="submissions">投稿记录</TabsTrigger>
        </TabsList>
        <TabsContent value="outline" className="mt-4">
          <Suspense fallback={<p role="status" data-loading-placeholder="">正在打开目录…</p>}>
            {activeBook ? <OutlinePanel key={activeBook.id} book={activeBook} books={myBooks} onBookChange={selectBook} review={review} onChanged={() => setRevision(value => value + 1)} />
              : <EmptyState icon="book" title="创建作品后可在这里管理卷章" />}
          </Suspense>
        </TabsContent>
        <TabsContent value="submissions" className="mt-4">
          {activeBook ? <SubmissionPanel key={activeBook.id} book={activeBook} books={myBooks} onBookChange={selectBook} />
            : <EmptyState icon="book" title="创建作品后可在这里查看投稿进度" />}
        </TabsContent>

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
            <CreatorWorks books={myBooks} onWrite={id => openTab('write', id)} />
          )}
        </TabsContent>

        {/* 写作 */}
        <TabsContent value="write" className="mt-4">
          {writing}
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
        openTab('write', book.id)
      }} />
    </div>
  )
}

const workFormats = [['', '全部'], ['novel', '小说'], ['comic', '漫画']] as const
const statusLabels = { serial: '连载中', done: '已完结' }
const workStatuses = [
  { value: '', label: '全部状态' },
  ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
]

function CreatorWorks({ books, onWrite }: { books: Book[]; onWrite: (id: string) => void }) {
  const searchField = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [format, setFormat] = useState('')
  const [status, setStatus] = useState('')
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const filtering = Boolean(terms.length || format || status)
  const matches = filtering ? books.filter(book => {
    if (status && book.status !== status) return false
    // 与书库和写作入口一致，插画小说及旧版未标形式的作品都归入小说。
    if (format && (book.format === 'comic' ? 'comic' : 'novel') !== format) return false
    if (!terms.length) return true
    const text = [book.title, book.category, ...book.tags].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  }) : books

  function clearSearch() {
    setQuery('')
    searchField.current?.focus()
  }

  function resetFilters() {
    setFormat('')
    setStatus('')
    clearSearch()
  }

  return <section aria-label="我的作品列表" className="space-y-3">
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <div role="search" aria-label="作品检索" className="relative w-full min-w-0 sm:max-w-sm sm:flex-[1_1_16rem]">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={searchField} type="search" aria-label="搜索我的作品" autoComplete="off" spellCheck={false}
          placeholder="书名、分类或标签，用空格分隔" value={query} onChange={event => setQuery(event.target.value)}
          className="h-10 rounded-full [&>input]:h-full [&>input]:px-10 [&>input]:text-sm" />
        {query && <Button variant="ghost" size="icon-sm" aria-label="清空搜索" onClick={clearSearch}
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full"><X /></Button>}
      </div>
      <SegmentedControl role="group" aria-label="作品形式" className="expressive-group">
        {workFormats.map(([value, label]) => <SegmentedControlItem key={value}
          data-checked={format === value ? '' : undefined} aria-pressed={format === value}
          onClick={() => setFormat(value)}>{label}</SegmentedControlItem>)}
      </SegmentedControl>
      <PanelSelect compact label="连载状态" value={status} onChange={setStatus} items={workStatuses} />
      <div className="flex w-full items-center justify-between gap-2 sm:ml-auto sm:w-auto">
        <p role="status" className="text-sm text-muted-foreground tabular-nums">
          {filtering ? '找到' : '共'} {matches.length} 部作品
        </p>
        <Button size="sm" variant="ghost" disabled={!query && !format && !status} onClick={resetFilters}>重置筛选</Button>
      </div>
    </div>
    {!matches.length ? <EmptyState icon="search" title="没有匹配的作品" description="换个关键词，或重置筛选查看全部作品。" /> :
      <div className="grid gap-3 md:grid-cols-2">
        {matches.map(book => <CreatorWorkCard key={book.id} book={book} onWrite={onWrite} />)}
      </div>}
  </section>
}

const CreatorWorkCard = memo(function CreatorWorkCard({ book, onWrite }: { book: Book; onWrite: (id: string) => void }) {
  return <div data-book-card="" className="flex min-w-0 gap-3.5 rounded-lg border border-border/70 bg-card p-4">
    <BookCover book={book} size="sm" zoom />
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <Link to={`/book/${book.id}`} className="truncate text-base font-bold hover:text-primary">{book.title}</Link>
        <span className="max-w-1/2 shrink-0 truncate rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{book.category}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{book.synopsis}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>{book.format === 'comic' ? `漫画 · ${book.chapters} 话 · ${book.pageCount ?? 0} 页` : `${book.chapters} 章`}</span>
        <span>{statusLabels[book.status]}</span>
        <span>{formatCount(book.views)} 阅读</span>
        <span>更新于 <TimeAgo date={book.updatedAt} /></span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <GuideEditor book={book} />
        <Button size="xs" onClick={() => onWrite(book.id)}>
          <PenLine className="size-3" />
          {book.format === 'comic' ? '上传漫画' : '写章节'}
        </Button>
        <Button asChild size="xs" variant="outline">
          <Link to={`/book/${book.id}`}>查看书页</Link>
        </Button>
      </div>
    </div>
  </div>
})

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
  const [categories, setCategories] = useState<CategorySetting[]>([])
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    void apiRequest<CategorySetting[]>('categories', 'GET', undefined, controller.signal).then(items => {
      if (controller.signal.aborted) return
      const parents = new Set(items.map(item => item.parent))
      const enabled = items.filter(item => item.enabled && !parents.has(item.id) && (!item.parent || items.some(parent => parent.id === item.parent && parent.enabled)))
      setCategories(enabled)
      setCategory(current => enabled.some(item => item.id === current) ? current : enabled[0]?.id ?? '')
    }).catch(() => { if (!controller.signal.aborted) toast.error('暂时无法读取作品分类，请重新打开创建窗口') })
    return () => controller.abort()
  }, [open])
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
                <PanelSelect label="分类" value={category} onChange={next => setCategory(next as CategoryId)}
                  items={categories.map(item => ({ value: item.id, label: item.parent ? item.parent + ' · ' + item.id : item.id }))} />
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

        <Button onClick={() => void submit()} disabled={!categories.length || !category || title.trim().length < 2 || synopsis.trim().length < 20 || busy}>
          {busy ? '创建中…' : '创建作品'}
        </Button>
      </DialogContent>
    </Dialog>
  )
}
