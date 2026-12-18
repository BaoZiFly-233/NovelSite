import { ChevronLeft, ChevronRight, MessageCircle, Share2, X } from 'lucide-react'

import { useState } from 'react'
import { DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { ReaderDrawer } from './ReaderDrawer'
import { Button } from '@/components/ui/button'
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
  onShare?: (index: number) => void
}

export default function DiscussionDrawer({ index, ...props }: Omit<ParaCommentPanelProps, 'paraIndex'> & { index: number | null }) {
  const [lastIndex, setLastIndex] = useState(index)
  if (index !== null && index !== lastIndex) setLastIndex(index)
  const visibleIndex = index ?? lastIndex
  const comic = props.book.format === 'comic'
  return (
    <ReaderDrawer panel="discussion" open={index !== null} onOpenChange={open => { if (!open) props.onClose() }}>
      <DrawerTitle className="sr-only">{comic ? '页评' : '段评'}</DrawerTitle>
      <DrawerDescription className="sr-only">查看和参与当前{comic ? '画页' : '段落'}的讨论</DrawerDescription>
      {visibleIndex !== null && <ParaCommentPanel {...props} paraIndex={visibleIndex} />}
    </ReaderDrawer>
  )
}

/** 段评面板：显示某一段的评论，并可在「有评论的段落」之间跳转 */
export function ParaCommentPanel({ book, chapter, paraIndex, stats, onClose, onSelect, onShare }: ParaCommentPanelProps) {
  const text = chapter.paragraphs[paraIndex] ?? ''
  const comic = book.format === 'comic'
  const count = stats[paraIndex]?.count ?? 0

  const adjacent = (step: number) => {
    for (let index = paraIndex + step; index >= 0 && index < chapter.paragraphs.length; index += step) {
      if (stats[index]?.count) return index
    }
  }
  const prev = adjacent(-1)
  const next = adjacent(1)

  return (
    <div className="reader-discussion flex h-full min-h-0 flex-col bg-card font-sans text-card-foreground" data-discussion={paraIndex}>
      <header className="shrink-0 px-4 pt-2 lg:pt-3">
        <div className="flex items-center gap-1 [&_button]:rounded-full">
          <h2 className="mr-auto flex items-center gap-2 text-base font-semibold"><MessageCircle className="size-4 text-primary" />{comic ? '页评' : '段评'}<span className="text-sm font-normal text-muted-foreground tabular-nums">{count}</span></h2>
          {onShare && <Button variant="ghost" size="icon-sm" onClick={() => onShare(paraIndex)} aria-label="分享段落" title="分享段落"><Share2 /></Button>}
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={comic ? '关闭页评' : '关闭段评'}><X /></Button>
        </div>
        <div className="my-3 rounded-lg bg-muted/80 px-3 pb-3 pt-1.5">
          <div className="mb-1 flex items-center text-xs font-medium tabular-nums">
            <span aria-live="polite" className="mr-auto">第 {paraIndex + 1} {comic ? '页' : '段'}</span>
            <Button variant="ghost" size="icon-sm" aria-label={comic ? '上一处页评' : '上一段'} title={comic ? '上一处页评' : '上一处有段评的段落'} disabled={prev === undefined} onClick={() => prev !== undefined && onSelect(prev)}><ChevronLeft /></Button>
            <Button variant="ghost" size="icon-sm" aria-label={comic ? '下一处页评' : '下一段'} title={comic ? '下一处页评' : '下一处有段评的段落'} disabled={next === undefined} onClick={() => next !== undefined && onSelect(next)}><ChevronRight /></Button>
          </div>
          {!comic && <blockquote key={paraIndex} className="reader-excerpt border-l-[3px] border-primary pl-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]">
            <p className="line-clamp-2 lg:line-clamp-3">{text}</p>
          </blockquote>}
        </div>
      </header>
      <CommentThread
        key={`${chapter.id}:${paraIndex}`}
        targetType="paragraph"
        targetId={`${chapter.id}:${paraIndex}`}
        bookId={book.id}
        chapterId={chapter.id}
        chapterVersion={chapter.version}
        paraIndex={paraIndex}
        ownerId={book.authorId}
        discussionUnit={comic ? '页' : '段'}
        placeholder={comic ? '聊聊这一页…' : '写下你对这一段的想法…'}
        compact
        initialCount={30}
      />
    </div>
  )
}
