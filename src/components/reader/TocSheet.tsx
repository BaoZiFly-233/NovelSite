import { ArrowDownUp, LocateFixed, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ChapterDirectory } from '@/components/book/ChapterDirectory'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { ReaderDrawer } from './ReaderDrawer'
import { useChapterPage } from '@/hooks/use-chapter-page'
import { revealChapter } from '@/lib/chapter-volume'

interface TocSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bookTitle: string
  bookId: string
  total: number
  currentIndex: number
  currentId: string
  comic?: boolean
}

export function TocSheet({ open, onOpenChange, bookTitle, bookId, total, currentIndex, currentId, comic }: TocSheetProps) {
  const [q, setQ] = useState('')
  const [reverse, setReverse] = useState(false)
  const currentRef = useRef<HTMLAnchorElement>(null)
  const currentPage = Math.floor(currentIndex / 100) + 1
  const [page, setPage] = useState(currentPage)
  const result = useChapterPage(bookId, page, reverse, q.trim(), open)
  const list = result.value?.data ?? []

  function locateCurrent() {
    const element = currentRef.current
    if (!element) return
    const panel = element.closest<HTMLElement>('[data-reader-panel]')
    const viewport = panel?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
    revealChapter(element, viewport ?? panel)
  }

  useEffect(() => {
    if (!open || q.trim() || result.loading || !result.value || !currentRef.current) return
    let cancelled = false
    let frame = 0
    const panel = currentRef.current.closest<HTMLElement>('[data-reader-panel]')
    const animations = panel?.getAnimations().filter(animation => animation.playState === 'running') ?? []
    // Vaul slides the panel in; measure only after that motion settles so the
    // target position is not computed from a moving container.
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (cancelled) return
      frame = requestAnimationFrame(() => {
        if (!cancelled) locateCurrent()
      })
    })
    return () => {
      cancelled = true
      if (frame) cancelAnimationFrame(frame)
    }
  }, [open, q, result.loading, result.value])

  return (
    <ReaderDrawer panel="toc" open={open} onOpenChange={onOpenChange}>
        <DrawerHeader className="border-b p-4 text-left">
          <DrawerTitle className="line-clamp-2 text-pretty">{bookTitle}</DrawerTitle>
          <DrawerDescription className="flex items-center justify-between">
            <span>{q.trim() && !result.loading && result.value ? `找到 ${result.value.meta.total}` : `共 ${total}`} {comic ? '话' : '章'}</span>
            <Button size="xs" variant="ghost" className="text-primary" onClick={() => {
              setQ('')
              setReverse(false)
              setPage(currentPage)
              locateCurrent()
            }}><LocateFixed />{comic ? '当前话' : '当前章节'}</Button>
          </DrawerDescription>
          <div className="mt-2 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(event) => { setQ(event.target.value); setPage(1) }} placeholder={comic ? '搜索话名或卷名' : '搜索章节或卷名'} className="h-8 [&>input]:h-full [&>input]:pl-8" />
            </div>
            <Button variant="outline" size="icon" onClick={() => { setReverse((value) => !value); setPage(1) }} aria-label={reverse ? '正序' : '倒序'} title={reverse ? '正序' : '倒序'} aria-pressed={reverse}>
              <ArrowDownUp className="size-4" />
            </Button>
          </div>
        </DrawerHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-2" aria-busy={result.loading} data-refreshing={result.loading && !!list.length || undefined}>
            <ChapterDirectory chapters={list} bookId={bookId} currentId={currentId}
              partial={!!q.trim() || list.length !== total} onClose={() => onOpenChange(false)}
              currentRef={element => { currentRef.current = element }} />
            {list.length === 0 && <p data-loading-placeholder={result.loading || undefined} className="py-10 text-center text-xs text-muted-foreground">{result.error ?? (result.value ? '没有找到章节' : '正在加载目录…')}</p>}
          </div>
        </ScrollArea>
        {(result.value?.meta.totalPages ?? 0) > 1 && <div className="flex items-center justify-between border-t p-3 text-xs">
          <Button variant="ghost" size="sm" disabled={result.loading || page <= 1} onClick={() => setPage((value) => value - 1)}>上一页</Button>
          <span>{result.value?.meta.page ?? page} / {result.value?.meta.totalPages}</span>
          <Button variant="ghost" size="sm" disabled={result.loading || !result.value?.meta.hasMore} onClick={() => setPage((value) => value + 1)}>下一页</Button>
        </div>}
    </ReaderDrawer>
  )
}
