import {
  ArrowDownUp,
  BookOpen,
  BookPlus,
  Bookmark,
  Check,
  Eye,
  ImagePlus,
  MessageCircle,
  PenLine,
  Search,
  Share2,
  Star,
  ThumbsUp,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BookReadingGuide } from '@/components/book/BookReadingGuide'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/EmptyState'
import { SectionErrorBoundary } from '@/components/common/SectionErrorBoundary'
import { useContentSnapshot } from '@/lib/content-context'
import { useChapterPage } from '@/hooks/use-chapter-page'
import { revealChapter } from '@/lib/chapter-volume'
import { ImageUpload } from '@/components/common/ImageUpload'
import { apiPatchBook, assetUrl } from '@/lib/api'
import { coverArtwork } from '@/components/common/DefaultCover'
import { BookRankItem } from '@/components/book/BookCard'
import { ReviewCard, Stars } from '@/components/book/ReviewCard'
import { ShareDialog } from '@/components/book/ShareDialog'
import { BookCover, EnlargedCover } from '@/components/common/BookCover'
import { ChapterDirectory } from '@/components/book/ChapterDirectory'
import { LevelBadge } from '@/components/common/LevelBadge'
import { PromoCard } from '@/components/common/Promo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { FollowButton } from '@/components/social/FollowButton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { TimeAgo } from '@/components/common/TimeAgo'
import { PROMOS } from '@/data/promo'
import { cn, formatCount, formatLength } from '@/lib/utils'
import { loadLibrary, relatedBooks, useBook, useBookService, useBooks, useChapter, useChapters } from '@/services/book.service'
import { levelOf } from '@/services/level.service'
import { useReaderService } from '@/services/reader.service'
import { useContentPromos, useContentReviews } from '@/lib/content-hooks'
import { useHotParaComments, useSocialService } from '@/services/social.service'
import { useCurrentUser, useUser } from '@/services/user.service'
import type { Comment } from '@/types'

export default function BookDetailPage() {
  const snapshot = useContentSnapshot()
  const unavailable = snapshot?.unavailableSections
  const { id } = useParams()
  const book = useBook(id)
  const books = useBooks()
  const initialChapters = useChapters(id)
  const author = useUser(book?.authorId)
  const me = useCurrentUser()
  const inShelf = useBookService((s) => s.shelf.some((i) => i.bookId === id))
  const shelfStatus = useBookService((state) => state.status)
  const busy = useBookService((state) => state.busy[id ?? ''])
  const progress = useReaderService((s) => s.progress)
  const reviews = useContentReviews()
  const promos = useContentPromos(PROMOS)
  const hotPara = useHotParaComments(id ?? '', 10)

  const [params] = useSearchParams()
  const reviewId = params.get('review')
  const [selection, select] = useState<{ reviewId: string | null; value: string }>()
  const tab = selection?.reviewId === reviewId ? selection.value : reviewId ? 'reviews' : 'chapters'
  const setTab = (value: string) => select({ reviewId, value })
  const [reverse, setReverse] = useState(false)
  const { hash, key } = useLocation()
  const [directory, setDirectory] = useState<{ key: string; page: string | number }>()
  const setChapterPage = (page: number | string) => setDirectory({ key, page })
  const anchor = hash.startsWith('#chapter-') && directory?.key !== key ? hash.slice(9) : ''
  const pageRequest = directory?.key === key ? directory.page : anchor || 1
  const [chapterQuery, setChapterQuery] = useState('')
  const resumeLink = useRef<HTMLAnchorElement>(null)
  const locateResume = useRef(false)
  const focusChapter = (element: HTMLAnchorElement) => {
    revealChapter(element)
    element.focus({ preventScroll: true })
  }
  const [showAll, setShowAll] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [rating, setRating] = useState(5)
  const [rvTitle, setRvTitle] = useState('')
  const [rvContent, setRvContent] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [previewCover, setPreviewCover] = useState(false)
  const revealed = useRef('')
  const [coverBusy, setCoverBusy] = useState(false)
  const initialPage = useMemo(() => {
    const meta = snapshot?.chapterPages?.[id ?? '']
    return meta ? { data: initialChapters, meta } : undefined
  }, [snapshot, id, initialChapters])
  const chapterResult = useChapterPage(id ?? '', pageRequest, reverse, chapterQuery.trim(), tab === 'chapters', initialPage)
  const chapterPage = chapterResult.value?.meta.page ?? 1
  const chapters = chapterResult.value?.data ?? []
  useEffect(() => {
    if (!anchor || !chapters.length || revealed.current === key) return
    if (chapters.findIndex(item => item.id === anchor) >= 48 && !showAll) { setShowAll(true); return }
    const frame = requestAnimationFrame(() => {
      const link = document.getElementById(`chapter-${anchor}`)?.closest('a')
      if (link) {
        revealed.current = key
        revealChapter(link)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [anchor, key, chapters, showAll])

  if (!book) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-24 text-center">
        <p className="text-xl">没有找到这本书</p>
        <Button asChild variant="outline">
          <Link to="/browse">去书库看看</Link>
        </Button>
      </div>
    )
  }

  const first = initialChapters[0]
  const comic = book.format === 'comic'
  const recent = snapshot?.recentChaptersByBook?.[book.id] ?? initialChapters
  const latest = recent[recent.length - 1]
  const prog = progress[book.id]
  const resume = prog && (prog.chapterId ? { id: prog.chapterId, index: prog.chapterIndex } : initialChapters.find((item) => item.index === prog.chapterIndex))
  const bookReviews = reviews.filter((r) => r.bookId === book.id)
  const related = relatedBooks(book, books, 6)
  const shown = showAll ? chapters : chapters.slice(0, 48)
  const canEditCover = me?.role === 'admin' || (me?.role === 'author' && me.id === book.authorId)

  const saveCover = async (url: string) => {
    if (coverBusy) return
    setCoverBusy(true)
    try {
      const updated = await apiPatchBook(book.id, { coverUrl: url || null })
      useBookService.getState().patchBook(book.id, { coverUrl: updated.coverUrl ?? (url || null) })
      toast.success(url ? '封面已更新' : '封面已移除')
      setCoverOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setCoverBusy(false)
    }
  }

  const submitReview = async () => {
    if (!rvContent.trim()) {
      toast.error('写点内容吧')
      return
    }
    const ok = await useSocialService.getState().addReview({ bookId: book.id, title: rvTitle, content: rvContent, rating })
    if (ok) {
      setReviewOpen(false)
      setRvTitle('')
      setRvContent('')
      setTab('reviews')
    }
  }

  return (
    <div className="mx-auto px-3 pt-3 sm:px-6 sm:pt-6">
      {/* 头部 */}
      <section className="breeze-detail rounded-2xl p-4 sm:p-7 lg:p-9">
        <img className="detail-wash" src={book.coverUrl ? assetUrl(book.coverUrl) : coverArtwork} alt="" decoding="async" />
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 sm:gap-x-9">
          <div className="flex flex-col sm:row-span-2">
            <button type="button" className="cursor-zoom-in rounded-lg" aria-label="查看封面大图" onClick={() => setPreviewCover(true)}><BookCover book={book} size="xl" shared priority /></button>
            {canEditCover && (
              <Button variant="outline" size="xs" className="mt-2 w-full" onClick={() => setCoverOpen(true)}>
                <ImagePlus className="size-3" />
                更换封面
              </Button>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={comic ? '/browse?format=comic' : String(book.category) === '未分类' ? '/browse?format=novel' : `/browse?category=${encodeURIComponent(book.category)}`} className="detail-genre"><BookOpen size={14} />{comic ? '漫画' : String(book.category) === '未分类' ? '原创小说' : book.category}</Link>
              <span className="text-xs font-medium text-muted-foreground">
                {book.status === 'done' ? '完结' : '连载中'}
              </span>
              {book.featured === 'editor' && <Badge variant="secondary">海风推荐</Badge>}
              {book.featured === 'new' && <Badge>新书</Badge>}
              <Link className="ml-auto text-xs text-muted-foreground hover:underline" to={`/support?category=copyright&from=/works/${book.id}`}>版权投诉</Link>
            </div>

            <h1 className="mt-2 text-xl font-bold tracking-wide sm:text-3xl lg:text-4xl">{book.title}</h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <Link to={`/u/${book.authorId}`} className="hover:text-primary">
                {book.author}
              </Link>
              {author && <LevelBadge level={levelOf(author.exp)} size="xs" />}
              <span className="text-xs"><TimeAgo date={book.updatedAt} />更新</span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {book.tags.filter(tag => !tag.startsWith('提示·')).map((t) => (
                <Link
                  key={t}
                  to={`/browse?tag=${encodeURIComponent(t)}`}
                  className="rounded-full border border-border/80 px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  {t}
                </Link>
              ))}
            </div>

          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2">
            {book.tags.some(tag => tag.startsWith('提示·')) && <details className="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">
              <summary className="cursor-pointer">作者内容提示 · 可能含剧透</summary>
              <div className="mt-2 flex flex-wrap gap-2">{book.tags.filter(tag => tag.startsWith('提示·')).map(tag =>
                <Link key={tag} className="rounded-full border bg-card px-3 py-1 text-xs" to={`/browse?excludeTag=${encodeURIComponent(tag)}`}>{tag.slice(3)} · 在书库排除</Link>)}</div>
            </details>}
            {book.tagline && (
              <p className="border-l-2 border-primary/60 pl-3 font-serif text-base text-primary [overflow-wrap:anywhere]">{book.tagline}</p>
            )}

            <p className={cn('mt-2 text-sm leading-7 whitespace-pre-line text-foreground/85 [overflow-wrap:anywhere]', !expanded && book.synopsis.length > 60 && 'line-clamp-3')}>{book.synopsis}</p>
            {book.synopsis.length > 60 && (
              <button aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="mt-1 text-xs text-primary">
                {expanded ? '收起' : '展开全部'}
              </button>
            )}

            <div className="detail-stats my-5 grid grid-cols-4 divide-x rounded-2xl py-3 sm:max-w-lg">
              <Stat label="评分" value={book.rating ? book.rating.toFixed(1) : '暂无'} icon={<Star className="size-3.5 fill-primary text-primary" />} />
              <Stat label={comic ? '漫画页数' : '字数'} value={formatLength(book)} />
              <Stat label={comic ? '话数' : '章节'} value={`${book.chapters} ${comic ? '话' : '章'}`} />
              <Stat label="收藏" value={formatCount(book.followers)} />
            </div>

            <div className="detail-actions flex flex-wrap items-center gap-2">
              {initialChapters.length > 0 ? (
                <Button asChild size="lg" className="h-10 flex-1 rounded-full sm:flex-none sm:px-7">
                  <Link to={`/read/${book.id}/${resume?.id ?? first?.id}`}><BookOpen />{resume ? '继续阅读' : comic ? '开始看漫画' : '开始阅读'}{resume && <span className="hidden sm:inline">· 第 {resume.index + 1} {comic ? `话 · 第 ${(prog?.paraIndex ?? 0) + 1} 页` : '章'}</span>}</Link>
                </Button>
              ) : me?.id === book.authorId ? (
                <Button asChild size="lg" variant="outline"><Link to="/creator"><PenLine />去写第一章</Link></Button>
              ) : <span className="text-sm text-muted-foreground">等待作者更新</span>}
              <Button variant={inShelf ? 'secondary' : 'outline'} size="lg" className="h-10 rounded-full max-sm:px-3" disabled={busy || (!!me && shelfStatus === 'loading')}
                onClick={() => shelfStatus === 'error' ? loadLibrary() : useBookService.getState().changeShelf(book.id, inShelf ? 'remove' : 'add')}>
                {inShelf ? <Check className="size-4" /> : <BookPlus className="size-4" />}
                {shelfStatus === 'error' ? '重试加载书架' : inShelf ? '已在书架' : '加入书架'}
              </Button>
              <Button variant="ghost" size="lg" className="h-10 rounded-full max-sm:px-2" onClick={() => setShareOpen(true)}>
                <Share2 className="size-4" />
                <span className="max-sm:sr-only">分享</span>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          {book.readingGuide && <BookReadingGuide key={`${book.id}:${me?.id ?? ''}`} bookId={book.id} guide={book.readingGuide} chapterIndex={prog?.chapterIndex} comic={comic} />}
          <Tabs id="chapters" value={tab} onValueChange={setTab}>
            <TabsList variant="line" className="detail-tabs h-11 w-full justify-start overflow-x-auto">
              <TabsTrigger value="chapters">目录</TabsTrigger>
              <TabsTrigger value="reviews">书评 {bookReviews.length}</TabsTrigger>
              <TabsTrigger value="para">{comic ? '页评' : '段评精选'} {hotPara.length}</TabsTrigger>
            </TabsList>

            {/* 目录 */}
            <TabsContent value="chapters" className="detail-directory mt-4">
              {latest && <Link to={`/read/${book.id}/${latest.id}`} className="mb-3 flex items-center gap-2 rounded-xl bg-muted px-3 py-3 text-sm hover:text-primary">
                <span className="shrink-0 text-xs font-medium text-primary">{comic ? '最新一话' : '最新章节'}</span>
                <span className="min-w-0 text-pretty [overflow-wrap:anywhere]">{latest.title}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground"><TimeAgo date={latest.publishedAt} /></span>
              </Link>}
              {!!first && <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="relative min-w-32 flex-1 sm:max-w-64">
                  <Search className="pointer-events-none absolute top-2 left-3 size-4 text-muted-foreground" />
                  <Input type="search" aria-label={comic ? '搜索话名' : '搜索章节'} placeholder={comic ? '搜索话名或卷名' : '搜索章节或卷名'} className="[&>input]:pl-9" value={chapterQuery} onChange={event => { setChapterQuery(event.target.value); setChapterPage(1); setShowAll(false) }} />
                </div>
                {resume && <Button size="sm" variant="ghost" className="text-primary" onClick={() => {
                  if (resumeLink.current && !chapterQuery) return focusChapter(resumeLink.current)
                  locateResume.current = true
                  setChapterQuery('')
                  setReverse(false)
                  setChapterPage(resume.id)
                  setShowAll(true)
                }}><Bookmark />读至 {resume.index + 1} {comic ? '话' : '章'}</Button>}
                <Button className="ml-auto" variant="ghost" size="sm" onClick={() => { setReverse(value => !value); setChapterPage(1); setShowAll(false) }}>
                  <ArrowDownUp />{reverse ? '正序' : '倒序'}
                </Button>
              </div>}
              {!chapterResult.value ? <p className="py-8 text-sm text-muted-foreground">{chapterResult.error ?? '正在加载目录…'}</p> : chapters.length === 0 ? (
                <EmptyState icon="book" title={chapterQuery.trim() ? '没有匹配的章节' : '还没有章节'} />
              ) : (
                <>
                  <ChapterDirectory chapters={shown} bookId={book.id} currentId={resume?.id}
                    partial={!!chapterQuery.trim() || shown.length !== chapterResult.value.meta.total}
                    currentRef={element => {
                      resumeLink.current = element
                      if (!element || !locateResume.current) return
                      locateResume.current = false
                      focusChapter(element)
                    }} />
                  {chapters.length > 48 && (
                    <Button variant="ghost" size="sm" className="mt-3 w-full text-muted-foreground" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? '收起' : `展开本页 ${chapters.length} 章`}
                    </Button>
                  )}
                </>
              )}
            </TabsContent>

            {(chapterResult.value?.meta.totalPages ?? 0) > 1 && tab === 'chapters' && <div className="mt-4 flex items-center justify-between gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={chapterPage <= 1} onClick={() => setChapterPage(chapterPage - 1)}>上一页目录</Button>
              <span>{chapterPage} / {chapterResult.value?.meta.totalPages}</span>
              <Button variant="outline" size="sm" disabled={!chapterResult.value?.meta.hasMore} onClick={() => setChapterPage(chapterPage + 1)}>下一页目录</Button>
            </div>}

            {/* 书评 */}
            <TabsContent value="reviews" className="mt-4 space-y-4">
              <SectionErrorBoundary key={`${book.id}-reviews`} label="书评" unavailable={unavailable?.includes('reviews')}>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  共 {bookReviews.length} 篇书评 · 平均{' '}
                  {bookReviews.length ? (bookReviews.reduce((n, r) => n + r.rating, 0) / bookReviews.length).toFixed(1) : '-'} 星
                </p>
                <Button size="sm" onClick={() => setReviewOpen(true)}>
                  <PenLine className="size-3.5" />
                  写书评
                </Button>
              </div>
              {bookReviews.map((r) => (
                <ReviewCard key={r.id} review={r} />
              ))}
              {bookReviews.length === 0 && (
                <EmptyState icon="review" title="还没有书评，来写第一篇吧" />
              )}
              </SectionErrorBoundary>
            </TabsContent>

            {/* 段评精选 */}
            <TabsContent value="para" className="mt-4 space-y-3">
              <SectionErrorBoundary key={`${book.id}-hotPara`} label="段评精选" unavailable={unavailable?.includes('hotPara')}>
              <p className="text-sm text-muted-foreground">{comic ? '点击评论跳到对应画页。' : '来自阅读页的段落评论。点击可以跳到原文对应段落。'}</p>
              {hotPara.map((c) => (
                <ParaCommentItem key={c.id} comment={c} comic={comic} />
              ))}
              {hotPara.length === 0 && (
                <EmptyState icon="review" title={comic ? '还没有页评，去漫画底栏聊聊这一页吧' : '还没有段评，去阅读页点击段落试试'} />
              )}
              </SectionErrorBoundary>
            </TabsContent>
          </Tabs>
        </div>

        {/* 侧栏 */}
        <aside className="min-w-0 space-y-4">
          {author && (
            <div className="rounded-lg border border-border/70 bg-card p-4">
              <div className="flex items-center gap-3">
                <UserAvatar user={author} size="lg" link />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Link to={`/u/${author.id}`} className="truncate font-medium hover:text-primary">
                      {author.name}
                    </Link>
                    <LevelBadge level={levelOf(author.exp)} size="xs" />
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    粉丝 {formatCount(author.followers)} · 关注 {author.following}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{author.bio}</p>
              {me?.id !== author.id && <FollowButton userId={author.id} className="mt-3 w-full" />}
            </div>
          )}

          {related.length > 0 && <div className="rounded-2xl border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">同类推荐</h3>
            <div className="mt-2 space-y-0.5">
              {related.map((b, i) => (
                <BookRankItem key={b.id} book={b} rank={i + 1} metric="rating" />
              ))}
            </div>
          </div>}

          {!!snapshot?.collectedIn?.length && <section className="space-y-3 rounded-2xl border bg-card p-4">
            <h3 className="font-bold">收录本书的书单</h3>
            {snapshot.collectedIn.map(list => <Link key={list.id} to={`/community?list=${encodeURIComponent(list.id)}#list-${list.id}`} className="block border-t pt-3 text-sm hover:text-primary">
              <span className="font-medium">{list.title}</span>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{list.note}</p>
              <span className="text-xs text-muted-foreground">{formatCount(list.saves)} 人收藏</span>
            </Link>)}
          </section>}
          {promos[2] && <PromoCard promo={promos[2]} />}
        </aside>
      </div>

      {/* 写书评 */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="">写书评 · 《{book.title}》</DialogTitle>
            <DialogDescription>书评会显示在作品页</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">评分</span>
              <div className="flex gap-0.5">
                {[1, 2, 3, 4, 5].map((i) => (
                  <button key={i} onClick={() => setRating(i)} className="p-0.5" aria-label={`${i} 星`}>
                    <Star className={cn('size-5 transition-colors', i <= rating ? 'fill-primary text-primary' : 'text-muted-foreground/30')} />
                  </button>
                ))}
              </div>
              <Stars value={rating} className="ml-auto" />
            </div>
            <Input value={rvTitle} onChange={(e) => setRvTitle(e.target.value)} placeholder="标题（选填）" maxLength={40} />
            <Textarea value={rvContent} onChange={(e) => setRvContent(e.target.value)} placeholder="聊聊这本书打动你的地方…" rows={6} maxLength={2000} />
            <Button className="w-full" onClick={submitReview}>
              发布书评
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ShareDialog book={book} open={shareOpen} onOpenChange={setShareOpen} />
      <Dialog open={previewCover} onOpenChange={setPreviewCover}>
        <DialogContent className="sm:max-w-xl"><DialogTitle className="sr-only">{book.title} · 封面</DialogTitle>
          <EnlargedCover book={book} />
        </DialogContent>
      </Dialog>

      <Dialog open={coverOpen} onOpenChange={setCoverOpen}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>更换封面</DialogTitle>
            <DialogDescription>所有封面统一为 2:3，建议 600×900，≤ 4MB</DialogDescription>
          </DialogHeader>
          <div className="flex justify-center">
            <ImageUpload value={book.coverUrl ?? ''} onChange={(url) => void saveCover(url)} label="" hint="PNG / JPEG / WebP，≤ 4MB" disabled={coverBusy} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Stat({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="text-center">
      <p className="flex items-center justify-center gap-1 text-base font-bold sm:text-lg">
        {icon}
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{label}</p>
    </div>
  )
}

function ParaCommentItem({ comment, comic }: { comment: Comment; comic: boolean }) {
  const chapter = useChapter(comment.bookId, comment.chapterId)
  const user = useUser(comment.authorId)
  const text = chapter?.paragraphs[comment.paraIndex ?? 0] ?? ''
  const excerpt = text.length > 70 ? `${text.slice(0, 70)}…` : text

  return (
    <Link
      to={`/read/${comment.bookId}/${comment.chapterId}?p=${comment.paraIndex}`}
      className="block rounded-lg border border-border/70 bg-card p-4 transition-colors hover:border-primary/40"
    >
      <p className="border-l-2 border-dashed border-primary/50 pl-2.5 text-xs leading-relaxed text-muted-foreground">{comic ? `第 ${(comment.paraIndex ?? 0) + 1} 页` : excerpt}</p>
      <div className="mt-2.5 flex items-start gap-2">
        <UserAvatar user={user} size="xs" />
        <p className="min-w-0 flex-1 text-sm leading-relaxed">
          <span className="font-medium">{user?.name ?? '书友'}：</span>
          {comment.content}
        </p>
      </div>
      <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
        <span>{chapter?.title}</span>
        <span className="ml-auto inline-flex items-center gap-1">
          <ThumbsUp className="size-3" />
          {comment.likes}
        </span>
        <span className="inline-flex items-center gap-1">
          <MessageCircle className="size-3" />
          {comic ? '页评' : '段评'}
        </span>
        <span className="inline-flex items-center gap-1">
          <Eye className="size-3" />
          {comic ? '查看画页' : '去看原文'}
        </span>
      </div>
    </Link>
  )
}
