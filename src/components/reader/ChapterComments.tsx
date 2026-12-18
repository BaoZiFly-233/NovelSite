import { Frown, Meh, Smile } from 'lucide-react'

import { SectionErrorBoundary } from '@/components/common/SectionErrorBoundary'
import { Separator } from '@/components/ui/separator'
import { MaterialButton, MaterialButtonGroup } from '@/components/ui/material-button'

import { useSearchParams } from 'react-router'
import { useContentSnapshot } from '@/lib/content-context'
import { type ChapterRatingValue, useReaderService } from '@/services/reader.service'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { Book, Chapter } from '@/types'

const CommentThread = lazy(() => import('@/components/social/CommentThread').then(module => ({ default: module.CommentThread })))

const OPTIONS: { id: ChapterRatingValue; label: string; icon: typeof Smile }[] = [
  { id: 'good', label: '精彩', icon: Smile },
  { id: 'normal', label: '一般', icon: Meh },
  { id: 'bad', label: '拖沓', icon: Frown },
]

/** 章评区：章节评价 + 评论列表 */
export function ChapterComments({ book, chapter }: { book: Book; chapter: Chapter }) {
  const [params] = useSearchParams()
  const [nearby, setNearby] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const showThread = nearby || (params.has('comment') && !params.has('p'))
  useEffect(() => {
    if (showThread || !container.current) return
    if (!window.IntersectionObserver) {
      const frame = requestAnimationFrame(() => setNearby(true))
      return () => cancelAnimationFrame(frame)
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setNearby(true)
    }, { rootMargin: '800px' })
    observer.observe(container.current)
    return () => observer.disconnect()
  }, [showThread])
  const snapshot = useContentSnapshot()
  const initial = snapshot?.rating
  const rating = useReaderService((s) => s.ratings[chapter.id]) ?? initial
  const rate = useReaderService((s) => s.rateChapter)

  const [total, setTotal] = useState(snapshot?.chapterCommentCount ?? 0)

  return (
    <section className="chapter-comments mt-16 font-sans">
      <Separator className="my-10" />

      <div data-reveal="block" className="chapter-comment-heading">
        <h2 className="flex items-center gap-2 text-lg font-bold">{book.format === 'comic' ? '本话评论' : '章评'}<span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground tabular-nums">{total} 条</span></h2>
        <div className="chapter-feedback">
          <span className="text-xs text-muted-foreground">{book.format === 'comic' ? '本话评价' : '本章评价'}</span>
          <MaterialButtonGroup className="breeze-m3 chapter-rating" aria-label={book.format === 'comic' ? '本话评价' : '本章评价'}>
            {OPTIONS.map(({ id, label, icon: Icon }) => (
              <MaterialButton key={id} aria-pressed={rating?.mine === id} onClick={() => void rate(chapter.id, id)} variant={rating?.mine === id ? 'filled' : 'tonal'} leadingIcon={<Icon size={18} aria-hidden />}>
                {label}<span className="ml-1.5 text-xs tabular-nums opacity-75">{rating?.[id] ?? 0}</span>
              </MaterialButton>
            ))}
          </MaterialButtonGroup>
        </div>
      </div>

      <div ref={container} className="mt-4 min-h-24">
        <SectionErrorBoundary label="章评">
          {showThread && <Suspense fallback={<p role="status" data-loading-placeholder="" className="text-sm text-muted-foreground">正在加载章评…</p>}>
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
          </Suspense>}
        </SectionErrorBoundary>
      </div>
    </section>
  )
}
