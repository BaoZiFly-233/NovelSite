import { MessageCircle, Star, ThumbsUp, Trash2 } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover } from '@/components/common/BookCover'
import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useBook } from '@/services/book.service'
import { levelOf } from '@/services/level.service'
import { useSocialService } from '@/services/social.service'
import { useCurrentUser, useUser } from '@/services/user.service'
import type { Review } from '@/types'

const CommentThread = lazy(() => import('../social/CommentThread').then(module => ({ default: module.CommentThread })))

export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} aria-label={`${value} 星`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn('size-3.5', i <= value ? 'fill-primary text-primary' : 'text-muted-foreground/30')} />
      ))}
    </span>
  )
}

interface ReviewCardProps {
  review: Review
  showBook?: boolean
  className?: string
}

export function ReviewCard({ review, showBook = false, className }: ReviewCardProps) {
  const author = useUser(review.authorId)
  const me = useCurrentUser()
  const book = useBook(showBook ? review.bookId : undefined)
  const liked = useSocialService((s) => s.likedReviews.includes(review.id))
  const likeCount = useSocialService((state) => state.likes[review.id] ?? review.likes)
  const toggleLike = useSocialService((s) => s.toggleLikeReview)
  const deleteReview = useSocialService((s) => s.deleteReview)
  const [total, setTotal] = useState('replies' in review ? Number(review.replies) : 0)
  const [params] = useSearchParams()
  const [open, setOpen] = useState(params.get('review') === review.id)
  useEffect(() => { if (params.get('review') === review.id) setOpen(true) }, [params, review.id])
  const isMine = me?.id === review.authorId

  return (
    <article data-reveal="row" className={cn('rounded-lg border border-border/70 bg-card p-4', className)}>
      <header className="flex items-center gap-2.5">
        <UserAvatar user={author} size="sm" link />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Link to={`/u/${review.authorId}`} className="truncate text-sm font-medium hover:text-primary">
              {author?.name ?? '书友'}
            </Link>
            <LevelBadge level={levelOf(author?.exp ?? 0)} size="xs" />
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <Stars value={review.rating} />
            <span className="text-[11px] text-muted-foreground"><TimeAgo date={review.createdAt} /></span>
          </div>
        </div>
      </header>

      {book && (
        <div data-book-card="" className="mt-3 flex items-center gap-2.5 rounded-lg bg-muted/40 p-2 transition-colors hover:bg-muted">
          <BookCover book={book} size="xs" zoom />
          <Link to={`/book/${book.id}`} className="flex-1 truncate py-3 text-sm font-bold">{book.title}</Link>
        </div>
      )}

      <h3 className="mt-3 text-base font-bold">{review.title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-foreground/85">{review.content}</p>

      <div className="mt-3 flex items-center gap-1">
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setOpen((v) => !v)}>
          <MessageCircle className="size-4" />
          {total || '评论'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={cn('text-muted-foreground', liked && 'text-primary')}
          onClick={() => toggleLike(review.id, likeCount)}
        >
          <ThumbsUp className="size-4" />
          {likeCount || '赞'}
        </Button>
        {isMine && (
          <Button variant="ghost" size="icon-sm" className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => deleteReview(review.id)} aria-label="删除书评">
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>

      {open && (
        <div className="mt-3 border-t border-border/60 pt-3">
          <Suspense fallback={<p data-loading-placeholder="" role="status" className="py-3 text-sm text-muted-foreground">正在加载回复…</p>}><CommentThread targetType="review" targetId={review.id} ownerId={review.authorId} initialCount={3} onTotal={setTotal} /></Suspense>
        </div>
      )}
    </article>
  )
}
