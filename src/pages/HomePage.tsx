import { ArrowRight, ArrowUpRight, ChevronRight, Clock3, RefreshCw, Sparkles, Trophy } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'

import { HeroCarousel } from '@/components/book/HeroCarousel'
import { BookCard } from '@/components/book/BookCard'
import { BookCover } from '@/components/common/BookCover'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { TimeAgo } from '@/components/common/TimeAgo'
import { AnnouncementBar } from '@/components/layout/AnnouncementBar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { categoryIcon, SITE } from '@/config/site'
import { usePublicBooks } from '@/hooks/use-public-books'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useMotionMode } from '@/lib/route-motion'
import { formatCount, formatLength } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import type { Book } from '@/types'

const collections = { featured: '热门连载', fresh: '新书速递', done: '完本佳作' }
type Selection = { collection: keyof typeof collections; category: string; start: number }
const selections = new Map<string, Selection>()
function useHomeSections() {
  const snapshot = useContentSnapshot()
  const books = useBooks()
  return useMemo(() => {
    if (snapshot?.homeSections) return snapshot.homeSections
    const layout = snapshot?.homeLayout
    if (!layout) return undefined
    const byId = new Map(books.map(book => [book.id, book]))
    const pick = (ids: string[]) => ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : [])
    const pickRanked = (refs: Array<{ id: string; rank: number }>) => refs.flatMap(ref => byId.has(ref.id) ? [{ ...byId.get(ref.id)!, rank: ref.rank }] : [])
    const rankings: Record<string, Book[]> = {}
    for (const [key, refs] of Object.entries(layout.rankings)) rankings[key] = pickRanked(refs)
    return {
      featured: pick(layout.featured),
      fresh: pick(layout.fresh),
      updated: pick(layout.updated),
      done: pickRanked(layout.done),
      rankings,
    }
  }, [snapshot, books])
}


const MotionFeaturedGrid = lazy(() => import('@/motion/FeaturedGrid'))

function FeaturedGrid({ books, loading }: { books: Book[]; loading: boolean }) {
  const enabled = useMotionMode() === 'full'
  const fallback = <div className="breeze-books" aria-busy={loading}>
    {books.map(book => <div key={book.id}><BookCard book={book} openDetail /></div>)}
    {loading && Array.from({ length: 6 }, (_, index) => <div className="aspect-[2/3] rounded-xl bg-muted" key={index} />)}
  </div>
  if (!enabled) return fallback
  return <Suspense fallback={fallback}><MotionFeaturedGrid books={books} loading={loading} /></Suspense>
}

function Discovery() {
  const snapshot = useContentSnapshot()
  const sections = useHomeSections()
  const { key, search } = useLocation()
  const [selection, select] = useState<Selection>(() => {
    const params = new URLSearchParams(search)
    const tab = params.get('show')
    return selections.get(key) ?? {
      collection: tab === 'fresh' || tab === 'done' ? tab : 'featured', category: '全部', start: params.get('more') ? 6 : 0,
    }
  })
  useEffect(() => {
    selections.set(key, selection)
    if (selections.size > 32) selections.delete(selections.keys().next().value!)
  }, [key, selection])
  const { collection, category } = selection
  const filtered = collection === 'featured' && category !== '全部'
  const { books, error, loading } = usePublicBooks(filtered
    ? `books?status=serial&sort=hot&pageSize=12&category=${encodeURIComponent(category)}` : null, sections?.[collection] ?? [])
  const start = books.length > 6 ? selection.start : 0
  return (
    <section className="breeze-paper breeze-discovery" data-cover-area="featured">
      <div className="breeze-heading">
        <h2><Sparkles className="text-[#e59643]" />海风精选</h2>
        <Tabs value={collection} onValueChange={value => select({ ...selection, collection: value as Selection['collection'], start: 0 })}>
          <TabsList aria-label="精选作品" className="w-full">
            {Object.entries(collections).map(([value, label]) => <TabsTrigger value={value} key={value}>{label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <div className="ml-auto flex items-center gap-3">
          {collection === 'featured' && <Select value={category} onValueChange={value => select({ ...selection, category: value, start: 0 })}>
            <SelectTrigger size="sm" aria-label="连载分类" className="border-transparent bg-transparent shadow-none"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="全部">全部分类</SelectItem>
              {snapshot?.categories?.map(item => <SelectItem key={item.id} value={item.id}>{item.parent && `${item.parent} / `}{item.id}</SelectItem>)}
            </SelectContent>
          </Select>}
          {books.length > 6 ? <button className="breeze-more" onClick={() => select({ ...selection, start: start ? 0 : 6 })}><RefreshCw size={14} />换一批</button> :
            <Link to="/browse" className="breeze-more">书库<ChevronRight size={14} /></Link>}
        </div>
      </div>
      <FeaturedGrid books={books.slice(start, start + 6)} loading={loading} />
      {!loading && !books.length && <Link to="/browse" className="py-6 text-sm">{error ?? '暂无作品，去书库看看'}</Link>}
    </section>
  )
}

function ReadingLists() {
  const sections = useHomeSections()
  return (
    <div className="breeze-columns">
      <section className="breeze-paper" data-cover-area="updates">
        <div className="breeze-heading">
          <h2><Clock3 />最近更新</h2>
          <Link to="/browse" className="breeze-more">浏览书库<ChevronRight size={14} /></Link>
        </div>
        {sections?.updated.slice(0, 7).map(book => (
          <div key={book.id} data-book-card="" className="breeze-row">
            <BookCover book={book} size="xs" link />
            <Link to={`/book/${book.id}`} className="min-w-0"><strong className="block truncate">{book.title}</strong><span className="block truncate text-xs">{book.author}</span></Link>
            <small className="hidden sm:block">{book.format === 'comic' ? '漫画' : String(book.category) === '未分类' ? '小说' : book.category}</small>
            <span className="hidden sm:block">{formatLength(book)}</span><TimeAgo date={book.updatedAt} />
          </div>
        ))}
      </section>
      <section className="breeze-paper" data-cover-area="rankings">
        <div className="breeze-heading">
          <h2><Trophy className="text-[#e59643]" />人气榜</h2>
          <Link to="/ranking" className="breeze-more">完整榜单<ChevronRight size={14} /></Link>
        </div>
        {sections?.rankings.hot?.slice(0, 7).map((book, index) => (
          <div key={book.id} data-book-card="" className="breeze-row breeze-rank">
            <b>{String(index + 1).padStart(2, '0')}</b><BookCover book={book} size="xs" link />
            <Link to={`/book/${book.id}`} className="min-w-0"><strong className="block truncate">{book.title}</strong><span className="block truncate text-xs">{book.author}</span></Link>
            <span>{formatCount(book.views)} 阅读</span>
          </div>
        ))}
      </section>
    </div>
  )
}

export default function HomePage() {
  const snapshot = useContentSnapshot()
  return (
    <div className="breeze-width breeze-content" data-season={snapshot?.display?.theme ?? 'coast'}>
      <h1 className="sr-only">{SITE.name} · {SITE.tagline}</h1>
      {snapshot?.display?.showAnnouncements !== false && <AnnouncementBar />}
      <section className="breeze-columns breeze-lead" aria-label="本期推荐">
        <div className="breeze-hero"><HeroCarousel hero={snapshot?.hero ?? []} autoplay={snapshot?.display?.autoplay} /></div>
        <aside aria-label="精选专题">
          <Link to="/community">
            <img src="/breeze/books.webp" alt="" />
            <strong>主题书单</strong><span>书友们的私藏好书</span><small>探索书单 <ArrowRight /></small>
          </Link>
          <a href={SITE.tieba} target="_blank" rel="noopener noreferrer">
            <img src="/breeze/gull.webp" alt="" />
            <strong>相约贴吧</strong><span>有男不玩ML 吧</span><small>去聊聊 <ArrowUpRight /></small>
          </a>
        </aside>
      </section>
      <section id="library" className="breeze-paper scroll-mt-24 rounded-2xl p-4">
      <nav aria-label="分类书库" className="breeze-categories no-scrollbar">
        <Link to="/browse"><CategoryIcon name="BookOpen" className="size-4" />全部分类</Link>
        {snapshot?.categories?.filter(item => !item.parent && item.id !== '未分类').map(category => <Link key={category.id} to={`/browse?category=${encodeURIComponent(category.id)}`}>
          <CategoryIcon name={categoryIcon(category.id)} className="size-4" />{category.id}<small className="text-muted-foreground tabular-nums">{category.count}</small>
        </Link>)}
      </nav>
      <nav className="breeze-shortcuts" aria-label="快速找书">
        <Link to="/browse?sort=updated">最近更新</Link>
        <Link to="/browse?status=done">已完结</Link>
        <Link to="/browse?sort=new">新书入库</Link>
        <Link to="/browse?filters=1">按喜好找书<ChevronRight size={15} /></Link>
      </nav>
      </section>
      <Discovery />
      <ReadingLists />
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="breeze-paper space-y-2 rounded-2xl p-5"><h2 className="font-semibold">同好广场</h2>
          <p className="text-sm text-muted-foreground">向读过同一本书的人，打听下一本好故事。</p>
          <Link className="inline-block text-sm text-primary" to="/circle">求书与推书 →</Link>
        </div>
        <div className="breeze-paper space-y-2 rounded-2xl p-5"><h2 className="font-semibold">你的下一章，值得被看见。</h2>
          <p className="text-sm text-muted-foreground">欢迎原创与授权转载。请先阅读<Link className="text-primary" to="/standards">《收录公约》</Link>，申请作者资格后提交作品资料。</p>
          <Link className="inline-block text-sm text-primary" to="/creator">进入创作中心 →</Link>
        </div>
      </section>
    </div>
  )
}
