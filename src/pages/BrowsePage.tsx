import { BookOpen, LayoutGrid, LayoutList, Search, SlidersHorizontal, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { BookCard } from '@/components/book/BookCard'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { Button, buttonVariants } from '@/components/ui/button'
import { EmptyState } from '@/components/common/EmptyState'
import { change, filters } from '@/lib/browse-filters'
import { Input } from '@/components/ui/input'
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from '@/components/ui/pagination'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { PanelSelect } from '@/components/ui/panel-select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { categoryIcon, SORT_OPTIONS } from '@/config/site'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { cn } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import { preloadOnIntent } from '@/lib/preload'

const loadFilters = () => import('./BrowseFilters')
const BrowseFilters = lazy(loadFilters)

function FilterSheet({ params, tags, apply }: { params: URLSearchParams; tags: string[]; apply: (next: URLSearchParams) => void }) {
  const [open, setOpen] = useState(params.get('filters') === '1')
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button variant="outline" size="sm" aria-label="筛选" {...preloadOnIntent(loadFilters)}>
      <SlidersHorizontal /><span className="max-sm:sr-only">筛选</span>
    </Button></SheetTrigger>
    <SheetContent side="right" className="flex w-[min(94vw,400px)] flex-col gap-0 p-0">
      <SheetHeader className="border-b p-5">
        <SheetTitle>筛选作品</SheetTitle>
        <SheetDescription>在当前分类与搜索结果中筛选</SheetDescription>
      </SheetHeader>
      <Suspense fallback={<p role="status" data-loading-placeholder="" className="p-5 text-sm text-muted-foreground">正在加载筛选条件…</p>}>
        <BrowseFilters params={params} tags={tags} apply={next => { apply(next); setOpen(false) }} />
      </Suspense>
    </SheetContent>
  </Sheet>
}

export default function BrowsePage() {
  const [params, setParams] = useSearchParams()
  const books = useBooks()
  const view = useUIStore(state => state.browseView)
  const snapshot = useContentSnapshot()
  const meta = snapshot?.browsePage
  const categories = snapshot?.categories ?? []
  const current = meta?.page ?? 1
  const totalPages = meta?.totalPages ?? 1
  const outOfRange = current > totalPages
  const start = Math.max(1, Math.min(current - 2, totalPages - 4))
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, index) => start + index)
  const pageUrl = (page: number) => `?${change(params, 'page', String(page))}`
  const pageInput = useRef<HTMLInputElement>(null)
  const pageError = `请输入 1 至 ${totalPages} 之间的整数`
  const category = params.get('category') ?? ''
  const genreBar = useRef<HTMLElement>(null)
  useEffect(() => {
    const bar = genreBar.current
    const activeLink = bar?.querySelector<HTMLElement>('[aria-current]')
    if (!bar || !activeLink || bar.scrollWidth <= bar.clientWidth) return
    bar.scrollLeft = activeLink.offsetLeft - (bar.clientWidth - activeLink.offsetWidth) / 2
  }, [category])
  const query = params.get('q') ?? ''
  const selectedTags = [...new Set(params.getAll('tag'))]
  const excludedTags = [...new Set(params.getAll('excludeTag'))]
  const counts = new Map<string, number>()
  for (const book of books) for (const tag of book.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  const tags = [...new Set([...selectedTags, ...[...counts].sort((first, second) => second[1] - first[1]).slice(0, 20).map(([tag]) => tag)])]
  const active = [
    ...filters.map(({ key, options }) => ({ key, label: options.find(([value]) => value === params.get(key))?.[1] })),
    { key: 'q', label: query && `搜索「${query}」` },
    { key: 'heroines', label: params.has('heroines') ? `最终 ${params.get('heroines')} 位女主` : '' },
    { key: 'trait', label: params.has('trait') ? `偏好「${params.get('trait')}」` : '' },
    { key: 'tagMode', label: params.get('tagMode') === 'any' && selectedTags.length > 1 ? '包含任意标签' : '' },
    ...selectedTags.map(tag => ({ key: 'tag', label: tag })),
    ...excludedTags.map(tag => ({ key: 'excludeTag', label: tag })),
  ].filter(item => item.label)
  const reset = () => setParams({})

  return (
    <div className="library-catalog px-3 pt-3 sm:px-6 sm:pt-6">
      <header className="catalog-header flex flex-wrap items-center justify-between gap-4 px-1 pt-2">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">分类书库</h1>
          <SegmentedControl render={<nav />} aria-label="作品形式" className="catalog-format">
            {[['', '全部'], ...filters[0].options].map(([value, label]) => <SegmentedControlItem key={value}
              render={<Link to={`?${change(params, 'format', value)}`} viewTransition={false} preventScrollReset />}
              aria-current={(params.get('format') ?? '') === value ? 'page' : undefined}>{label}</SegmentedControlItem>)}
          </SegmentedControl>
        </div>
        <form key={query} role="search" className="relative flex w-full max-w-sm items-center" onSubmit={event => {
          event.preventDefault()
          setParams(change(params, 'q', String(new FormData(event.currentTarget).get('q') ?? '').trim()))
        }}>
          <Input type="search" name="q" aria-label="在书库中搜索" placeholder="书名、作者、简介，空格分隔关键词" defaultValue={query} className="h-10 [&>input]:h-full [&>input]:pr-12" />
          <Button type="submit" size="icon" variant="ghost" aria-label="搜索书库" className="absolute right-1 rounded-full text-primary"><Search /></Button>
        </form>
      </header>
      <nav ref={genreBar} aria-label="作品分类" className="library-genres no-scrollbar relative my-4 flex gap-1 overflow-auto border-b pb-3 lg:justify-between">
        {[{ id: '', count: 0, parent: undefined }, ...categories].map(item => <Link key={item.id} to={`?${change(params, 'category', item.id)}`} viewTransition={false}
          aria-current={category === item.id ? 'page' : undefined} className={cn('flex shrink-0 items-center gap-1 rounded-full px-2 py-2 text-sm transition-colors', category === item.id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>
          {item.parent ? <span aria-label={item.parent}>↳</span> : item.id ? <CategoryIcon name={categoryIcon(item.id)} className="size-4" /> : <BookOpen className="size-4" />}{item.id || '全部'}
          {item.id && <small className="tabular-nums opacity-80">{item.count}</small>}
        </Link>)}
      </nav>
      <div className="catalog-toolbar mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto min-w-0 truncate text-sm font-semibold sm:text-lg" aria-live="polite"><span className="max-sm:sr-only">{category || '全部'} </span><span className="text-xs font-normal text-muted-foreground sm:text-sm">{meta?.total ?? books.length} 本</span></h2>
        <FilterSheet params={params} tags={tags} apply={setParams} />
        <PanelSelect compact label="作品排序" value={params.get('sort') ?? 'relevance'}
          onChange={value => setParams(change(params, 'sort', value))}
          items={SORT_OPTIONS.map(item => ({ value: item.id, label: item.label }))} />
        <SegmentedControl size="sm" className="expressive-group" aria-label="视图切换">
          {(['grid', 'list'] as const).map(mode => <SegmentedControlItem key={mode} data-checked={view === mode ? '' : undefined} aria-pressed={view === mode}
            onClick={() => useUIStore.setState({ browseView: mode })} aria-label={mode === 'grid' ? '网格视图' : '列表视图'}>
            {mode === 'grid' ? <LayoutGrid /> : <LayoutList />}
          </SegmentedControlItem>)}
        </SegmentedControl>
      </div>
      {!active.length && tags.some(tag => !tag.startsWith('提示·')) && <nav data-reveal-list="option" className="catalog-tags no-scrollbar" aria-label="当前页常见标签">
        {tags.filter(tag => !tag.startsWith('提示·')).slice(0, 8).map(tag => <Link key={tag} viewTransition={false} to={`?${change(params, 'tag', tag)}`}>{tag}</Link>)}
      </nav>}
      {!!active.length && <div className="mb-4 flex flex-wrap items-center gap-2">
        {active.map(({ key, label }) => <button key={`${key}:${label}`} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary" onClick={() => setParams(change(params, key, key === 'tag' || key === 'excludeTag' ? label : undefined))}>
          <span className="truncate">{key === 'excludeTag' && '排除 · '}{label}</span><X className="size-3 shrink-0" />
        </button>)}
        <Button size="xs" variant="ghost" onClick={reset}>清空筛选</Button>
      </div>}
      {outOfRange ? <div role="status">
        <EmptyState icon="book" title="页码超出范围" description={meta?.total ? `当前筛选结果共 ${totalPages} 页。` : '没有符合条件的作品。'}
          action={<Link to={pageUrl(1)} className={buttonVariants({ variant: 'outline' })}>回到第一页</Link>} />
      </div> : books.length ? <div data-cover-area="catalog" className={cn('catalog-results grid', view === 'grid' ? 'grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 sm:gap-x-5 md:grid-cols-5 lg:grid-cols-6' : 'gap-3 md:grid-cols-2')}>
        {books.map((book, index) => <BookCard key={book.id} book={book} priority={index < 2} variant={view} openDetail />)}
      </div> : <div className="text-center"><EmptyState icon="book" title="没有符合条件的作品" /><Button variant="outline" onClick={reset}>查看全部作品</Button></div>}
      {!outOfRange && totalPages > 1 && <Pagination className="mt-8 flex-wrap items-center gap-x-5 gap-y-3">
        <PaginationContent className="flex-wrap justify-center">
          {current > 1 && <PaginationItem><PaginationPrevious render={<Link to={pageUrl(current - 1)} />} className={buttonVariants({ variant: 'ghost' })} /></PaginationItem>}
          {pages.map(page => <PaginationItem key={page}><PaginationLink isActive={page === current} render={<Link to={pageUrl(page)} />} className={buttonVariants({ variant: page === current ? 'outline' : 'ghost', size: 'icon' })}>{page}</PaginationLink></PaginationItem>)}
          {current < totalPages && <PaginationItem><PaginationNext render={<Link to={pageUrl(current + 1)} />} className={buttonVariants({ variant: 'ghost' })} /></PaginationItem>}
        </PaginationContent>
        <form method="get" aria-label="书库跳页" className="flex flex-wrap items-center justify-center gap-2" onSubmit={event => {
          event.preventDefault()
          const field = pageInput.current
          if (!field) return
          const page = Number(field.value)
          if (!/^\d+$/.test(field.value) || !Number.isSafeInteger(page) || page < 1 || page > totalPages) {
            field.setCustomValidity(pageError)
            field.reportValidity()
            return
          }
          field.value = ''
          if (page !== current) setParams(pageUrl(page))
        }}>
          {Array.from(params, ([name, value], index) => name !== 'page' && <input key={index} type="hidden" name={name} value={value} />)}
          <span id="browse-page-info" aria-live="polite" aria-atomic="true" className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">第 {current} 页，共 {totalPages} 页</span>
          <div className="flex items-center gap-2">
            <Input key={`${params}:${totalPages}`} ref={pageInput} name="page" type="number" inputMode="numeric" autoComplete="off"
              aria-label="书库页码" aria-describedby="browse-page-info" placeholder="页码" required min={1} max={totalPages} step={1}
              className="w-20 [&>input]:px-1 [&>input]:text-center"
              onInvalid={event => event.currentTarget.setCustomValidity(pageError)}
              onInput={event => event.currentTarget.setCustomValidity('')} />
            <Button type="submit" variant="outline">跳转</Button>
          </div>
        </form>
      </Pagination>}
    </div>
  )
}
