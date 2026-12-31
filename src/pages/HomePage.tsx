import { ArrowRight, ArrowUpRight, ChevronRight, Clock3, RefreshCw, Sparkles, Trophy } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'

import { HeroCarousel } from '@/components/book/HeroCarousel'
import FeaturedGrid from '@/motion/FeaturedGrid'
import { BookCover } from '@/components/common/BookCover'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { TimeAgo } from '@/components/common/TimeAgo'
import { AnnouncementBar } from '@/components/layout/AnnouncementBar'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { categoryIcon, SITE } from '@/config/site'
import { usePublicBooks } from '@/hooks/use-public-books'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { formatCount, formatLength } from '@/lib/utils'
import { useBooks, useBookService } from '@/services/book.service'
import { useCurrentUser } from '@/services/user.service'
import { apiRequest } from '@/lib/api'
import type { PersonalDiscovery } from '../../shared/contracts/library'
import type { Book, User } from '@/types'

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
    ? `books?status=serial&sort=hot&pageSize=12&category=${encodeURIComponent(category)}` : null, sections?.[collection] ?? [], true)
  const start = books.length > 6 ? selection.start : 0
  return (
    <section className="breeze-paper breeze-discovery" data-cover-area="featured">
      <div className="breeze-heading" data-reveal="block">
        <h2><Sparkles className="text-[#e59643]" />海风精选</h2>
        <Tabs value={collection} onValueChange={value => select({ ...selection, collection: value as Selection['collection'], start: 0 })}>
          <TabsList aria-label="精选作品" className="w-full">
            {Object.entries(collections).map(([value, label]) => <TabsTrigger value={value} key={value}>{label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <div className="ml-auto flex items-center gap-3">
          {books.length > 6 ? <button className="breeze-more" onClick={() => select({ ...selection, start: start ? 0 : 6 })}><RefreshCw size={14} />换一批</button> :
            <Link to="/browse" className="breeze-more">书库<ChevronRight size={14} /></Link>}
        </div>
      </div>
      {collection === 'featured' && <div className="breeze-featured-cats no-scrollbar" role="group" aria-label="连载分类" data-reveal-list="option">
        {['全部', ...(snapshot?.categories?.filter(item => !item.parent).map(item => item.id) ?? [])].map(value => (
          <button key={value} type="button" className="breeze-featured-cat" aria-pressed={category === value} onClick={() => select({ ...selection, category: value, start: 0 })}>{value === '全部' ? '全部分类' : value}</button>
        ))}
      </div>}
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

const personalCache = new WeakMap<User, { historyRevision: number; data: PersonalDiscovery }>()

function PersonalShelf({ user, historyRevision }: { user: User; historyRevision: number }) {
  const [data, setData] = useState<PersonalDiscovery | null | undefined>(() => {
    const cached = personalCache.get(user)
    return cached?.historyRevision === historyRevision ? cached.data : undefined
  })
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<PersonalDiscovery>('me/discovery', 'GET', undefined, controller.signal)
      .then(value => {
        if (controller.signal.aborted) return
        personalCache.set(user, { historyRevision, data: value })
        setData(value)
      }).catch(() => {
        if (!controller.signal.aborted) setData(previous => previous ?? null)
      })
    return () => controller.abort()
  }, [user, historyRevision])
  const resume = data?.resume
  const picks = data?.picks ?? []
  const pending = data === undefined
  return <section aria-label="我的阅读" aria-busy={pending} className="breeze-paper grid min-w-0 gap-4 rounded-2xl p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
    <div className="min-w-0">
      <div className="flex h-6 items-center justify-between gap-2"><h2 className="font-semibold">继续阅读</h2><Link className="text-xs text-primary" to="/history">阅读历史 →</Link></div>
      <div className="relative mt-2 h-20">
        {pending ? <ReadingSkeleton /> : resume ? <Link data-reveal="row" className="flex h-full min-w-0 items-center gap-3 rounded-2xl bg-primary/5 px-3 hover:bg-primary/10 motion-safe:transition-colors" to={`/read/${resume.id}/${resume.chapterId}`}>
          <BookCover book={resume} size="xs" />
          <div className="min-w-0 flex-1"><strong className="block truncate text-sm">{resume.title}</strong><p className="mt-1 truncate text-xs text-muted-foreground">{resume.chapterTitle}</p><TimeAgo className="text-xs text-muted-foreground" date={resume.at} /></div>
          <ChevronRight size={18} className="shrink-0" />
        </Link> : <Link data-reveal="row" className="flex h-full items-center justify-between rounded-2xl bg-primary/5 px-3 text-sm" to="/history">查看阅读历史<ChevronRight size={18} /></Link>}
      </div>
    </div>
    <div className="min-w-0">
      <h2 className="h-6 font-semibold">你可能喜欢</h2>
      <div className="no-scrollbar mt-2 grid h-20 grid-flow-col auto-cols-[50%] overflow-x-auto xl:auto-cols-[25%]" data-reveal-list="row">
        {pending ? [0, 1, 2, 3].map(index => <ReadingSkeleton key={index} />) : picks.length ? picks.map(book => <Link className="flex min-w-0 items-center gap-2 rounded-2xl pr-3" key={book.id} to={`/book/${book.id}`}>
          <BookCover book={book} size="xs" />
          <div className="min-w-0"><strong className="line-clamp-2 text-sm">{book.title}</strong><p className="mt-1 truncate text-xs text-muted-foreground">{book.author}</p></div>
        </Link>) : <Link className="flex items-center gap-2 text-sm text-primary" to="/browse">去书库找书<ChevronRight size={16} /></Link>}
      </div>
    </div>
  </section>
}

function ReadingSkeleton() {
  return <div aria-hidden="true" data-loading-placeholder="" className="flex h-full items-center gap-2 pr-3">
    <Skeleton className="h-[54px] w-9 shrink-0 rounded-md" />
    <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3 w-4/5" /><Skeleton className="h-2 w-1/2" /></div>
  </div>
}

export default function HomePage() {
  const me = useCurrentUser()
  const historyRevision = useBookService(state => state.historyRevision)
  const snapshot = useContentSnapshot()
  const hero = snapshot?.hero ?? []
  const layout = snapshot?.display?.hero?.layout ?? 'classic'
  const pair = layout === 'pair' && hero.length > 1
  return (
    <div className="breeze-width breeze-content" data-season={snapshot?.display?.theme ?? 'coast'}>
      <h1 className="sr-only">{SITE.name} · {SITE.tagline}</h1>
      {snapshot?.display?.showAnnouncements !== false && <AnnouncementBar />}
      <section className="breeze-columns breeze-lead" data-layout={layout === 'pair' && !pair ? 'wide' : layout} aria-label="本期推荐">
        <div className="breeze-hero"><HeroCarousel key={layout + hero.map(item => item.id).join(':')} hero={pair ? hero.filter((_, index) => index % 2 === 0) : hero} autoplay={snapshot?.display?.autoplay} /></div>
        {pair && <div className="breeze-hero"><HeroCarousel key={hero.map(item => item.id).join(':')} hero={hero.filter((_, index) => index % 2 === 1)} autoplay={snapshot?.display?.autoplay} secondary /></div>}
        {(layout === 'classic' || layout === 'stacked') && <aside aria-label="精选专题" data-reveal-list="block">
          <Link to="/community">
            <img src="/breeze/books.webp" alt="" data-progressive="" decoding="async" />
            <strong>主题书单</strong><span>书友们的私藏好书</span><small>探索书单 <ArrowRight /></small>
          </Link>
          <a href={SITE.tieba} target="_blank" rel="noopener noreferrer">
            <img src="/breeze/gull.webp" alt="" data-progressive="" decoding="async" />
            <strong>相约贴吧</strong><span>有男不玩ML 吧</span><small>去聊聊 <ArrowUpRight /></small>
          </a>
        </aside>}
      </section>
      {me && <PersonalShelf key={`${me.id}:${historyRevision}`} user={me} historyRevision={historyRevision} />}
      <section id="library" className="breeze-paper scroll-mt-24 rounded-2xl p-4">
      <nav data-reveal-list="option" aria-label="分类书库" className="breeze-categories no-scrollbar">
        <Link to="/browse"><CategoryIcon name="BookOpen" className="size-4" />全部分类</Link>
        {snapshot?.categories?.filter(item => !item.parent && item.id !== '未分类').map(category => <Link key={category.id} to={`/browse?category=${encodeURIComponent(category.id)}`}>
          <CategoryIcon name={categoryIcon(category.id)} className="size-4" />{category.id}<small className="text-muted-foreground tabular-nums">{category.count}</small>
        </Link>)}
      </nav>
      <nav data-reveal-list="option" className="breeze-shortcuts" aria-label="快速找书">
        <Link to="/browse?sort=updated">最近更新</Link>
        <Link to="/browse?status=done">已完结</Link>
        <Link to="/browse?sort=new">新书入库</Link>
        <Link to="/browse?filters=1">按喜好找书<ChevronRight size={15} /></Link>
      </nav>
      </section>
      <Discovery />
      {!!snapshot?.selections?.length && <section className="breeze-paper space-y-4 rounded-2xl p-5">
        <h2 className="font-semibold">编辑精选书单</h2>
        <div data-reveal-list="card" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{snapshot.selections.map(list =>
          <Link key={list.id} to={`/community?list=${encodeURIComponent(list.id)}#list-${list.id}`} className="rounded-2xl bg-primary/5 p-4 hover:bg-primary/10 motion-safe:transition-colors">
            <strong className="block truncate">{list.title}</strong><p className="mt-2 line-clamp-3 text-sm leading-6 text-muted-foreground">{list.reason}</p>
          </Link>)}</div>
      </section>}
      <ReadingLists />
      <section data-reveal-list="block" className="grid gap-4 sm:grid-cols-2">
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
