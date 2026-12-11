import { Frown, Meh, Smile } from 'lucide-react'

import { Separator } from '@/components/ui/separator'

import { CommentThread } from '@/components/social/CommentThread'
import { cn, hashString } from '@/lib/utils'
import { type ChapterRatingValue, useReaderService } from '@/services/reader.service'
import { useThread } from '@/services/social.service'
import type { Book, Chapter } from '@/types'

const OPTIONS: { id: ChapterRatingValue; label: string; icon: typeof Smile }[] = [
  { id: 'good', label: '精彩', icon: Smile },
  { id: 'normal', label: '一般', icon: Meh },
  { id: 'bad', label: '拖沓', icon: Frown },
]

/** 章评区：章节评价 + 评论列表 */
export function ChapterComments({ book, chapter }: { book: Book; chapter: Chapter }) {
  const thread = useThread('chapter', chapter.id)
  const rating = useReaderService((s) => s.ratings[chapter.id])
  const rate = useReaderService((s) => s.rateChapter)
  const base = hashString(chapter.id)
  const counts: Record<ChapterRatingValue, number> = {
    good: (rating?.good ?? 0) + (base % 180) + 20,
    normal: (rating?.normal ?? 0) + ((base >> 3) % 30),
    bad: (rating?.bad ?? 0) + ((base >> 6) % 8),
  }

  const total = thread.reduce((n, c) => n + 1 + c.replies.length, 0)

  return (
    <section className="mt-16 font-sans">
      <Separator className="my-10" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">章评 · {total} 条</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">本章评价</span>
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              onClick={() => rate(chapter.id, o.id)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors',
                rating?.mine === o.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted',
              )}
            >
              <o.icon className="size-3.5" />
              {o.label}
              <span className="tabular-nums opacity-70">{counts[o.id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <CommentThread
          targetType="chapter"
          targetId={chapter.id}
          bookId={book.id}
          chapterId={chapter.id}
          ownerId={book.authorId}
          placeholder="聊聊这一章…"
          initialCount={8}
        />
      </div>
    </section>
  )
}
