import { BookOpen, LayoutGrid, LayoutList, SlidersHorizontal, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { BookCard } from '@/components/book/BookCard'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from '@/components/ui/pagination'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { CATEGORIES, type SortId, SORT_OPTIONS } from '@/config/site'
import { cn } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useContentSnapshot } from '@/lib/content-context'

const PAGE_SIZE = 24
const WORD_RANGES = [
  { id: 'all', label: '全部字数' },
  { id: 'lt30', label: '30 万字以下' },
  { id: '30-60', label: '30–60 万字' },
  { id: 'gt60', label: '60 万字以上' },
]

export default function BrowsePage() {
  const [params, setParams] = useSearchParams()
  const books = useBooks()
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const metadata = useContentSnapshot()?.browsePage
  const page = Math.max(1, Number(params.get('page')) || 1)
  const setPage = (value: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(value))
    setParams(next)
  }

  const category = params.get('category') ?? '全部'
  const status = params.get('status') ?? 'all'
  const sortParam = params.get('sort')
  const sort = (SORT_OPTIONS.some((o) => o.id === sortParam) ? sortParam : 'hot') as SortId
  const words = params.get('words') ?? 'all'
  const tags = params.getAll('tag')

  const setParam = (key: string, value?: string | null) => {
    const next = new URLSearchParams(params)
    if (!value || value === 'all' || value === '全部') next.delete(key)
    else next.set(key, value)
    next.delete('page')
    setParams(next)
  }

  const toggleTag = (tag: string) => {
    const next = new URLSearchParams(params)
    const cur = next.getAll('tag')
    next.delete('tag')
    for (const t of cur.includes(tag) ? cur.filter((x) => x !== tag) : [...cur, tag]) next.append('tag', t)
    next.delete('page')
    setParams(next)
  }

  const reset = () => {
    setParams(new URLSearchParams())
  }

  const popularTags = useMemo(() => {
    const pool = category === '全部' ? books : books.filter((b) => b.category === category)
    const count = new Map<string, number>()
    for (const b of pool) for (const t of b.tags) count.set(t, (count.get(t) ?? 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([t]) => t)
  }, [books, category])

  const filtered = useMemo(() => {
    if (metadata) return books
    let list = books.filter((b) => {
      if (category !== '全部' && b.category !== category) return false
      if (status !== 'all' && b.status !== status) return false
      if (words === 'lt30' && b.wordCount >= 30) return false
      if (words === '30-60' && (b.wordCount < 30 || b.wordCount > 60)) return false
      if (words === 'gt60' && b.wordCount <= 60) return false
      if (tags.length && !tags.every((t) => b.tags.includes(t))) return false
      return true
    })
    list = [...list]
    switch (sort) {
      case 'hot':
        list.sort((a, b) => b.hot - a.hot)
        break
      case 'new':
        list.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
        break
      case 'rating':
        list.sort((a, b) => b.rating - a.rating)
        break
      case 'words':
        list.sort((a, b) => b.wordCount - a.wordCount)
        break
    }
    return list
  }, [books, category, status, sort, words, tags, metadata])

  const totalPages = Math.max(1, metadata?.totalPages ?? Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, totalPages)
  const paged = metadata ? books : filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const pageNumbers = [...new Set([1, ...Array.from({ length: 5 }, (_, index) => current - 2 + index), totalPages])].filter((value) => value >= 1 && value <= totalPages)
  const hasFilter = category !== '全部' || status !== 'all' || words !== 'all' || tags.length > 0

  const filterPanel = (
    <div className="space-y-6">
      <div>
        <h3 className="mb-2.5 text-xs font-medium text-muted-foreground">分类</h3>
        <div className="grid grid-cols-2 gap-1 lg:grid-cols-1">
          {['全部', ...CATEGORIES.map((c) => c.id)].map((c) => (
            <button
              key={c}
              onClick={() => setParam('category', c)}
              className={cn(
                'flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
                category === c ? 'bg-primary/10 font-medium text-primary' : 'hover:bg-muted',
              )}
            >
              {c !== '全部' && <CategoryIcon name={CATEGORIES.find((x) => x.id === c)?.icon ?? ''} className="size-3.5" />}
              {c}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-2.5 text-xs font-medium text-muted-foreground">状态</h3>
        <SegmentedControl className="w-full" size="sm" aria-label="连载状态">
          {[
            { id: 'all', label: '全部' },
            { id: 'serial', label: '连载' },
            { id: 'done', label: '完结' },
          ].map((s) => (
            <SegmentedControlItem
              key={s.id}
              className="flex-1"
              data-checked={status === s.id ? '' : undefined}
              aria-pressed={status === s.id}
              onClick={() => setParam('status', s.id)}
            >
              {s.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      <div>
        <h3 className="mb-2.5 text-xs font-medium text-muted-foreground">字数</h3>
        <div className="space-y-1">
          {WORD_RANGES.map((w) => (
            <button
              key={w.id}
              onClick={() => setParam('words', w.id)}
              className={cn(
                'block w-full rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
                words === w.id ? 'bg-primary/10 font-medium text-primary' : 'hover:bg-muted',
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-2.5 text-xs font-medium text-muted-foreground">标签（可多选）</h3>
        <div className="flex flex-wrap gap-1.5">
          {popularTags.map((t) => (
            <button
              key={t}
              onClick={() => toggleTag(t)}
              className={cn(
                'rounded-full border px-2 py-0.5 text-xs transition-colors',
                tags.includes(t) ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {hasFilter && (
        <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={reset}>
          <X className="size-3.5" />
          清空筛选
        </Button>
      )}
    </div>
  )

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold sm:text-3xl">分类书库</h1>
        <p className="mt-1 text-sm text-muted-foreground">共 {metadata?.total ?? books.length} 本作品 · 按分类、状态、字数与标签筛选</p>
      </header>

      <div className="flex gap-8">
        <aside className="hidden w-52 shrink-0 lg:block">{filterPanel}</aside>

        <div className="min-w-0 flex-1">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="sm" className="lg:hidden">
                  <SlidersHorizontal className="size-3.5" />
                  筛选
                  {hasFilter && <span className="ml-1 size-1.5 rounded-full bg-primary" />}
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[300px] overflow-y-auto p-4">
                <SheetHeader className="mb-4 p-0">
                  <SheetTitle>筛选</SheetTitle>
                  <SheetDescription className="sr-only">按分类、状态、字数或标签筛选作品</SheetDescription>
                </SheetHeader>
                {filterPanel}
              </SheetContent>
            </Sheet>

            <span className="text-sm text-muted-foreground">
              找到 <b className="font-medium text-foreground">{metadata?.total ?? filtered.length}</b> 本
              {category !== '全部' && ` · ${category}`}
            </span>

            {tags.map((t) => (
              <button
                key={t}
                onClick={() => toggleTag(t)}
                className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary"
              >
                {t}
                <X className="size-3" />
              </button>
            ))}

            <div className="ml-auto flex items-center gap-2">
              <Select value={sort} onValueChange={(v) => setParam('sort', v)}>
                <SelectTrigger size="sm" className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <SegmentedControl className="hidden sm:flex" size="sm" aria-label="视图切换">
                <SegmentedControlItem
                  data-checked={view === 'grid' ? '' : undefined}
                  aria-pressed={view === 'grid'}
                  onClick={() => setView('grid')}
                  aria-label="网格视图"
                >
                  <LayoutGrid className="size-3.5" />
                </SegmentedControlItem>
                <SegmentedControlItem
                  data-checked={view === 'list' ? '' : undefined}
                  aria-pressed={view === 'list'}
                  onClick={() => setView('list')}
                  aria-label="列表视图"
                >
                  <LayoutList className="size-3.5" />
                </SegmentedControlItem>
              </SegmentedControl>
            </div>
          </div>

          {paged.length === 0 ? (
            <Empty className="gap-3 rounded-lg border border-dashed border-border py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BookOpen className="size-4" />
                </EmptyMedia>
                <EmptyTitle>没有符合条件的作品</EmptyTitle>
                <EmptyDescription>试试放宽筛选条件，或者换几个标签</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" size="sm" onClick={reset}>
                  清空筛选
                </Button>
              </EmptyContent>
            </Empty>
          ) : view === 'grid' ? (
            <div className="grid grid-cols-3 gap-x-4 gap-y-7 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
              {paged.map((b, index) => (
                <BookCard key={b.id} book={b} priority={index < 6} />
              ))}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {paged.map((b) => (
                <BookCard key={b.id} book={b} variant="list" />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <Pagination className="mt-10">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    href="#"
                    onClick={(e) => {
                      e.preventDefault()
                      setPage(Math.max(1, current - 1))
                    }}
                  />
                </PaginationItem>
                {pageNumbers.map((p) => (
                  <PaginationItem key={p}>
                    <PaginationLink
                      href="#"
                      isActive={p === current}
                      onClick={(e) => {
                        e.preventDefault()
                        setPage(p)
                      }}
                    >
                      {p}
                    </PaginationLink>
                  </PaginationItem>
                ))}
                <PaginationItem>
                  <PaginationNext
                    href="#"
                    onClick={(e) => {
                      e.preventDefault()
                      setPage(Math.min(totalPages, current + 1))
                    }}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </div>
      </div>
    </div>
  )
}
