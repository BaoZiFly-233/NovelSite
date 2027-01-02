import { ArrowDownUp, Bookmark, List, LocateFixed, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ChapterDirectory } from '@/components/book/ChapterDirectory'
import { ChapterPagination } from '@/components/book/ChapterPagination'
import BookmarkList from '@/components/book/BookmarkList'
import { useCurrentUser } from '@/services/user.service'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { ReaderDrawer } from './ReaderDrawer'
import { ChapterFind } from './ChapterFind'
import type { ChapterHit } from '@/lib/chapter-find'
import { useChapterPage } from '@/hooks/use-chapter-page'
import { revealChapter } from '@/lib/chapter-volume'

interface TocSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bookTitle: string
  bookId: string
  total: number
  currentId: string
  onChapter: (id: string) => void
  comic?: boolean
  paragraphs?: readonly string[]
  onHit: (hit?: ChapterHit) => void
}

export function TocSheet({ open, onOpenChange, bookTitle, bookId, total, currentId, comic, paragraphs, onHit, onChapter }: TocSheetProps) {
  const [q, setQ] = useState('')
  const viewer = useCurrentUser()
  const [view, setView] = useState<'chapters' | 'bookmarks' | 'find'>('chapters')
  const [search, setSearch] = useState({ query: '', page: 0 })
  const bookmarks = view === 'bookmarks' && !!viewer
  const finding = view === 'find' && !!paragraphs?.length
  const directory = !bookmarks && !finding
  const [reverse, setReverse] = useState(false)
  const currentRef = useRef<HTMLAnchorElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<number | string>(currentId)
  const result = useChapterPage(bookId, page, reverse, q.trim(), open && directory)
  const list = result.value?.data ?? []
  const chapterCount = !q.trim() && !result.loading ? result.value?.meta.total ?? total : total

  function locateCurrent() {
    const element = currentRef.current
    if (!element) return
    const panel = element.closest<HTMLElement>('[data-reader-panel]')
    const viewport = panel?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
    if (viewport) revealChapter(element, viewport)
  }

  useEffect(() => {
    if (!open || !directory || result.loading || !result.value) return
    if (typeof page === 'number') {
      listRef.current?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0, behavior: 'instant' })
      return
    }
    if (!currentRef.current) return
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
  }, [open, directory, page, result.loading, result.value])

  return (
    <ReaderDrawer panel="toc" open={open} onOpenChange={onOpenChange}>
        <DrawerHeader className="border-b p-4 text-left">
          <DrawerTitle className="line-clamp-2 text-pretty">{bookTitle}</DrawerTitle>
          {(viewer || !!paragraphs?.length) && <div className="my-2 flex gap-1 rounded-xl bg-muted p-1 [&_svg]:max-sm:hidden" role="group" aria-label="目录视图">
            <Button variant={directory ? 'outline' : 'ghost'} className="flex-1 px-1 text-xs" size="sm" aria-pressed={directory}
              onClick={() => setView('chapters')}><List />目录</Button>
            {!!paragraphs?.length && <Button variant={finding ? 'outline' : 'ghost'} className="flex-1 px-1 text-xs" size="sm" aria-pressed={finding}
              onClick={() => setView('find')}><Search />本章查找</Button>}
            {viewer && <Button variant={bookmarks ? 'outline' : 'ghost'} className="flex-1 px-1 text-xs" size="sm" aria-pressed={bookmarks}
              onClick={() => setView('bookmarks')}><Bookmark />本书书签</Button>}
          </div>}
          {finding ? <DrawerDescription className="sr-only">选择匹配项定位到原文</DrawerDescription>
          : bookmarks ? <DrawerDescription className="sr-only">选择书签回到保存的位置</DrawerDescription> : <>
            <DrawerDescription className="flex items-center justify-between">
              <span>{q.trim() && !result.loading && result.value ? `找到 ${result.value.meta.total}` : `共 ${chapterCount}`} {comic ? '话' : '章'}</span>
              <Button size="xs" variant="ghost" className="text-primary" onClick={() => {
                setQ('')
                if (page === currentId) locateCurrent()
                else setPage(currentId)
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
          </>}
        </DrawerHeader>
        {finding && paragraphs ? <ChapterFind paragraphs={paragraphs} search={search} onSearch={setSearch}
          onHit={hit => { onHit(hit); if (hit) onOpenChange(false) }} />
        : bookmarks ? <ScrollArea key="bookmarks" className="min-h-0 flex-1 p-2" overscrollContain>
          <BookmarkList key={viewer?.id} bookId={bookId} onClose={() => onOpenChange(false)} />
        </ScrollArea> : <ScrollArea key="chapters" className="min-h-0 flex-1">
          <div ref={listRef} className="p-2" aria-busy={result.loading} data-refreshing={result.loading && !!list.length || undefined}>
            <ChapterDirectory chapters={list} bookId={bookId} currentId={currentId} onChapter={onChapter}
              partial={!!q.trim() || list.length !== chapterCount} onClose={() => onOpenChange(false)}
              currentRef={element => { currentRef.current = element }} />
            {list.length === 0 && <p data-loading-placeholder={result.loading || undefined} className="py-10 text-center text-xs text-muted-foreground">{result.error ?? (result.value ? '没有找到章节' : '正在加载目录…')}</p>}
          </div>
        </ScrollArea>}
        {directory && result.value && <ChapterPagination compact meta={result.value.meta} loading={result.loading} onPage={setPage} />}
    </ReaderDrawer>
  )
}
