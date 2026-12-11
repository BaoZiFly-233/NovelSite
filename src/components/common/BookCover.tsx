import { useState } from 'react'
import { Link } from 'react-router-dom'

import { cn } from '@/lib/utils'
import type { Book } from '@/types'

export type CoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const WIDTH: Record<CoverSize, number> = { xs: 36, sm: 56, md: 88, lg: 132, xl: 180 }

interface BookCoverProps {
  book: Pick<Book, 'id' | 'title' | 'author' | 'hue'> & { coverUrl?: string }
  size?: CoverSize
  className?: string
  /** 是否链接到书籍详情页 */
  link?: boolean
  showAuthor?: boolean
  /** 宽度自适应父容器（网格卡片用） */
  fluid?: boolean
  /** 是否作为共享元素（书籍详情页封面） */
  shared?: boolean
}

/**
 * 极简封面：色相底色 + 标题排印 + 首字水印。
 * 没有图片资源也能得到一套风格统一的封面；颜色跟随每本书的 hue。
 */
export function BookCover({ book, size = 'md', className, link = false, showAuthor = true, fluid = false, shared = false }: BookCoverProps) {
  const width = WIDTH[size]
  const len = book.title.length
  const ratio = len <= 4 ? 13 : len <= 6 ? 11 : 9
  const fontSize = fluid ? `${ratio}cqw` : Math.round(width * (ratio / 100) * 10) / 10
  const h = book.hue
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const imageFailed = !!book.coverUrl && failedUrl === book.coverUrl

  if (book.coverUrl && !imageFailed) {
    const img = (
      <img
        src={book.coverUrl}
        alt={`${book.title} · ${book.author}`}
        width={fluid ? undefined : width}
        height={fluid ? undefined : Math.round(width * 1.5)}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailedUrl(book.coverUrl ?? null)}
        data-book-id={book.id}
        style={{ width: fluid ? '100%' : width, viewTransitionName: shared ? 'book-cover' : undefined }}
        className={cn(
          'aspect-[2/3] shrink-0 rounded-md border border-black/6 object-cover dark:border-white/8',
          'transition-transform duration-200',
          link && 'group-hover/cover:-translate-y-0.5',
          className,
        )}
      />
    )
    if (!link) return img
    return (
      <Link to={`/book/${book.id}`} className="group/cover inline-block shrink-0" aria-label={book.title}>
        {img}
      </Link>
    )
  }

  const cover = (
    <div
      data-book-id={book.id}
      style={
        {
          width: fluid ? '100%' : width,
          containerType: fluid ? 'inline-size' : undefined,
          viewTransitionName: shared ? 'book-cover' : undefined,
          '--cover-h': h,
        } as React.CSSProperties
      }
      className={cn(
        'relative aspect-[2/3] shrink-0 overflow-hidden rounded-md border border-black/6 select-none',
        'bg-[hsl(var(--cover-h)_58%_93%)] dark:border-white/8 dark:bg-[hsl(var(--cover-h)_30%_21%)]',
        'transition-transform duration-200',
        link && 'group-hover/cover:-translate-y-0.5',
        className,
      )}
    >
      {/* 首字水印 */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-[6%] -bottom-[12%] font-sans leading-none font-bold text-[hsl(var(--cover-h)_55%_84%)] dark:text-[hsl(var(--cover-h)_28%_28%)]"
        style={{ fontSize: fluid ? '78cqw' : width * 0.78 }}
      >
        {book.title.slice(0, 1)}
      </span>

      {(fluid || size === 'md' || size === 'lg' || size === 'xl') && (
        <div className="absolute inset-0 flex flex-col justify-between p-[11%]">
          <span
            className="line-clamp-3 font-semibold leading-snug tracking-tight text-[hsl(var(--cover-h)_48%_24%)] dark:text-[hsl(var(--cover-h)_60%_90%)]"
            style={{ fontSize }}
          >
            {book.title}
          </span>
          {showAuthor && size !== 'sm' && (
            <span
              className="truncate text-[hsl(var(--cover-h)_30%_42%)] dark:text-[hsl(var(--cover-h)_30%_68%)]"
              style={{ fontSize: fluid ? '6cqw' : Math.max(8, Math.round(width * 0.06)) }}
            >
              {book.author}
            </span>
          )}
        </div>
      )}
    </div>
  )

  if (!link) return cover
  return (
    <Link to={`/book/${book.id}`} className="group/cover inline-block shrink-0" aria-label={book.title}>
      {cover}
    </Link>
  )
}
