import { ArrowDownUp, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { useChapterPage } from '@/hooks/use-chapter-page'

interface TocSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bookTitle: string
  bookId: string
  total: number
  currentIndex: number
  currentId: string
  onSelect: (id: string) => void
}

export function TocSheet({ open, onOpenChange, bookTitle, bookId, total, currentIndex, currentId, onSelect }: TocSheetProps) {
  const [q, setQ] = useState('')
  const [reverse, setReverse] = useState(false)
  const currentRef = useRef<HTMLButtonElement>(null)
  const [page, setPage] = useState(Math.floor(currentIndex / 100) + 1)
  const result = useChapterPage(bookId, page, reverse, q, open)
  const list = result.value?.data ?? []

  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => currentRef.current?.scrollIntoView({ block: 'center' }), 120)
    return () => window.clearTimeout(t)
  }, [open, result.value])

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-[320px] flex-col gap-0 p-0 sm:max-w-[360px]">
        <SheetHeader className="border-b p-4">
          <SheetTitle className="">{bookTitle}</SheetTitle>
          <SheetDescription>共 {total} 章</SheetDescription>
          <div className="mt-2 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(event) => { setQ(event.target.value); setPage(1) }} placeholder="搜索章节" className="h-8 pl-8" />
            </div>
            <Button variant="outline" size="icon" onClick={() => { setReverse((value) => !value); setPage(1) }} aria-label="倒序">
              <ArrowDownUp className="size-4" />
            </Button>
          </div>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-2">
            {list.map((c) => {
              const active = c.id === currentId
              return (
                <button
                  key={c.id}
                  ref={active ? currentRef : undefined}
                  onClick={() => {
                    onSelect(c.id)
                    onOpenChange(false)
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    active ? 'bg-primary/10 font-medium text-primary' : 'hover:bg-muted',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  {c.isDemo && <span className="shrink-0 text-[10px] text-muted-foreground">演示</span>}
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{c.wordCount} 字</span>
                </button>
              )
            })}
            {list.length === 0 && <p className="py-10 text-center text-xs text-muted-foreground">{result.error ?? (result.value ? '没有找到章节' : '正在加载目录…')}</p>}
          </div>
        </ScrollArea>
        {(result.value?.meta.totalPages ?? 0) > 1 && <div className="flex items-center justify-between border-t p-3 text-xs">
          <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>上一页</Button>
          <span>{page} / {result.value?.meta.totalPages}</span>
          <Button variant="ghost" size="sm" disabled={!result.value?.meta.hasMore} onClick={() => setPage((value) => value + 1)}>下一页</Button>
        </div>}
      </SheetContent>
    </Sheet>
  )
}
