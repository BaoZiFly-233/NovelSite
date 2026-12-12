import {
  ArrowDownUp,
  BookOpen,
  BookPlus,
  Check,
  Eye,
  ImagePlus,
  MessageCircle,
  PenLine,
  Share2,
  Star,
  ThumbsUp,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useParams } from 'react-router-dom'
import { useRouteNavigate } from '@/lib/route-motion'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/EmptyState'
import { SectionErrorBoundary } from '@/components/common/SectionErrorBoundary'
import { useContentSnapshot } from '@/lib/content-context'
import { useChapterPage } from '@/hooks/use-chapter-page'
import { ImageUpload } from '@/components/common/ImageUpload'
import { apiPatchBook } from '@/lib/api'
import { BookRankItem } from '@/components/book/BookCard'
import { ReviewCard, Stars } from '@/components/book/ReviewCard'
import { ShareDialog } from '@/components/book/ShareDialog'
import { BookCover } from '@/components/common/BookCover'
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
import { cn, formatCount, formatWords } from '@/lib/utils'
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
  const navigate = useRouteNavigate()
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

  const [tab, setTab] = useState('chapters')
  const [reverse, setReverse] = useState(false)
  const [chapterPage, setChapterPage] = useState(1)
  const [showAll, setShowAll] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [rating, setRating] = useState(5)
  const [rvTitle, setRvTitle] = useState('')
  const [rvContent, setRvContent] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [coverBusy, setCoverBusy] = useState(false)
  const initialPage = useMemo(() => {
    const meta = snapshot?.chapterPages?.[id ?? '']
    return meta ? { data: initialChapters, meta } : undefined
  }, [snapshot, id, initialChapters])
  const chapterResult = useChapterPage(id ?? '', chapterPage, reverse, '', true, initialPage)
  const chapters = chapterResult.value?.data ?? []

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
  const recent = snapshot?.recentChaptersByBook?.[book.id] ?? initialChapters
  const latest = recent[recent.length - 1]
  const prog = progress[book.id]
  const resume = prog && (prog.chapterId ? { id: prog.chapterId, index: prog.chapterIndex } : initialChapters.find((item) => item.index === prog.chapterIndex))
  const bookReviews = reviews.filter((r) => r.bookId === book.id)
  const related = relatedBooks(book, books, 6)
  const visibleChapters = chapters
  const shown = showAll ? visibleChapters : visibleChapters.slice(0, 48)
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
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      {/* 头部 */}
      <section className="relative overflow-hidden rounded-lg border border-border/70 bg-card p-5 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row">
          <div className="mx-auto sm:mx-0">
            <BookCover book={book} size="xl" className="w-[160px] sm:w-[200px]" shared />
            {canEditCover && (
              <Button variant="outline" size="xs" className="mt-2 w-full" onClick={() => setCoverOpen(true)}>
                <ImagePlus className="size-3" />
                更换封面
              </Button>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{book.category}</span>
              <span className={cn('rounded-full px-2 py-0.5 text-xs', book.status === 'done' ? 'bg-primary/10 text-primary' : 'bg-primary/10 text-primary')}>
                {book.status === 'done' ? '完结' : '连载中'}
              </span>
              {book.featured === 'editor' && <Badge variant="secondary">海风推荐</Badge>}
              {book.featured === 'new' && <Badge>新书</Badge>}
            </div>

            <h1 className="mt-2.5 text-2xl font-bold tracking-wide sm:text-3xl">{book.title}</h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <Link to={`/u/${book.authorId}`} className="hover:text-primary">
                {book.author}
              </Link>
              {author && <LevelBadge level={levelOf(author.exp)} size="xs" />}
              <span>·</span>
              <span>更新于 <TimeAgo date={book.updatedAt} /></span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {book.tags.map((t) => (
                <Link
                  key={t}
                  to={`/browse?tag=${encodeURIComponent(t)}`}
                  className="rounded-full border border-border/80 px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  {t}
                </Link>
              ))}
            </div>

            {book.tagline && (
              <p className="mt-4 border-l-2 border-primary/60 pl-3 text-sm italic">「{book.tagline}」</p>
            )}

            <p className={cn('mt-3 text-sm leading-relaxed text-foreground/85', !expanded && 'line-clamp-3')}>{book.synopsis}</p>
            {book.synopsis.length > 90 && (
              <button onClick={() => setExpanded((v) => !v)} className="mt-1 text-xs text-muted-foreground hover:text-primary">
                {expanded ? '收起' : '展开全部'}
              </button>
            )}

            <div className="mt-5 grid grid-cols-4 gap-2 rounded-lg bg-muted/50 p-3 sm:max-w-lg">
              <Stat label="评分" value={book.rating ? book.rating.toFixed(1) : '暂无'} icon={<Star className="size-3.5 fill-primary text-primary" />} />
              <Stat label="字数" value={formatWords(book.wordCount)} />
              <Stat label="章节" value={`${book.chapters} 章`} />
              <Stat label="收藏" value={formatCount(book.followers)} />
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {initialChapters.length > 0 ? (
                <Button size="lg" onClick={() => navigate(`/read/${book.id}/${resume?.id ?? first?.id}`)}>
                  <BookOpen className="size-4" />
                  {resume ? `继续阅读 · 第 ${resume.index + 1} 章` : '开始阅读'}
                </Button>
              ) : (
                <Button size="lg" variant="outline" onClick={() => navigate('/creator')}>
                  <PenLine className="size-4" />
                  去写第一章
                </Button>
              )}
              <Button variant={inShelf ? 'secondary' : 'outline'} size="lg" disabled={busy || (!!me && shelfStatus === 'loading')}
                onClick={() => shelfStatus === 'error' ? loadLibrary() : useBookService.getState().changeShelf(book.id, inShelf ? 'remove' : 'add')}>
                {inShelf ? <Check className="size-4" /> : <BookPlus className="size-4" />}
                {shelfStatus === 'error' ? '重试加载书架' : inShelf ? '已在书架' : '加入书架'}
              </Button>
              <Button variant="ghost" size="lg" onClick={() => setShareOpen(true)}>
                <Share2 className="size-4" />
                分享
              </Button>
            </div>
          </div>
        </div>
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
              <TabsTrigger value="chapters">目录</TabsTrigger>
              <TabsTrigger value="reviews">书评 {bookReviews.length}</TabsTrigger>
              <TabsTrigger value="para">段评精选 {hotPara.length}</TabsTrigger>
            </TabsList>

            {/* 目录 */}
            <TabsContent value="chapters" className="mt-4">
              {!chapterResult.value ? <p className="py-8 text-sm text-muted-foreground">{chapterResult.error ?? '正在加载目录…'}</p> : chapters.length === 0 ? (
                <EmptyState icon="book" title="还没有章节" />
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      最新：{latest?.title}
                      {latest && <span className="ml-2"><TimeAgo date={latest.publishedAt} /></span>}
                    </span>
                    <Button variant="ghost" size="xs" onClick={() => { setReverse((value) => !value); setChapterPage(1) }}>
                      <ArrowDownUp className="size-3.5" />
                      {reverse ? '正序' : '倒序'}
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
                    {shown.map((c) => (
                      <Link
                        key={c.id}
                        to={`/read/${book.id}/${c.id}`}
                        className={cn(
                          'truncate rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:border-primary/40 hover:bg-muted/60',
                          c.id === latest?.id && 'border-primary/40 text-primary',
                        )}
                        title={c.title}
                      >
                        {c.title}
                      </Link>
                    ))}
                  </div>
                  {chapters.length > 48 && (
                    <Button variant="ghost" size="sm" className="mt-3 w-full text-muted-foreground" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? '收起' : `展开本页 ${chapters.length} 章`}
                    </Button>
                  )}
                </>
              )}
            </TabsContent>

            {(chapterResult.value?.meta.totalPages ?? 0) > 1 && tab === 'chapters' && <div className="mt-4 flex items-center justify-between gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={chapterPage <= 1} onClick={() => setChapterPage((value) => value - 1)}>上一页目录</Button>
              <span>{chapterPage} / {chapterResult.value?.meta.totalPages}</span>
              <Button variant="outline" size="sm" disabled={!chapterResult.value?.meta.hasMore} onClick={() => setChapterPage((value) => value + 1)}>下一页目录</Button>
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
              <p className="text-sm text-muted-foreground">来自阅读页的段落评论。点击可以跳到原文对应段落。</p>
              {hotPara.map((c) => (
                <ParaCommentItem key={c.id} comment={c} />
              ))}
              {hotPara.length === 0 && (
                <EmptyState icon="review" title="还没有段评，去阅读页点击段落试试" />
              )}
              </SectionErrorBoundary>
            </TabsContent>
          </Tabs>
        </div>

        {/* 侧栏 */}
        <aside className="space-y-4">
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

          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">同类推荐</h3>
            <div className="mt-2 space-y-0.5">
              {related.map((b, i) => (
                <BookRankItem key={b.id} book={b} rank={i + 1} metric="rating" />
              ))}
            </div>
          </div>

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

function ParaCommentItem({ comment }: { comment: Comment }) {
  const chapter = useChapter(comment.bookId, comment.chapterId)
  const user = useUser(comment.authorId)
  const text = chapter?.paragraphs[comment.paraIndex ?? 0] ?? ''
  const excerpt = text.length > 70 ? `${text.slice(0, 70)}…` : text

  return (
    <Link
      to={`/read/${comment.bookId}/${comment.chapterId}?p=${comment.paraIndex}`}
      className="block rounded-lg border border-border/70 bg-card p-4 transition-colors hover:border-primary/40"
    >
      <p className="border-l-2 border-dashed border-primary/50 pl-2.5 text-xs leading-relaxed text-muted-foreground">{excerpt}</p>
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
          段评
        </span>
        <span className="inline-flex items-center gap-1">
          <Eye className="size-3" />
          去看原文
        </span>
      </div>
    </Link>
  )
}
