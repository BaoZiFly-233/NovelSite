import { ChevronLeft, ChevronRight, Share2, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { CommentThread } from '@/components/social/CommentThread'
import type { ParaStat } from '@/services/social.service'
import type { Book, Chapter } from '@/types'

interface ParaCommentPanelProps {
  book: Book
  chapter: Chapter
  paraIndex: number
  stats: Record<number, ParaStat>
  onClose: () => void
  onSelect: (index: number) => void
  onShare: (index: number) => void
}

/** 段评面板：显示某一段的评论，并可在「有评论的段落」之间跳转 */
export function ParaCommentPanel({ book, chapter, paraIndex, stats, onClose, onSelect, onShare }: ParaCommentPanelProps) {
  const text = chapter.paragraphs[paraIndex] ?? ''
  const count = stats[paraIndex]?.count ?? 0

  const withComments = chapter.paragraphs
    .map((_, i) => i)
    .filter((i) => (stats[i]?.count ?? 0) > 0)
  const prev = [...withComments].reverse().find((i) => i < paraIndex)
  const next = withComments.find((i) => i > paraIndex)

  return (
    <div className="flex h-full flex-col bg-card font-sans text-card-foreground">
      <div className="flex items-start gap-2 border-b p-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">
            第 {paraIndex + 1} 段 · {count} 条段评
          </p>
          <p className="mt-1 line-clamp-3 text-sm leading-relaxed">{text}</p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="关闭段评">
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <Button variant="ghost" size="xs" disabled={prev === undefined} onClick={() => prev !== undefined && onSelect(prev)}>
          <ChevronLeft className="size-3.5" />
          上一段
        </Button>
        <Button variant="ghost" size="xs" disabled={next === undefined} onClick={() => next !== undefined && onSelect(next)}>
          下一段
          <ChevronRight className="size-3.5" />
        </Button>
        <Button variant="ghost" size="xs" className="ml-auto" onClick={() => onShare(paraIndex)}>
          <Share2 className="size-3.5" />
          分享段落
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">
          <CommentThread
            key={`${chapter.id}:${paraIndex}`}
            targetType="paragraph"
            targetId={`${chapter.id}:${paraIndex}`}
            bookId={book.id}
            chapterId={chapter.id}
            paraIndex={paraIndex}
            ownerId={book.authorId}
            placeholder="写下你对这一段的想法…"
            compact
            initialCount={30}
          />
        </div>
      </ScrollArea>
    </div>
  )
}
