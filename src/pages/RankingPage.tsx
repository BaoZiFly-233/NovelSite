import { BookOpen, Flame, Sparkles, Star, ThumbsUp, Ticket, TrendingUp, Trophy } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useNavigation, useSearchParams } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'

import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { BookCover } from '@/components/common/BookCover'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useContentSnapshot } from '@/lib/content-context'
import { cn, formatCount, formatLength } from '@/lib/utils'
import { type RankType, useBooks } from '@/services/book.service'
import type { Book } from '@/types'

const TYPES: { id: RankType; label: string; desc: string; icon: typeof Flame }[] = [
  { id: 'hot', label: '人气榜', desc: '按综合热度排序', icon: Flame },
  { id: 'rise', label: '飙升榜', desc: '本周名次上升最快', icon: TrendingUp },
  { id: 'new', label: '新书榜', desc: '最新上架的作品', icon: Sparkles },
  { id: 'done', label: '完本榜', desc: '已完结的高分作品', icon: Trophy },
  { id: 'votes', label: '推荐票榜', desc: '按累计推荐票数排序', icon: Ticket },
  { id: 'likes', label: '点赞榜', desc: '按作品点赞数排序', icon: ThumbsUp },
  { id: 'views', label: '阅读榜', desc: '按累计阅读量排序', icon: BookOpen },
]

function rankMetric(book: Book, type: RankType) {
  if (type !== 'votes' && type !== 'likes' && type !== 'views') return null
  const value = book[type]
  const unit = { votes: '推荐票', likes: '点赞', views: '阅读' }[type]
  return (
    <data value={value} title={value.toLocaleString('zh-CN') + ' ' + unit} className="whitespace-nowrap font-medium text-primary tabular-nums">
      {formatCount(value)} {unit}
    </data>
  )
}

export default function RankingPage() {
  const books = useBooks()
  const [params, setParams] = useSearchParams()
  const pending = useNavigation().location
  const tabs = useRef<HTMLDivElement>(null)
  const current = TYPES.find((entry) => entry.id === params.get('type')) ?? TYPES[0]
  const type = current.id
  const category = params.get('category') ?? '全部'
  const categories = useContentSnapshot()?.categories ?? []
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(pending?.pathname.replace(/\/$/, '') === '/ranking' ? pending.search : params)
    next.set(key, value)
    setParams(next)
  }
  const list = books
  const top3 = list.slice(0, 3)
  const rest = list.slice(3)

  useEffect(() => {
    const list = tabs.current
    if (!list) return
    // 全站滚动条异步挂载时会重置内层滚动位置。只校正榜单栏，保留页面纵向位置。
    const reveal = () => {
      const selected = list.querySelector<HTMLElement>('[aria-selected="true"]')
      if (!selected) return
      const left = selected.offsetLeft
      const right = left + selected.offsetWidth
      if (left < list.scrollLeft) list.scrollLeft = left
      else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth
    }
    const size = new ResizeObserver(reveal)
    size.observe(list)
    const scrollbars = new MutationObserver(reveal)
    scrollbars.observe(document.documentElement, { attributes: true, attributeFilter: ['data-overlayscrollbars'] })
    return () => { size.disconnect(); scrollbars.disconnect() }
  }, [])

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <PageHeading title="排行榜" description={current.desc} artwork="ranking" />

      <Tabs className="mt-5" value={type} onValueChange={(value) => setFilter('type', value)}>
        <TabsList ref={tabs} aria-label="榜单类型" variant="line" className="h-9 w-full justify-start overflow-x-auto">
          {TYPES.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="gap-1.5">
              <t.icon className="size-3.5" />
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="no-scrollbar mt-4 -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {['全部', ...categories.map((item) => item.id)].map((c) => (
          <button
            key={c}
            aria-pressed={category === c}
            onClick={() => setFilter('category', c)}
            className={cn(
              'min-h-9 shrink-0 cursor-pointer rounded-full border px-3.5 py-1 text-sm transition-colors',
              category === c ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted',
            )}
          >
            {c}
          </button>
        ))}
      </div>

      {/* 前三 */}
      <section className="mt-6 grid gap-4 md:grid-cols-3">
        {top3.map((b, i) => (
          <div data-book-card=""
            key={b.id}
            className={cn(
              'group relative flex gap-4 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 transition-[translate,box-shadow] hover:-translate-y-0.5 hover:shadow-md',
              i === 0 && 'md:border-primary/40',
            )}
          >
            <span
              className={cn(
                'absolute top-3 right-3 flex size-7 items-center justify-center rounded-full text-sm font-bold',
                ['bg-amber-100 text-amber-900', 'bg-slate-200 text-slate-800', 'bg-orange-100 text-orange-900'][i],
              )}
            >
              {i + 1}
            </span>
            <BookCover book={b} size="sm" zoom />
            <Link to={`/book/${b.id}`} className="min-w-0 flex-1">
              <h2 className="truncate pe-8 text-base font-bold group-hover:text-primary">{b.title}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {b.author} · {b.category}
              </p>
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{b.tagline ?? b.synopsis}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                {rankMetric(b, type)}
                <span className="inline-flex items-center gap-0.5 text-primary">
                  <Star className="size-3 fill-primary" />
                  {b.rating ? b.rating.toFixed(1) : '新'}
                </span>
                <span>{formatLength(b)}</span>
              </div>
            </Link>
          </div>
        ))}
      </section>

      {/* 4-20 */}
      {list.length === 0 && <EmptyState icon="book" title="这个分类下暂时没有作品" />}
      {rest.length > 0 && <section className="mt-6 overflow-hidden rounded-2xl border border-border/70 bg-card">
        {rest.map((b, i) => (
          <div
            key={b.id}
            className="flex items-center gap-3 border-b border-border/50 p-3 transition-colors last:border-b-0 hover:bg-muted/40 sm:gap-4 sm:px-5"
          >
            <span className="w-6 shrink-0 text-center text-lg font-bold text-muted-foreground/60">{i + 4}</span>
            <BookCover book={b} size="xs" zoom />
            <div className="min-w-0 flex-1">
              <Link to={`/book/${b.id}`} className="block truncate text-sm font-bold hover:text-primary sm:text-base">
                {b.title}
              </Link>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {b.author} · {b.category} · {b.tags.filter(tag => !tag.startsWith('提示·')).slice(0, 2).join(' / ')}
              </p>
            </div>
            <div className="contents text-right text-xs text-muted-foreground sm:block sm:shrink-0">
              {rankMetric(b, type) ?? (
                <p className="hidden font-medium text-foreground tabular-nums sm:block">
                  {type === 'rise' ? `↑${Math.max(0, b.trend)}` : type === 'done' ? b.rating.toFixed(1) : `${formatCount(b.views)} 阅读`}
                </p>
              )}
              <p className="hidden sm:block">{formatLength(b)}</p>
            </div>
          </div>
        ))}
      </section>}
    </div>
  )
}
