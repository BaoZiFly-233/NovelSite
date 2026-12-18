import { BookOpen, PanelsTopLeft, Star } from 'lucide-react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover } from '@/components/common/BookCover'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item'
import { cn, formatCount, formatLength } from '@/lib/utils'
import type { Book } from '@/types'

interface BookCardProps {
  book: Book
  variant?: 'grid' | 'list'
  className?: string
  priority?: boolean
  openDetail?: boolean
}

/** 网格卡片：封面 + 书名 + 作者 */
export function BookCard({ book, variant = 'grid', className, priority = false, openDetail = false }: BookCardProps) {
  const comic = book.format === 'comic'
  const genre = comic ? '漫画' : String(book.category) === '未分类' ? '小说' : book.category
  if (variant === 'list') {
    return (
      <div data-book-card=""
        className={cn('group flex min-w-0 gap-4 rounded-2xl border border-border/70 bg-card/60 p-3 transition-colors hover:border-primary/35 hover:bg-accent/40', className)}
      >
        <BookCover book={book} size="md" priority={priority} link={openDetail} zoom={!openDetail} />
        <Link to={`/book/${book.id}`} className="flex min-w-0 flex-1 flex-col">
          <h3 className="truncate font-bold group-hover:text-primary">{book.title}</h3>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {book.author} · {genre} · {book.status === 'done' ? '完结' : '连载'}
          </p>
          <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{book.synopsis}</p>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-1.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-0.5 text-foreground">
              <Star className="size-3 fill-primary text-primary" />
              {book.rating ? book.rating.toFixed(1) : '新'}
            </span>
            <span>{formatLength(book)}</span>
            <span>{formatCount(book.views)} 阅读</span>
          </div>
        </Link>
      </div>
    )
  }

  return (
    <div data-book-card="" className={cn('library-book group relative min-w-0', className)}>
      <div className="book-face">
        <div className="library-art">
          <BookCover book={book} fluid priority={priority} link={openDetail} zoom={!openDetail} />
          <span className="library-length">{comic ? <PanelsTopLeft /> : <BookOpen />}{formatLength(book)}</span>
          {book.status === 'done' && <span className="library-complete">完结</span>}
        </div>
        <Link to={`/book/${book.id}`} aria-label={book.title} className="block">
          <h3 title={book.title}>{book.title}</h3>
          <p><span className="truncate">{book.author}</span><span>{genre}</span></p>
        </Link>
      </div>
    </div>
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
    <Item data-book-card="" size="sm" className={cn('hover:bg-muted/60', className)}>
      <ItemMedia>
        <BookCover book={book} size="xs" zoom />
      </ItemMedia>
      <Link to={`/book/${book.id}`} className="flex min-w-0 flex-1 items-center gap-3">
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
          ? book.rating ? book.rating.toFixed(1) : formatLength(book)
          : metric === 'views'
            ? `${formatCount(book.views)} 阅读`
            : null

  return (
    <Item data-book-card="" size="xs" className={cn('hover:bg-muted/60', className)}>
      <span className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold tabular-nums',
        rank <= 3 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
      )}>
        {rank}
      </span>
      {showCover && <BookCover book={book} size="xs" zoom />}
      <Link to={`/book/${book.id}`} className="flex min-w-0 flex-1 items-center gap-2">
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
