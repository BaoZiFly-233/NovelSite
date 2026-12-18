import { BookMarked, BookOpen, History, Library, NotebookPen, Pin, Trash2, ChartNoAxesColumn, ArrowUpRight } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { GuestShelfIntro } from '@/components/common/GuestShelfIntro'
import { useRouteNavigate } from '@/lib/route-motion'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useEffect, useMemo, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover } from '@/components/common/BookCover'
import { ShelfPreferencesDialog } from '@/components/book/ShelfPreferencesDialog'
import { Input } from '@/components/ui/input'
import { readingStates } from '../../shared/contracts/library'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Meter, MeterIndicator, MeterTrack } from '@/components/ui/meter'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn, formatMinutes } from '@/lib/utils'
import { loadLibrary, loadLibraryDetails, useBookService, type LibraryBook as Summary } from '@/services/book.service'
import { apiRequest, publicRequest } from '@/lib/api'
import { recentReading, useReaderService } from '@/services/reader.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import type { HistoryItem, ReadProgress, ShelfItem } from '@/types'
import { useMounted } from '@/hooks/use-mounted'
import './shelf.css'

const emptyBooks: Summary[] = []

function positionLabel(book: Summary, progress: ReadProgress) {
  const unit = book.format === 'comic' ? `话 · 第 ${(progress.paraIndex ?? 0) + 1} 页` : '章'
  return `第 ${progress.chapterIndex + 1} ${unit}`
}

function ShelfCard({ item, book, groups }: { item: ShelfItem; book: Summary; groups: string[] }) {
  const busy = useBookService((state) => state.busy[book.id])
  const p = useReaderService((s) => s.progress[book.id])
  const total = Math.max(1, book.chapters)
  const pct = p ? Math.min(100, Math.round(((p.chapterIndex + (p.percent ?? 0) / 100) / total) * 100)) : 0
  const target = p?.chapterId ?? book.firstChapterId

  return (
    <div data-book-card="" className="shelf-entry group flex min-w-0 gap-4 p-4">
      <BookCover book={book} size="md" zoom />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1.5">
          <Link to={`/book/${book.id}`} className="truncate text-base font-bold hover:text-primary">
            {book.title}
          </Link>
          {!!item.revised && item.revisedChapterId && <Link className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary" to={`/read/${book.id}/${item.revisedChapterId}`}>{item.revised} 章修订</Link>}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {book.author} · {book.status === 'done' ? '完结' : `连载 ${book.chapters} ${book.format === 'comic' ? '话' : '章'}`}
        </p>
        <p className="mt-2 truncate text-xs text-primary">{item.groupName && item.groupName + ' · '}{readingStates[item.readingState ?? 'planned']}{item.notify === false && ' · 已静音'}</p>
        <div className="mt-2">
          <Meter value={pct} className="gap-0" aria-label={`阅读进度 ${pct}%`}>
            <MeterTrack className="h-1 rounded-full">
              <MeterIndicator className="rounded-full" />
            </MeterTrack>
          </Meter>
          <p className="mt-1 text-[11px] text-muted-foreground">{p ? `读至${positionLabel(book, p)} · ${pct}%` : '尚未开始'}{item.unread != null && (item.unread ? ` · ${item.unread} 未读` : ' · 已追平')}</p>
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-0.5 pt-2">
          {target ? (
            <Button asChild size="sm" className="rounded-full">
              <Link to={`/read/${book.id}/${target}`}><BookOpen />{p ? '继续' : '开始'}</Link>
            </Button>
          ) : (
            <Button asChild size="xs" variant="outline">
              <Link to={`/book/${book.id}`}>查看</Link>
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn('ml-auto rounded-full text-muted-foreground', item.pinned && 'bg-primary/10 text-primary')}
            title={item.pinned ? '取消置顶' : '置顶'}
            aria-pressed={!!item.pinned}
            disabled={busy}
            onClick={() => useBookService.getState().changeShelf(book.id, item.pinned ? 'unpin' : 'pin')}
            aria-label={item.pinned ? '取消置顶' : '置顶'}
          >
            <Pin className="size-3.5" />
          </Button>
          <ShelfPreferencesDialog item={item} title={book.title} groups={groups} />
          <Button
            variant="ghost"
            size="icon-sm"
            title="移出书架"
            className="rounded-full text-muted-foreground hover:text-destructive"
            disabled={busy}
            onClick={() => useBookService.getState().changeShelf(book.id, 'remove')}
            aria-label="移出书架"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  )
}

export function HistoryRow({ item, book }: { item: HistoryItem; book?: Summary }) {
  if (!book) return null
  const target = item.chapterId
  return (
    <div data-book-card="" className="flex items-center gap-3 border-b border-border/50 p-3 transition-colors last:border-b-0 hover:bg-muted/40">
      <BookCover book={book} size="xs" zoom />
      <Link to={target ? `/read/${book.id}/${target}` : `/book/${book.id}`} className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{book.title}</p>
        <p className="truncate text-xs text-muted-foreground">{item.chapterTitle}</p>
      </Link>
      <span className="shrink-0 text-[11px] text-muted-foreground"><TimeAgo date={item.at} /></span>
    </div>
  )
}

function Collection({ entries }: { entries: { item: ShelfItem; book: Summary }[] }) {
  const [search, setSearch] = useState('')
  const [state, setState] = useState('')
  const [group, setGroup] = useState('')
  const [tag, setTag] = useState('')
  const groups = useMemo(() => [...new Set(entries.flatMap(({ item }) => item.groupName ? [item.groupName] : []))].sort(), [entries])
  const tags = useMemo(() => [...new Set(entries.flatMap(({book}) => book.tags ?? []))].sort(), [entries])
  const selected = groups.includes(group) ? group : ''
  const selectedTag = tags.includes(tag) ? tag : ''
  const keyword = search.trim().toLowerCase()
  const results = entries.filter(({ item, book }) => (!selected || selected === item.groupName) &&
    (!state || item.readingState === state) && (!selectedTag || book.tags?.includes(selectedTag)) &&
    (!keyword || [book.title, book.author, book.category, item.groupName, ...book.tags ?? []].some(value => value?.toLowerCase().includes(keyword))))
  const control = 'h-10 min-w-0 max-w-full flex-1 rounded-full border bg-card px-3 text-sm sm:max-w-44'
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2" role="search" aria-label="搜索我的收藏">
      <div className="w-full sm:w-64"><Input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="搜索收藏" placeholder="书名、作者或标签" /></div>
      <select aria-label="收藏分组" className={control} value={selected} onChange={event => setGroup(event.target.value)}>
        <option value="">所有分组</option>{groups.map(name => <option key={name}>{name}</option>)}
      </select>
      <select aria-label="阅读状态" className={control} value={state} onChange={event => setState(event.target.value)}>
        <option value="">所有状态</option>{Object.entries(readingStates).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
      <select aria-label="作品标签" className={control} value={selectedTag} onChange={event => setTag(event.target.value)}>
        <option value="">所有标签</option>{tags.map(name => <option key={name}>{name}</option>)}
      </select>
      {(keyword || selected || selectedTag || state) && <Button variant="ghost" onClick={() => { setSearch(''); setGroup(''); setState(''); setTag('') }}>重置</Button>}
    </div>
    {!results.length && <p className="py-10 text-center text-muted-foreground" role="status">没有匹配的收藏，试试调整筛选条件。</p>}
    <div data-cover-area="shelf" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {results.map(({ item, book }) => <ShelfCard key={book.id} item={item} book={book} groups={groups} />)}
    </div>
  </div>
}

export default function ShelfPage() {
  const me = useCurrentUser()
  return <LibraryPage key={me?.id} />
}

function ResumeBook({ book, chapterId, chapterTitle, at }: { book: Summary; chapterId: string; chapterTitle: string; at: string }) {
  const progress = useReaderService(state => state.progress[book.id])
  return (
    <section data-book-card="" data-cover-area="resume" aria-label="最近阅读" className="flex min-w-0 items-center gap-4 p-4 sm:gap-6 sm:p-6">
      <BookCover book={book} size="md" zoom priority />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">最近阅读 · <TimeAgo date={at} /></p>
        <h2 className="mt-2 truncate text-xl font-bold sm:text-2xl"><Link to={`/book/${book.id}`}>{book.title}</Link></h2>
        <p className="mt-1 truncate text-sm text-muted-foreground">{book.format === 'comic' && progress?.chapterId === chapterId ? positionLabel(book, progress) : chapterTitle}</p>
        <Button asChild className="mt-4 rounded-full px-5"><Link to={`/read/${book.id}/${chapterId}`}><BookOpen />继续阅读</Link></Button>
      </div>
    </section>
  )
}

function ResumePlaceholder({ retry, initial }: { retry?: () => void; initial?: boolean }) {
  return <div data-loading-placeholder="" data-resume-pending={initial || undefined} className="flex h-[164px] items-center gap-4 rounded-2xl bg-muted p-4 sm:h-[180px] sm:p-6" role="status">
    {retry ? <Button variant="outline" onClick={retry}>最近阅读加载失败，重试</Button> : <>
      <span className="h-[132px] w-[88px] animate-pulse rounded-lg bg-primary/10" />
      <span className="text-sm text-muted-foreground">正在加载最近阅读…</span>
    </>}
  </div>
}

function GuestShelf() {
  const navigate = useRouteNavigate()
  const progress = useReaderService(state => state.progress)
  const [book, setBook] = useState<Summary>()
  const [failed, setFailed] = useState<string>()
  const [revision, setRevision] = useState(0)
  const ready = useBookService(state => state.status === 'ready')
  const latest = Object.entries(progress).filter(([, item]) => item?.chapterId).sort(([, first], [, second]) => +new Date(second.at) - +new Date(first.at))[0]
  const bookId = latest?.[0]
  useEffect(() => {
    if (!bookId || !ready) return
    const controller = new AbortController()
    void publicRequest<{ book: Summary }>(`books/${encodeURIComponent(bookId)}`, 'GET', controller.signal)
      .then(result => { if (!controller.signal.aborted) setBook(result.book) })
      .catch(() => { if (!controller.signal.aborted) setFailed(bookId) })
    return () => controller.abort()
  }, [bookId, ready, revision])
  const resume = latest?.[1]
  return <div className="shelf-page breeze-m3 mx-auto max-w-3xl space-y-5 px-4 py-6 sm:p-10">
    {!ready && !bookId && <ResumePlaceholder initial />}
    {bookId && resume?.chapterId && (book?.id === bookId
      ? <ResumeBook book={book} chapterId={resume.chapterId} chapterTitle={`本机记录 · ${positionLabel(book, resume)}`} at={resume.at} />
      : <ResumePlaceholder retry={failed === bookId ? () => { setFailed(undefined); setRevision(value => value + 1) } : undefined} />)}
    <GuestShelfIntro onLogin={() => useUIStore.getState().setAuthOpen(true)} onBrowse={() => navigate('/browse')} />
  </div>
}

function LibraryPage() {
  const cached = useBookService((state) => state.libraryBooks)
  const [failedIds, setFailedIds] = useState<string>()
  const [revision, setRevision] = useState(0)
  const status = useBookService((state) => state.status)
  const detailsStatus = useBookService((state) => state.detailsStatus)
  const shelf = useBookService((s) => s.shelf)
  const history = useBookService((s) => s.history)
  const bookmarks = useReaderService((s) => s.bookmarks)
  const notes = useReaderService((s) => s.notes)
  const readingLog = useReaderService((s) => s.readingLog)
  const me = useCurrentUser()
  const [tab, setTab] = useState('shelf')
  const libraryIds = [...new Set([...shelf, ...history, ...bookmarks, ...notes].map((item) => item.bookId))].sort().join(',')
  const owner = me?.id
  const ready = cached && cached.owner === owner && cached.ids === libraryIds
  const books = ready ? cached.books : emptyBooks

  useEffect(() => {
    if (!owner || detailsStatus !== 'idle') return
    void loadLibraryDetails()
  }, [owner, detailsStatus])

  useEffect(() => {
    if (!owner || status !== 'ready' || detailsStatus !== 'ready' || !libraryIds) return
    let active = true
    apiRequest<Summary[]>('me/library/books').then((data) => {
      if (!active) return
      setFailedIds(undefined)
      useBookService.setState({ libraryBooks: { owner, ids: libraryIds, books: data } })
    }).catch(() => { if (active) setFailedIds(libraryIds) })
    return () => { active = false }
  }, [owner, revision, libraryIds, status, detailsStatus])

  const byId = useMemo(() => new Map(books.map(book => [book.id, book])), [books])
  const lastRead = history.find(item => item.chapterId && byId.has(item.bookId))
  const lastBook = lastRead && byId.get(lastRead.bookId)
  const shelfBooks = useMemo(
    () =>
      shelf
        .map((item) => ({ item, book: byId.get(item.bookId) }))
        .filter((x): x is { item: (typeof shelf)[number]; book: NonNullable<typeof x.book> } => !!x.book)
        .sort((a, b) => Number(!!b.item.pinned) - Number(!!a.item.pinned)),
    [shelf, byId],
  )
  const mounted = useMounted()
  const week = recentReading(mounted ? readingLog : {}, 7)
  const total = week.reduce((n, d) => n + d.minutes, 0)
  const max = Math.max(60, ...week.map((d) => d.minutes))
  const today = week[week.length - 1]?.minutes ?? 0

  if (me && (status === 'error' || detailsStatus === 'error' || failedIds === libraryIds)) return (
    <div className="py-16 text-center"><Button variant="outline" onClick={() => {
      setFailedIds(undefined)
      if (status === 'error') void loadLibrary()
      if (detailsStatus === 'error') void loadLibraryDetails(true)
      setRevision((value) => value + 1)
    }}>书架加载失败，重试</Button></div>
  )
  if (!me) return <GuestShelf />
  const loading = status === 'loading' || detailsStatus !== 'ready' || (!!libraryIds && !ready)

  return (
    <div className="shelf-page breeze-m3 mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-9">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl"><span className="shelf-mark"><Library aria-hidden="true" /></span>我的书架</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {loading ? '正在加载书架…' : `${shelfBooks.length} 本收藏 · ${bookmarks.length} 个书签 · ${notes.length} 条笔记`}
          </p>
        </div>
        <Button className="rounded-full px-5" asChild><Link to="/browse">去书库<ArrowUpRight /></Link></Button>
      </header>

      {/* 阅读统计 */}
      <section className="shelf-overview mb-6 grid md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        {loading ? <ResumePlaceholder /> : lastBook && lastRead?.chapterId ? <ResumeBook book={lastBook} chapterId={lastRead.chapterId} chapterTitle={lastRead.chapterTitle} at={lastRead.at} /> :
          <div className="flex flex-col items-start justify-center gap-4 p-6">
            <h2 className="text-xl font-bold">今天读点什么？</h2>
            <Button asChild className="rounded-full"><Link to="/community"><BookMarked />逛逛主题书单</Link></Button>
          </div>}
        <div className="shelf-week p-5 sm:px-6">
          <h2 className="flex items-center gap-2 text-base font-bold"><ChartNoAxesColumn className="size-5 text-primary" aria-hidden="true" />近七天阅读</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            共 {formatMinutes(total)} · 今日 {formatMinutes(today)}
          </p>
          <div className="mt-3 flex h-20 items-end gap-2">
            {week.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                <div
                  className={cn('w-full max-w-7 rounded-full transition-[height] duration-300', d.minutes ? 'bg-primary/75 hover:bg-primary' : 'bg-primary/15')}
                  style={{ height: Math.max(4, Math.round((d.minutes / max) * 58)) }}
                  title={`${d.label}：${d.minutes} 分钟`}
                />
                <span className="text-[10px] text-muted-foreground">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="书架分类" className="shelf-tabs">
          <TabsTrigger value="shelf" className="gap-1.5">
            <Library className="size-3.5" />
            收藏
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5">
            <History className="size-3.5" />
            历史
          </TabsTrigger>
          <TabsTrigger value="bookmarks" className="gap-1.5">
            <BookMarked className="size-3.5" />
            书签
          </TabsTrigger>
          <TabsTrigger value="notes" className="gap-1.5">
            <NotebookPen className="size-3.5" />
            笔记
          </TabsTrigger>
        </TabsList>

        {/* 收藏 */}
        <TabsContent value="shelf" className="mt-4">
          {loading ? <div data-loading-placeholder="" className="h-44 rounded-xl bg-muted" aria-busy="true" /> : shelfBooks.length === 0 ? (
            <EmptyState icon="book" title="书架还是空的" description="收藏的作品会出现在这里。"
              action={<Button asChild className="rounded-full"><Link to="/browse"><Library />去书库</Link></Button>} />
          ) : (
            <Collection entries={shelfBooks} />
          )}
        </TabsContent>

        {/* 历史 */}
        <TabsContent value="history" className="mt-4">
          <div className="mb-2 flex justify-end"><Button asChild variant="outline"><Link to="/history">全部阅读历史<ArrowUpRight /></Link></Button></div>
          {history.length === 0 ? (
            <EmptyState icon="book" title="还没有阅读记录" />
          ) : (
            <div className="overflow-hidden rounded-3xl bg-card">
              {history.map((h) => (
                <HistoryRow key={h.bookId} item={h} book={byId.get(h.bookId)} />
              ))}
              <div className="p-2">
                <Dialog>
                  <DialogTrigger asChild><Button variant="ghost" size="sm" className="w-full text-muted-foreground">清空阅读历史</Button></DialogTrigger>
                  <DialogContent>
                    <DialogTitle>清空阅读历史？</DialogTitle>
                    <DialogDescription>将清除阅读历史和各章的已读标记。续读位置、收藏、书签和笔记会保留。</DialogDescription>
                    <div className="flex justify-end gap-2">
                      <DialogClose asChild><Button variant="outline">取消</Button></DialogClose>
                      <DialogClose asChild><Button variant="destructive" onClick={() => void useBookService.getState().clearHistory()}>确认清空</Button></DialogClose>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          )}
        </TabsContent>

        {/* 书签 */}
        <TabsContent value="bookmarks" className="mt-4 space-y-3">
          {bookmarks.map((b) => {
            const book = byId.get(b.bookId)
            return (
              <div key={b.id} data-reveal="row" className="shelf-entry flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <Link to={`/read/${b.bookId}/${b.chapterId}`} className="text-sm font-bold hover:text-primary">
                    {book?.title ?? '作品'} · {b.chapterTitle}
                  </Link>
                  <p className="mt-1 border-l-2 border-dashed border-primary/50 pl-2.5 text-sm leading-relaxed text-muted-foreground">{b.excerpt}…</p>
                  <p className="mt-1.5 text-[11px] text-muted-foreground"><TimeAgo date={b.createdAt} /></p>
                </div>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={() => useReaderService.getState().removeBookmark(b.id)} aria-label="删除书签">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            )
          })}
          {bookmarks.length === 0 && <EmptyState icon="book" title="阅读时点右上角的书签图标即可添加" />}
        </TabsContent>

        {/* 笔记 */}
        <TabsContent value="notes" className="mt-4 space-y-3">
          {notes.map((n) => {
            const book = byId.get(n.bookId)
            return (
              <div key={n.id} data-reveal="row" className="shelf-entry flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <Link to={`/read/${n.bookId}/${n.chapterId}?p=${n.paraIndex}`} className="text-sm font-bold hover:text-primary">
                    {book?.title ?? '作品'} · {n.chapterTitle}
                  </Link>
                  <p className="mt-1.5 border-l-2 border-primary/50 pl-2.5 text-sm leading-relaxed">「{n.text}」</p>
                  {n.thought && <p className="mt-2 text-sm leading-relaxed">{n.thought}</p>}
                  <p className="mt-1.5 text-[11px] text-muted-foreground"><TimeAgo date={n.createdAt} /></p>
                </div>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={() => useReaderService.getState().removeNote(n.id)} aria-label="删除笔记">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            )
          })}
          {notes.length === 0 && <EmptyState icon="file" title="在阅读页选中一段文字，点「写想法」就能记下来" />}
        </TabsContent>
      </Tabs>
    </div>
  )
}
