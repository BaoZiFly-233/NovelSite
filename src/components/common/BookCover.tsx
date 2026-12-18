import { useCallback, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { assetUrl } from '@/lib/api'
import { DefaultCover } from './DefaultCover'
import { ImageZoom } from './ImageZoom'
import { cn } from '@/lib/utils'
import type { Book } from '@/types'

export type CoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

/** 封面宽度（px）。所有尺寸的比例统一为 2:3 */
const WIDTH: Record<CoverSize, number> = { xs: 36, sm: 56, md: 88, lg: 132, xl: 180 }

interface BookCoverProps {
  book: Pick<Book, 'id' | 'title' | 'author'> & { coverUrl?: string | null; coverThumbUrl?: string | null; category?: Book['category'] }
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
  original?: boolean
  zoom?: boolean
  /** 响应式排版提示，用于选择 480/960 封面候选 */
  sizes?: string
}

export function BookCover({ book, size = 'md', className, link = false, fluid = false, shared = false, onImageError, priority = false, original = false, zoom = false, sizes }: BookCoverProps) {
  const width = WIDTH[size]
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [failedThumb, setFailedThumb] = useState<string>()
  const src = book.coverUrl ? assetUrl(book.coverUrl) : ''
  const thumbSrc = !original && book.coverThumbUrl && book.coverThumbUrl !== failedThumb ? assetUrl(book.coverThumbUrl) : ''
  const showImage = !!src && failedUrl !== book.coverUrl
  const imageSizes = sizes ?? (fluid ? '(min-width: 1280px) 190px, (min-width: 1024px) 160px, (min-width: 640px) 130px, 30vw' : `${width}px`)
  // Named only by the active navigation coordinator. A live cover is not a
  // permanent shared element across unrelated routes.
  const style = { width: fluid ? '100%' : width } as React.CSSProperties
  const frame = cn(
    'aspect-[2/3] shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-inset ring-black/5 dark:ring-white/10',
    'transition-transform duration-200',
    link && 'group-hover/cover:-translate-y-0.5',
    className,
  )

  const recover = useCallback((image: HTMLImageElement | null) => {
    if (!image || !image.complete || image.naturalWidth || !image.currentSrc) return
    if (thumbSrc && image.currentSrc !== image.src) {
      setFailedThumb(book.coverThumbUrl ?? undefined)
      return
    }
    setFailedUrl(book.coverUrl ?? null)
    onImageError?.()
  }, [book.coverThumbUrl, book.coverUrl, onImageError, thumbSrc])

  const cover = showImage ? (
    <img
      src={src}
      srcSet={thumbSrc ? `${thumbSrc} 480w, ${src} 960w` : undefined}
      sizes={thumbSrc ? imageSizes : undefined}
      alt={`${book.title} 封面`}
      width={fluid ? undefined : width}
      height={fluid ? undefined : Math.round(width * 1.5)}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      draggable={false}
      data-book-id={book.id}
      data-detail-cover={shared ? '' : undefined}
      data-original-src={src}
      style={style}
      ref={recover}
      onError={event => recover(event.currentTarget)}
      className={cn(frame, 'object-cover')}
    />
  ) : (
    <span
      data-book-id={book.id}
      data-detail-cover={shared ? '' : undefined}
      style={style}
      className={cn('block', frame)}
    >
      <DefaultCover title={book.title} author={book.author} priority={priority} />
    </span>
  )

  if (zoom) return <ImageZoom label={`缩放${book.title}封面`} className={fluid ? 'w-full' : 'self-start'}>{cover}</ImageZoom>
  if (!link) return cover
  return (
    <Link to={`/book/${book.id}`} className={cn('group/cover block shrink-0', fluid && 'w-full')} aria-label={`查看${book.title}详情`}>
      {cover}
    </Link>
  )
}
