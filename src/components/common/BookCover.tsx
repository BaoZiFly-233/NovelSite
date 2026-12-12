import { BookOpen } from 'lucide-react'
import { useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { assetUrl } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { Book } from '@/types'

export type CoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

/** 封面宽度（px）。所有尺寸的比例统一为 2:3 */
const WIDTH: Record<CoverSize, number> = { xs: 36, sm: 56, md: 88, lg: 132, xl: 180 }

interface BookCoverProps {
  book: Pick<Book, 'id' | 'title' | 'author'> & { coverUrl?: string | null }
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

/**
 * 封面：统一 2:3 的原始图片。
 * ─ 不再程序化生成封面，页面只加载作者或管理员上传的那一张图。
 * ─ 没有图片或加载失败时显示统一的占位块。
 */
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
      style={style}
      role="img"
      aria-label={`${book.title} 暂无封面`}
      className={cn(frame, 'flex items-center justify-center text-muted-foreground/45')}
    >
      <BookOpen className="size-1/3 min-h-3 min-w-3" />
    </div>
  )

  if (!link) return cover
  return (
    <Link to={`/book/${book.id}`} className="group/cover inline-block shrink-0" aria-label={book.title}>
      {cover}
    </Link>
  )
}
