import { BookOpen, LayoutGrid, LayoutList, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

import { BookCard } from '@/components/book/BookCard'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { Button, buttonVariants } from '@/components/ui/button'
import { EmptyState } from '@/components/common/EmptyState'
import { FilterChip } from '@/components/ui/filter-chip'
import { Input } from '@/components/ui/input'
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from '@/components/ui/pagination'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { categoryIcon, SORT_OPTIONS } from '@/config/site'
import { useContentSnapshot } from '@/lib/content-context'
import { apiRequest, publicRequest } from '@/lib/api'
import { useCurrentUser } from '@/services/user.service'
import { toast } from 'sonner'
import { RouteLink as Link } from '@/lib/RouteLink'
import { cn } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'

const filters = [
  { key: 'format', label: '作品形式', options: [['novel', '小说'], ['comic', '漫画']] },
  { key: 'status', label: '连载状态', options: [['serial', '连载中'], ['done', '已完结']] },
  { key: 'words', label: '作品字数', options: [['lt30', '30 万字以下'], ['30-60', '30–60 万字'], ['gt60', '60 万字以上']] },
  { key: 'route', label: '篇幅与路线', options: [['长篇后宫', '长篇'], ['短篇后宫', '短篇 · 多女主'], ['短篇单女主', '短篇 · 单女主']] },
] as const

function change(params: URLSearchParams, key: string, value?: string) {
  const next = new URLSearchParams(params)
  next.delete('page')
  if ((key === 'tag' || key === 'excludeTag') && value) {
    next.delete(key === 'tag' ? 'excludeTag' : 'tag', value)
    if (next.getAll(key).includes(value)) next.delete(key, value)
    else next.append(key, value)
  } else if (value) next.set(key, value)
  else next.delete(key)
  return next
}

function FilterSheet({ params, tags, apply }: { params: URLSearchParams; tags: string[]; apply: (next: URLSearchParams) => void }) {
  const [open, setOpen] = useState(params.get('filters') === '1')
  const [draft, setDraft] = useState(params)
  const [mode, setMode] = useState<'tag' | 'excludeTag'>('tag')
  const [options, setOptions] = useState<{ tag: string; count: number }[]>([])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const me = useCurrentUser()
  useEffect(() => {
    if (!open || options.length) return
    const controller = new AbortController()
    void publicRequest<typeof options>('book-tags?include=counts', 'GET', controller.signal).then(setOptions).catch(() => {
      if (!controller.signal.aborted) toast.error('热门标签加载失败，仍可手动输入')
    })
    return () => controller.abort()
  }, [open, options.length])
  const term = search.trim()
  const counts = new Map(options.map(item => [item.tag, item.count]))
  const choices = [...new Set([...draft.getAll('tag'), ...draft.getAll('excludeTag'), ...tags, ...counts.keys(), term])]
    .filter(tag => tag && (tag.includes(term) || (tag.startsWith('提示·') ? '内容提示' : '作品标签').includes(term)))
  const toggle = (tag: string) => {
    if (mode === 'tag' && !draft.getAll(mode).includes(tag) && draft.getAll(mode).length >= 8) return toast.error('最多组合 8 个标签')
    if (!draft.getAll(mode).includes(tag) && draft.getAll(mode).length >= 32) return toast.error('每组最多筛选 32 个标签')
    setDraft(change(draft, mode, tag))
  }
  async function preferences(save: boolean) {
    setBusy(true)
    try {
      if (save) {
        await apiRequest('me/settings', 'PUT', { ui: { bookTags: { tag: draft.getAll('tag'), excludeTag: draft.getAll('excludeTag'), tagMode: draft.get('tagMode') ?? 'all' } } })
        toast.success('标签偏好已保存')
      } else {
        const result = await apiRequest<{ ui: { bookTags?: Record<string, unknown> } }>('me/settings')
        const saved = result.ui.bookTags
        if (!saved) return toast.info('尚未保存标签偏好')
        const next = new URLSearchParams(draft)
        next.delete('page')
        next.set('tagMode', saved.tagMode === 'any' ? 'any' : 'all')
        for (const key of ['tag', 'excludeTag']) {
          next.delete(key)
          const values = saved[key]
          if (Array.isArray(values)) for (const tag of values.slice(0, key === 'tag' ? 8 : 32)) {
            if (typeof tag === 'string' && tag.length <= 20) next.append(key, tag)
          }
        }
        setDraft(next)
      }
    } catch { toast.error('标签偏好同步失败，请重试') } finally { setBusy(false) }
  }
  const tagChip = (tag: string) => <FilterChip key={tag} label={tag.replace(/^提示·/, '') + (counts.has(tag) ? ` · ${counts.get(tag)}` : '')}
    selected={draft.getAll(mode).includes(tag)} onClick={() => toggle(tag)} />
  return (
    <Sheet open={open} onOpenChange={value => {
      if (value) {
        setDraft(params)
        setSearch('')
        setMode('tag')
      }
      setOpen(value)
    }}>
      <SheetTrigger asChild><Button variant="outline" size="sm" aria-label="筛选"><SlidersHorizontal /><span className="max-sm:sr-only">筛选</span></Button></SheetTrigger>
      <SheetContent side="right" className="flex w-[min(94vw,400px)] flex-col gap-0 p-0">
        <SheetHeader className="border-b p-5">
          <SheetTitle>筛选作品</SheetTitle>
          <SheetDescription>在当前分类与搜索结果中筛选</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto p-5">
          {filters.map(({ key, label, options }) => <fieldset key={key}>
            <legend className="mb-3 text-sm font-semibold">{label}</legend>
            <div className="flex flex-wrap gap-2">
              <FilterChip label="不限" selected={!draft.has(key)} onClick={() => setDraft(change(draft, key))} />
              {options.map(([value, name]) => <FilterChip key={value} label={name} selected={draft.get(key) === value} onClick={() => setDraft(change(draft, key, value))} />)}
            </div>
          </fieldset>)}
          <fieldset className="space-y-3 text-sm">
            <legend className="font-semibold">阅读偏好</legend>
            <label className="block">最终女主人数
              <Input className="mt-2" type="number" min={1} step={1} placeholder="不限" value={draft.get('heroines') ?? ''}
                onChange={event => setDraft(change(draft, 'heroines', event.target.value))} />
            </label>
            <label className="block">人物属性、相处或节奏
              <Input className="mt-2" placeholder="如温柔、和谐、慢热" maxLength={60} value={draft.get('trait') ?? ''}
                onChange={event => setDraft(change(draft, 'trait', event.target.value))} />
            </label>
            <p className="text-xs text-muted-foreground">仅匹配已核查的阅读导引和公开人物档案。</p>
          </fieldset>
          <fieldset disabled={busy}>
            <legend className="mb-3 text-sm font-semibold">作品标签</legend>
            <SegmentedControl className="expressive-group" aria-label="标签匹配方式">
              {(['tag', 'excludeTag'] as const).map(key => <SegmentedControlItem key={key} data-checked={mode === key ? '' : undefined} aria-pressed={mode === key} onClick={() => setMode(key)}>
                {key === 'tag' ? '包含' : '排除任一'} · {draft.getAll(key).length}{key === 'tag' && '/8'}
              </SegmentedControlItem>)}
            </SegmentedControl>
            {mode === 'tag' && <div className="mt-3 flex gap-2">
              <FilterChip label="同时包含全部" selected={draft.get('tagMode') !== 'any'} onClick={() => setDraft(change(draft, 'tagMode'))} />
              <FilterChip label="包含任意一个" selected={draft.get('tagMode') === 'any'} onClick={() => setDraft(change(draft, 'tagMode', 'any'))} />
            </div>}
            <Input className="my-3" value={search} maxLength={20} onChange={event => setSearch(event.target.value)} placeholder="搜索或输入标签" aria-label="搜索或输入标签" />
            <div className="flex flex-wrap gap-2">
              {choices.filter(tag => !tag.startsWith('提示·')).map(tagChip)}
            </div>
            {choices.some(tag => tag.startsWith('提示·')) && <details className="mt-4 text-sm">
              <summary className="cursor-pointer">内容提示 · 可能含剧透</summary>
              <div className="mt-3 flex flex-wrap gap-2">{choices.filter(tag => tag.startsWith('提示·')).map(tagChip)}</div>
            </details>}
          </fieldset>
        </div>
        {me && <div className="flex justify-between px-5 py-2">
          <Button disabled={busy} variant="link" size="sm" onClick={() => preferences(false)}>载入我的标签</Button>
          <Button disabled={busy} variant="link" size="sm" onClick={() => preferences(true)}>保存标签偏好</Button>
        </div>}
        <div className="flex gap-3 border-t p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
          <Button variant="ghost" onClick={() => { const next = new URLSearchParams(draft); for (const key of ['format', 'status', 'words', 'tag', 'excludeTag', 'page']) next.delete(key); setDraft(next); setSearch('') }}>重置</Button>
          <Button className="flex-1" onClick={() => { const next = new URLSearchParams(draft); next.delete('filters'); apply(next); setOpen(false) }}>应用筛选</Button>
        </div>
      </SheetContent>
    </Sheet>
  )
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
  const start = Math.max(1, Math.min(current - 2, totalPages - 4))
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, index) => start + index)
  const pageUrl = (page: number) => `?${change(params, 'page', String(page))}`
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
        <Select value={params.get('sort') ?? 'relevance'} onValueChange={value => setParams(change(params, 'sort', value))}>
          <SelectTrigger size="sm" aria-label="作品排序"><SelectValue /></SelectTrigger>
          <SelectContent>{SORT_OPTIONS.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        <SegmentedControl size="sm" className="expressive-group" aria-label="视图切换">
          {(['grid', 'list'] as const).map(mode => <SegmentedControlItem key={mode} data-checked={view === mode ? '' : undefined} aria-pressed={view === mode}
            onClick={() => useUIStore.setState({ browseView: mode })} aria-label={mode === 'grid' ? '网格视图' : '列表视图'}>
            {mode === 'grid' ? <LayoutGrid /> : <LayoutList />}
          </SegmentedControlItem>)}
        </SegmentedControl>
      </div>
      {!active.length && tags.some(tag => !tag.startsWith('提示·')) && <nav className="catalog-tags no-scrollbar" aria-label="当前页常见标签">
        {tags.filter(tag => !tag.startsWith('提示·')).slice(0, 8).map(tag => <Link key={tag} viewTransition={false} to={`?${change(params, 'tag', tag)}`}>{tag}</Link>)}
      </nav>}
      {!!active.length && <div className="mb-4 flex flex-wrap items-center gap-2">
        {active.map(({ key, label }) => <button key={`${key}:${label}`} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary" onClick={() => setParams(change(params, key, key === 'tag' || key === 'excludeTag' ? label : undefined))}>
          <span className="truncate">{key === 'excludeTag' && '排除 · '}{label}</span><X className="size-3 shrink-0" />
        </button>)}
        <Button size="xs" variant="ghost" onClick={reset}>清空筛选</Button>
      </div>}
      {books.length ? <div key={`${params}:${view}`} data-cover-area="catalog" className={cn('catalog-results grid', view === 'grid' ? 'grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 sm:gap-x-5 md:grid-cols-5 lg:grid-cols-6' : 'gap-3 md:grid-cols-2')}>
        {books.map((book, index) => <BookCard key={book.id} book={book} priority={index < 6} variant={view} openDetail />)}
      </div> : <div className="text-center"><EmptyState icon="book" title="没有符合条件的作品" /><Button variant="outline" onClick={reset}>查看全部作品</Button></div>}
      {totalPages > 1 && <Pagination className="mt-8"><PaginationContent>
        {current > 1 && <PaginationItem><PaginationPrevious render={<Link to={pageUrl(current - 1)} />} className={buttonVariants({ variant: 'ghost' })} /></PaginationItem>}
        {pages.map(page => <PaginationItem key={page}><PaginationLink isActive={page === current} render={<Link to={pageUrl(page)} />} className={buttonVariants({ variant: page === current ? 'outline' : 'ghost', size: 'icon' })}>{page}</PaginationLink></PaginationItem>)}
        {current < totalPages && <PaginationItem><PaginationNext render={<Link to={pageUrl(current + 1)} />} className={buttonVariants({ variant: 'ghost' })} /></PaginationItem>}
      </PaginationContent></Pagination>}
    </div>
  )
}
