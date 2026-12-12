import { Star } from 'lucide-react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover } from '@/components/common/BookCover'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item'
import { cn, formatCount, formatWords } from '@/lib/utils'
import type { Book } from '@/types'

interface BookCardProps {
  book: Book
  variant?: 'grid' | 'list'
  className?: string
  priority?: boolean
}

/** 网格卡片：封面 + 书名 + 作者 */
export function BookCard({ book, variant = 'grid', className, priority = false }: BookCardProps) {
  if (variant === 'list') {
    return (
      <Link
        to={`/book/${book.id}`}
        className={cn('group flex gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-accent/40', className)}
      >
        <BookCover book={book} size="sm" priority={priority} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="truncate text-sm font-medium group-hover:text-primary">{book.title}</h3>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {book.author} · {book.category} · {book.status === 'done' ? '完结' : '连载'}
          </p>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{book.synopsis}</p>
          <div className="mt-auto flex items-center gap-3 pt-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-0.5 text-foreground">
              <Star className="size-3 fill-primary text-primary" />
              {book.rating ? book.rating.toFixed(1) : '新'}
            </span>
            <span>{formatWords(book.wordCount)}</span>
            <span>{formatCount(book.views)} 阅读</span>
          </div>
        </div>
      </Link>
    )
  }

  return (
    <Link to={`/book/${book.id}`} className={cn('group block', className)}>
      <BookCover book={book} fluid priority={priority} />
      <h3 className="mt-2 truncate text-[13px] leading-snug font-medium group-hover:text-primary">{book.title}</h3>
      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{book.author}</p>
    </Link>
  )
}

interface BookRowProps {
  book: Book
  /** 右侧附加信息（更新时间 / 热度 / 按钮） */
  meta?: React.ReactNode
  className?: string
}

/** 密集列表行：榜单 / 最近更新 / 侧栏推荐 */
export function BookRow({ book, meta, className }: BookRowProps) {
  return (
    <Item asChild size="sm" className={cn('hover:bg-muted/60', className)}>
      <Link to={`/book/${book.id}`}>
        <ItemMedia>
          <BookCover book={book} size="xs" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="text-[13px] group-hover/item:text-primary">{book.title}</ItemTitle>
          <ItemDescription className="truncate text-[11px]">
            {book.author} · {book.category}
          </ItemDescription>
        </ItemContent>
        {meta && <ItemActions className="text-[11px] text-muted-foreground tabular-nums">{meta}</ItemActions>}
      </Link>
    </Item>
  )
}

export type RankMetric = 'hot' | 'rating' | 'trend' | 'views'

interface BookRankItemProps {
  book: Book
  rank: number
  metric?: RankMetric
  showCover?: boolean
  className?: string
}

export function BookRankItem({ book, rank, metric = 'hot', showCover = true, className }: BookRankItemProps) {
  const value =
    metric === 'hot'
      ? `${formatCount(book.views)} 阅读`
        : metric === 'rating'
          ? book.rating.toFixed(1)
          : metric === 'views'
            ? `${formatCount(book.views)} 阅读`
            : null

  return (
    <Item asChild size="xs" className={cn('hover:bg-muted/60', className)}>
      <Link to={`/book/${book.id}`}>
        <span
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold tabular-nums',
            rank <= 3 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
          )}
        >
          {rank}
        </span>
        {showCover && <BookCover book={book} size="xs" />}
        <ItemContent>
          <ItemTitle className="text-[13px] group-hover/item:text-primary">{book.title}</ItemTitle>
          <ItemDescription className="truncate text-[11px]">{book.author}</ItemDescription>
        </ItemContent>
        {metric === 'trend' ? (
          <span className={cn('shrink-0 text-[11px] tabular-nums', book.trend > 0 ? 'text-primary' : 'text-muted-foreground')}>
            {book.trend > 0 ? `↑${book.trend}` : book.trend < 0 ? `↓${-book.trend}` : '—'}
          </span>
        ) : (
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{value}</span>
        )}
      </Link>
    </Item>
  )
}
