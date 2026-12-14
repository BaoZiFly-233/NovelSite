import { useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { assetUrl } from '@/lib/api'
import { DefaultCover } from './DefaultCover'
import { cn } from '@/lib/utils'
import type { Book } from '@/types'

export type CoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

/** 封面宽度（px）。所有尺寸的比例统一为 2:3 */
const WIDTH: Record<CoverSize, number> = { xs: 36, sm: 56, md: 88, lg: 132, xl: 180 }

interface BookCoverProps {
  book: Pick<Book, 'id' | 'title' | 'author'> & { coverUrl?: string | null; category?: Book['category'] }
  size?: CoverSize
  className?: string
  /** 是否链接到书籍详情页 */
  link?: boolean
  /** 宽度自适应父容器（网格卡片用） */
  fluid?: boolean
  /** 是否作为共享元素（书籍详情页封面） */
  shared?: boolean
  onImageError?: () => void
  priority?: boolean
}

export function BookCover({ book, size = 'md', className, link = false, fluid = false, shared = false, onImageError, priority = false }: BookCoverProps) {
  const width = WIDTH[size]
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const src = book.coverUrl ? assetUrl(book.coverUrl) : ''
  const showImage = !!src && failedUrl !== book.coverUrl
  const style = { width: fluid ? '100%' : width, viewTransitionName: shared ? 'book-cover' : undefined } as React.CSSProperties
  const frame = cn(
    'aspect-[2/3] shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-inset ring-black/5 dark:ring-white/10',
    'transition-transform duration-200',
    link && 'group-hover/cover:-translate-y-0.5',
    className,
  )

  const cover = showImage ? (
    <img
      src={src}
      alt={`${book.title} 封面`}
      width={fluid ? undefined : width}
      height={fluid ? undefined : Math.round(width * 1.5)}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      draggable={false}
      data-book-id={book.id}
      data-detail-cover={shared ? '' : undefined}
      style={style}
      onError={() => {
        setFailedUrl(book.coverUrl ?? null)
        onImageError?.()
      }}
      className={cn(frame, 'object-cover')}
    />
  ) : (
    <div
      data-book-id={book.id}
      data-detail-cover={shared ? '' : undefined}
      style={style}
      className={frame}
    >
      <DefaultCover title={book.title} author={book.author} priority={priority} />
    </div>
  )

  if (!link) return cover
  return (
    <Link to={`/book/${book.id}`} className="group/cover inline-block shrink-0" aria-label={book.title}>
      {cover}
    </Link>
  )
}

export function EnlargedCover({ book }: Pick<BookCoverProps, 'book'>) {
  const [failed, setFailed] = useState<string>()
  if (book.coverUrl && book.coverUrl !== failed) {
    return <img className="mx-auto max-h-[80dvh] rounded-lg object-contain" src={assetUrl(book.coverUrl)} alt={book.title} onError={() => setFailed(book.coverUrl ?? undefined)} />
  }
  return <div className="mx-auto w-full max-w-[52dvh] overflow-hidden rounded-xl"><DefaultCover title={book.title} author={book.author} priority /></div>
}
