import { Frown, Meh, Smile } from 'lucide-react'

import { Separator } from '@/components/ui/separator'
import { MaterialButton, MaterialButtonGroup } from '@/components/ui/material-button'

import { CommentThread } from '@/components/social/CommentThread'
import { useContentSnapshot } from '@/lib/content-context'
import { type ChapterRatingValue, useReaderService } from '@/services/reader.service'
import { useState } from 'react'
import type { Book, Chapter } from '@/types'

const OPTIONS: { id: ChapterRatingValue; label: string; icon: typeof Smile }[] = [
  { id: 'good', label: '精彩', icon: Smile },
  { id: 'normal', label: '一般', icon: Meh },
  { id: 'bad', label: '拖沓', icon: Frown },
]

/** 章评区：章节评价 + 评论列表 */
export function ChapterComments({ book, chapter }: { book: Book; chapter: Chapter }) {
  const snapshot = useContentSnapshot()
  const initial = snapshot?.rating
  const rating = useReaderService((s) => s.ratings[chapter.id]) ?? initial
  const rate = useReaderService((s) => s.rateChapter)

  const [total, setTotal] = useState(snapshot?.chapterCommentCount ?? 0)

  return (
    <section className="chapter-comments mt-16 font-sans">
      <Separator className="my-10" />

      <div className="chapter-comment-heading">
        <h2 className="flex items-center gap-2 text-lg font-bold">{book.format === 'comic' ? '本话评论' : '章评'}<span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground tabular-nums">{total} 条</span></h2>
        <div className="chapter-feedback">
          <span className="text-xs text-muted-foreground">{book.format === 'comic' ? '本话评价' : '本章评价'}</span>
          <MaterialButtonGroup className="breeze-m3 chapter-rating" variant="connected" size="sm" aria-label={book.format === 'comic' ? '本话评价' : '本章评价'}
            selectionMode="single" value={rating?.mine ?? null}
            onChange={(_, value) => {
              const option = OPTIONS.find(item => item.id === (value ?? rating?.mine))
              if (option) void rate(chapter.id, option.id)
            }}>
            {OPTIONS.map(({ id, label, icon: Icon }) => (
              <MaterialButton key={id} value={id} variant="tonal" size="sm" startIcon={<Icon size={18} aria-hidden />}>
                {label}<span className="ml-1.5 text-xs tabular-nums opacity-75">{rating?.[id] ?? 0}</span>
              </MaterialButton>
            ))}
          </MaterialButtonGroup>
        </div>
      </div>

      <div className="mt-4">
        <CommentThread
          key={chapter.id}
          targetType="chapter"
          onTotal={setTotal}
          targetId={chapter.id}
          bookId={book.id}
          chapterId={chapter.id}
          ownerId={book.authorId}
          placeholder={book.format === 'comic' ? '聊聊这一话…' : '聊聊这一章…'}
          initialCount={8}
        />
      </div>
    </section>
  )
}
