import { Flame, Sparkles, Star, Ticket, TrendingUp, Trophy } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { BookCover } from '@/components/common/BookCover'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CATEGORIES } from '@/config/site'
import { cn, formatCount, formatWords } from '@/lib/utils'
import { type RankType, rankBooks, useBookService, useBooks } from '@/services/book.service'
import type { CategoryId } from '@/types'

const TYPES: { id: RankType; label: string; desc: string; icon: typeof Flame }[] = [
  { id: 'hot', label: '人气榜', desc: '按综合热度排序', icon: Flame },
  { id: 'rise', label: '飙升榜', desc: '本周名次上升最快', icon: TrendingUp },
  { id: 'new', label: '新书榜', desc: '最新上架的作品', icon: Sparkles },
  { id: 'votes', label: '推荐票榜', desc: '书友投出的推荐票', icon: Ticket },
  { id: 'done', label: '完本榜', desc: '已完结的高分作品', icon: Trophy },
]

export default function RankingPage() {
  const books = useBooks()
  const [type, setType] = useState<RankType>('hot')
  const [category, setCategory] = useState<CategoryId | '全部'>('全部')
  const list = useMemo(() => rankBooks(books, type, category).slice(0, 20), [books, type, category])
  const top3 = list.slice(0, 3)
  const rest = list.slice(3)
  const current = TYPES.find((t) => t.id === type)!

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold sm:text-3xl">排行榜</h1>
        <p className="mt-1 text-sm text-muted-foreground">{current.desc} · 每日更新</p>
      </header>

      <Tabs value={type} onValueChange={(v) => setType(v as RankType)}>
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          {TYPES.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="gap-1.5">
              <t.icon className="size-3.5" />
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="no-scrollbar mt-4 -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {(['全部', ...CATEGORIES.map((c) => c.id)] as const).map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1 text-xs transition-colors',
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
          <Link
            key={b.id}
            to={`/book/${b.id}`}
            className={cn(
              'group relative flex gap-4 overflow-hidden rounded-lg border border-border/70 bg-card p-4 transition-all hover:-translate-y-0.5 hover:shadow-md',
              i === 0 && 'md:border-primary/40',
            )}
          >
            <span
              className={cn(
                'absolute top-3 right-3 flex size-7 items-center justify-center rounded-full text-sm font-bold text-white',
                i === 0 ? 'bg-primary' : i === 1 ? 'bg-primary' : 'bg-primary',
              )}
            >
              {i + 1}
            </span>
            <BookCover book={b} size="sm" />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold group-hover:text-primary">{b.title}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {b.author} · {b.category}
              </p>
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{b.tagline ?? b.synopsis}</p>
              <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-0.5 text-primary">
                  <Star className="size-3 fill-primary" />
                  {b.rating ? b.rating.toFixed(1) : '新'}
                </span>
                <span>{formatWords(b.wordCount)}</span>
                <span>{formatCount(b.votes)} 票</span>
              </div>
            </div>
          </Link>
        ))}
      </section>

      {/* 4-20 */}
      <section className="mt-6 overflow-hidden rounded-lg border border-border/70 bg-card">
        {rest.map((b, i) => (
          <div
            key={b.id}
            className="flex items-center gap-3 border-b border-border/50 p-3 transition-colors last:border-b-0 hover:bg-muted/40 sm:gap-4 sm:px-5"
          >
            <span className="w-6 shrink-0 text-center text-lg font-bold text-muted-foreground/60">{i + 4}</span>
            <BookCover book={b} size="xs" />
            <div className="min-w-0 flex-1">
              <Link to={`/book/${b.id}`} className="block truncate text-sm font-bold hover:text-primary sm:text-base">
                {b.title}
              </Link>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {b.author} · {b.category} · {b.tags.slice(0, 2).join(' / ')}
              </p>
            </div>
            <div className="hidden shrink-0 text-right text-xs text-muted-foreground sm:block">
              <p className="font-medium text-foreground tabular-nums">
                {type === 'votes' ? `${formatCount(b.votes)} 票` : type === 'rise' ? `↑${Math.max(0, b.trend)}` : type === 'done' ? b.rating.toFixed(1) : `${b.hot} 热度`}
              </p>
              <p>{formatCount(b.views)} 阅读</p>
            </div>
            <Button variant="outline" size="xs" className="shrink-0" onClick={() => useBookService.getState().vote(b.id)}>
              <Ticket className="size-3" />
              投一票
            </Button>
          </div>
        ))}
        {list.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground">这个分类下暂时没有作品</p>}
      </section>
    </div>
  )
}
