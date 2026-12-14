import { BookOpen, PanelsTopLeft, Star } from 'lucide-react'
import { useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { RouteLink as Link } from '@/lib/RouteLink'

import { BookCover, EnlargedCover } from '@/components/common/BookCover'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@/components/ui/item'
import { cn, formatCount, formatLength } from '@/lib/utils'
import type { Book } from '@/types'

interface BookCardProps {
  book: Book
  variant?: 'grid' | 'list'
  className?: string
  priority?: boolean
}

/** 网格卡片：封面 + 书名 + 作者 */
export function BookCard({ book, variant = 'grid', className, priority = false }: BookCardProps) {
  const comic = book.format === 'comic'
  const genre = comic ? '漫画' : String(book.category) === '未分类' ? '小说' : book.category
  if (variant === 'list') {
    return (
      <Link
        to={`/book/${book.id}`}
        className={cn('group flex min-w-0 gap-4 rounded-2xl border border-border/70 bg-card/60 p-3 transition-colors hover:border-primary/35 hover:bg-accent/40', className)}
      >
        <BookCover book={book} size="md" priority={priority} />
        <div className="flex min-w-0 flex-1 flex-col">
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
        </div>
      </Link>
    )
  }

  return (
    <div className="group relative min-w-0">
    <Link to={`/book/${book.id}`} aria-label={book.title} className={cn('library-book group block min-w-0', className)}>
      <div className="library-art">
        <BookCover book={book} fluid priority={priority} />
        <span className="library-length">{comic ? <PanelsTopLeft /> : <BookOpen />}{formatLength(book)}</span>
        {book.status === 'done' && <span className="library-complete">完结</span>}
      </div>
      <h3 title={book.title}>{book.title}</h3>
      <p><span className="truncate">{book.author}</span><span>{genre}</span></p>
    </Link>
    <CoverPreview book={book} />
    </div>
  )
}

function CoverPreview({ book }: { book: Book }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <button type="button" aria-label={`查看大图 · ${book.title} · 封面`} onClick={() => setOpen(true)} className="absolute right-1.5 top-1.5 grid size-8 cursor-zoom-in place-items-center rounded-full bg-black/45 text-white transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100">
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" /></svg>
    </button>
    <DialogContent className="sm:max-w-xl"><DialogTitle className="sr-only">{book.title} · 封面</DialogTitle>
      <EnlargedCover book={book} />
    </DialogContent>
  </Dialog>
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
          ? book.rating ? book.rating.toFixed(1) : formatLength(book)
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
