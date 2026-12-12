import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Flame, MessageCircle, Pause, Play, RefreshCw, Sparkles, Star, ThumbsUp, TrendingUp } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useEffect, useMemo, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useMotionMode } from '@/lib/route-motion'
import { assetUrl } from '@/lib/api'

import { BookCard, BookRankItem, BookRow } from '@/components/book/BookCard'
import { BookCover } from '@/components/common/BookCover'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { LevelBadge } from '@/components/common/LevelBadge'
import { PromoBanner, PromoCard } from '@/components/common/Promo'
import { SectionHeader } from '@/components/common/SectionHeader'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { type CarouselApi, Carousel, CarouselContent, CarouselItem } from '@/components/ui/carousel'
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CATEGORIES } from '@/config/site'
import { HERO_SLIDES, PROMOS } from '@/data/promo'
import { useContentComments, useContentHero, useContentPromos } from '@/lib/content-hooks'
import { cn, formatCount } from '@/lib/utils'
import { usePublicBooks } from '@/hooks/use-public-books'
import { useContentSnapshot } from '@/lib/content-context'
import { rankBooks, useBooks, useChapters } from '@/services/book.service'
import { levelOf } from '@/services/level.service'
import { useUser } from '@/services/user.service'
import type { Book, CategoryId, Promo } from '@/types'

const HOT_TABS: CategoryId[] = ['玄幻', '仙侠', '科幻', '悬疑', '言情', '轻小说']
const UPDATE_TABS: CategoryId[] = ['玄幻', '仙侠', '奇幻', '科幻', '悬疑', '言情', '历史', '都市', '轻小说', '无限流']

export default function HomePage() {
  const books = useBooks()
  const sections = useContentSnapshot()?.homeSections
  const comments = useContentComments()
  const promos = useContentPromos(PROMOS)
  const [cat, setCat] = useState<CategoryId | '全部'>('全部')
  const [updateCat, setUpdateCat] = useState<'全部' | CategoryId>('全部')
  const [rankTab, setRankTab] = useState<'hot' | 'rise' | 'new'>('hot')
  const [shelfTab, setShelfTab] = useState<'new' | 'done' | 'random'>('new')
  const [seed, setSeed] = useState(0)

  const serials = useMemo(() => books.filter(book => book.status === 'serial'), [books])
  const hotResult = usePublicBooks(cat === '全部' ? null : `books?status=serial&sort=hot&pageSize=12&category=${encodeURIComponent(cat)}`, sections?.featured ?? rankBooks(serials, 'hot').slice(0, 12))
  const hot = hotResult.books
  const ranked = sections?.rankings[rankTab]?.slice(0, 8) ?? rankBooks(books, rankTab).slice(0, 8)
  const updateResult = usePublicBooks(updateCat === '全部' ? null : `books?sort=updated&pageSize=10&category=${encodeURIComponent(updateCat)}`, sections?.updated ?? books.slice(0, 10))
  const updates = updateResult.books
  const shelfResult = usePublicBooks(shelfTab === 'random' ? `books?sort=random&pageSize=6&seed=${seed}` : null, shelfTab === 'done' ? sections?.done ?? [] : sections?.fresh ?? [])
  const shelf = shelfResult.books
  const voices = useMemo(
    () =>
      comments
        .filter((c) => c.targetType === 'paragraph' && !c.replyToId)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
        .slice(0, 8),
    [comments],
  )

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
      <section className="-mx-4 sm:mx-0 sm:mt-4" aria-label="海风团原创文库">
        <HeroCarousel />
      </section>

      {/* 分类入口 */}
      <section className="border-b py-2">
        <div className="no-scrollbar -mx-4 flex justify-between gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {CATEGORIES.map((c) => (
            <Link
              key={c.id}
              to={`/browse?category=${encodeURIComponent(c.id)}`}
              className="group flex shrink-0 items-center gap-1.5 rounded-md px-2 py-2 text-sm transition-colors hover:bg-accent"
            >
              <CategoryIcon name={c.icon} className="size-4 text-primary" />
              {c.id}
            </Link>
          ))}
        </div>
      </section>

      {/* 热门连载 */}
      <section className="mt-5 sm:mt-7">
        <SectionHeader
          title="热门连载"
          className="mb-4 items-center [&_h2]:border-l-4 [&_h2]:border-rose-300 [&_h2]:pl-2.5 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:tracking-normal"
          action={
            <Tabs value={cat} onValueChange={(v) => setCat(v as typeof cat)}>
              <TabsList variant="line" className="h-8">
                <TabsTrigger value="全部" className="px-2 text-xs">全部</TabsTrigger>
                {HOT_TABS.filter(category => serials.some(book => book.category === category)).map((c) => (
                  <TabsTrigger key={c} value={c} className="px-2 text-xs">
                    {c}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          }
        />
        {!hot.length && <Link className="block py-6 text-sm text-primary" to="/browse">{hotResult.error ?? '暂无热门连载，去书库看看'}</Link>}
        <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 sm:gap-x-5 md:grid-cols-6">
          {hot.map((b, index) => (
            <BookCard key={b.id} book={b} priority={index < 6} />
          ))}
        </div>
      </section>

      {/* 最近更新 + 榜单 */}
      <section className="mt-8 grid gap-3 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <SectionHeader
            title="最近更新"
            subtitle="刚更新的章节，点进去就能看"
            href="/browse?sort=new"
            action={
              <Tabs value={updateCat} onValueChange={(v) => setUpdateCat(v as typeof updateCat)}>
                <TabsList variant="line" className="h-8">
                  {(['全部', ...UPDATE_TABS] as const).map((c) => (
                    <TabsTrigger key={c} value={c} className="px-2 text-xs">
                      {c}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            }
          />
          <ItemGroup className="overflow-hidden rounded-lg border border-border bg-card">
            {updateResult.error && <p className="p-4 text-sm text-muted-foreground">{updateResult.error}</p>}
            {updates.map((b) => (
              <UpdateRow key={b.id} book={b} />
            ))}
          </ItemGroup>
        </div>

        <div className="min-w-0 lg:col-span-5">
          <SectionHeader
            title="排行榜"
            href="/ranking"
            action={
              <Tabs value={rankTab} onValueChange={(v) => setRankTab(v as typeof rankTab)}>
                <TabsList variant="line" className="h-8">
                  <TabsTrigger value="hot" className="gap-1 px-2 text-xs">
                    <Flame className="size-3.5" />
                    人气
                  </TabsTrigger>
                  <TabsTrigger value="rise" className="gap-1 px-2 text-xs">
                    <TrendingUp className="size-3.5" />
                    飙升
                  </TabsTrigger>
                  <TabsTrigger value="new" className="gap-1 px-2 text-xs">
                    <Sparkles className="size-3.5" />
                    新书
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            }
          />
          <ItemGroup className="overflow-hidden rounded-lg border border-border bg-card">
            {ranked.map((b, i) => (
              <BookRankItem key={b.id} book={b} rank={i + 1} metric={rankTab === 'rise' ? 'trend' : rankTab === 'new' ? 'views' : 'hot'} />
            ))}
          </ItemGroup>
        </div>
      </section>

      {voices.length > 0 && <section className="mt-8">
        <SectionHeader title="最新段评" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {voices.map((c) => (
            <VoiceCard key={c.id} comment={c} />
          ))}
        </div>
      </section>}

      {/* 新书 / 完本 / 随机 */}
      <section className="mt-8">
        <SectionHeader
          title="随便看看"
          subtitle="新书、完本，或者交给随机"
          action={
            <div className="flex items-center gap-2">
              <Tabs value={shelfTab} onValueChange={(v) => setShelfTab(v as typeof shelfTab)}>
                <TabsList variant="line" className="h-8">
                  <TabsTrigger value="new" className="px-2 text-xs">
                    新书速递
                  </TabsTrigger>
                  <TabsTrigger value="done" className="px-2 text-xs">
                    完本佳作
                  </TabsTrigger>
                  <TabsTrigger value="random" className="px-2 text-xs">
                    随机推荐
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              {shelfTab === 'random' && (
                <Button variant="outline" size="icon-sm" onClick={() => setSeed((s) => s + 1)} aria-label="换一批">
                  <RefreshCw className="size-3.5" />
                </Button>
              )}
            </div>
          }
        />
        <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-6">
          {shelfResult.error && <p className="col-span-full py-4 text-sm text-muted-foreground">{shelfResult.error}</p>}
          {shelf.map((b) => (
            <BookCard key={b.id} book={b} />
          ))}
        </div>
      </section>

      {/* 推广位 */}
      <section className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {promos.slice(0, 5).map((p) => (
          <PromoCard key={p.id} promo={p} />
        ))}
      </section>

      {promos[5] && <section className="mt-8"><PromoBanner promo={promos[5]} /></section>}
    </div>
  )
}

function HeroCarousel() {
  const hero = useContentHero(HERO_SLIDES)
  const books = useBooks()
  const auto = useMotionMode() === 'full'
  const [paused, setPaused] = useState(false)
  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    if (!api) return
    const onSelect = () => setCurrent(api.selectedScrollSnap())
    onSelect()
    api.on('select', onSelect).on('reInit', onSelect)
    return () => { api.off('select', onSelect).off('reInit', onSelect) }
  }, [api])

  useEffect(() => {
    if (!api || !auto || paused || hero.length < 2) return
    const t = window.setInterval(() => {
      if (document.hidden || api.rootNode().parentElement?.matches(':hover, :focus-within')) return
      api.scrollNext()
    }, 6500)
    return () => window.clearInterval(t)
  }, [api, auto, paused, hero.length])

  if (!hero.length) return (
    <div className="relative isolate flex h-60 flex-col items-start justify-center overflow-hidden bg-cyan-950 px-6 text-white sm:h-72 sm:px-12">
      <picture className="absolute inset-0 -z-10">
        <source media="(max-width: 639px)" srcSet="/hero/sea-letter-mobile.webp" />
        <img src="/hero/sea-letter.webp" alt="" fetchPriority="high" className="size-full object-cover object-[75%_center]" />
      </picture>
      <h1 className="text-2xl font-bold sm:text-3xl">有男不玩ML <span className="block sm:inline">海风团原创文库</span></h1>
      <Button asChild variant="secondary" className="mt-5"><Link to="/browse">浏览书库<ArrowRight /></Link></Button>
    </div>
  )

  const active = hero[current] ?? hero[0]
  return (
    <Carousel aria-label="首页推荐" setApi={setApi} opts={{ loop: hero.length > 1, duration: auto ? 25 : 0 }}>
      <CarouselContent className="ml-0">
        {hero.map((promo, index) => (
          <CarouselItem key={promo.id} className="pl-0" inert={index !== current}>
            <HeroSlide promo={promo} first={index === 0} book={books.find(book => book.id === promo.bookId)} />
          </CarouselItem>
        ))}
      </CarouselContent>
      <div className="flex min-h-12 items-center gap-2 border-b px-3 sm:px-1">
        <Button asChild variant="link" size="sm" className="max-w-full shrink px-0">
          <Link to={active.href}><span className="truncate">{active.cta}</span><ArrowRight /></Link>
        </Button>
        <span className="hidden min-w-0 truncate text-sm text-muted-foreground sm:block">{active.desc}</span>
        {hero.length > 1 && <div className="ml-auto flex shrink-0 items-center gap-1">
          {auto && <Button variant="ghost" size="icon-sm" onClick={() => setPaused(!paused)} aria-label={paused ? '继续轮播' : '暂停轮播'}>
            {paused ? <Play /> : <Pause />}
          </Button>}
          <Button variant="ghost" size="icon-sm" onClick={() => api?.scrollPrev()} aria-label="上一张"><ChevronLeft /></Button>
          <span className="text-xs tabular-nums text-muted-foreground">{current + 1} / {hero.length}</span>
          <Button variant="ghost" size="icon-sm" onClick={() => api?.scrollNext()} aria-label="下一张"><ChevronRight /></Button>
        </div>}
      </div>
    </Carousel>
  )
}

function HeroSlide({ promo, first, book }: { promo: Promo; first: boolean; book?: Book }) {
  const [failedPoster, setFailedPoster] = useState<string>()
  const [failedCover, setFailedCover] = useState<string | null>()
  const poster = promo.image?.trim()
  const showPoster = poster && poster !== failedPoster
  const cover = book?.coverUrl && book.coverUrl !== failedCover ? assetUrl(book.coverUrl) : null
  return (
    <Link to={promo.href} aria-label={`${promo.title} · ${promo.subtitle} · ${promo.cta}`}
      data-hero-layout={showPoster ? 'poster' : cover ? 'cover' : 'text'}
      className="group relative isolate flex h-[clamp(12rem,40vw,22rem)] items-center justify-center overflow-hidden bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:rounded-lg">
      {showPoster ? (
        <>
          <div aria-hidden className="absolute inset-0 -z-10 scale-110 bg-cover bg-center blur-2xl" style={{ backgroundImage: `url(${JSON.stringify(assetUrl(poster))})` }} />
          <img src={assetUrl(poster)} alt={promo.title} draggable={false} fetchPriority={first ? 'high' : 'low'}
            className="size-full object-contain" onError={() => setFailedPoster(poster)} />
        </>
      ) : (
        <>
          {cover && <img src={cover} alt="" draggable={false} loading={first ? 'eager' : 'lazy'} decoding="async" className="absolute inset-0 -z-10 size-full object-cover object-[center_35%] opacity-20 dark:opacity-15" />}
          <div className={cn('flex w-full items-center justify-between gap-4 px-5 sm:px-[9%]', !cover && 'justify-center text-center')}>
            <div className="min-w-0 max-w-2xl [overflow-wrap:anywhere]">
              <div className={cn('flex items-center gap-2 text-xs', !cover && 'justify-center')}>
                <Badge variant="outline" className="max-w-32 truncate">{promo.badge}</Badge>
                {book && <span className="truncate">{book.author}</span>}
              </div>
              <h2 className="mt-3 line-clamp-2 font-serif text-2xl leading-tight font-bold sm:text-4xl lg:text-5xl">{promo.title}</h2>
              <p className="mt-2 line-clamp-2 text-sm leading-relaxed sm:mt-4 sm:text-lg">{promo.subtitle}</p>
              {book && <p className="mt-4 hidden items-center gap-2 text-sm sm:flex">
                <BookOpen />{book.category}
                {book.rating > 0 && <><Star className="ml-2 size-4 fill-amber-400 text-amber-600" />{book.rating.toFixed(1)}</>}
              </p>}
            </div>
            {book && cover && <div className="w-[28%] max-w-[clamp(6rem,21vw,11.5rem)] shrink-0 sm:mr-[6%]">
              <BookCover book={book} fluid onImageError={() => setFailedCover(book.coverUrl)} className="shadow-xl transition-transform group-hover:-translate-y-1" />
            </div>}
          </div>
        </>
      )}
    </Link>
  )
}

function UpdateRow({ book }: { book: Book }) {
  const chapters = useChapters(book.id)
  const latest = chapters[chapters.length - 1]
  return (
    <BookRow
      book={book}
      meta={
        <span className="flex min-w-0 flex-col items-end">
          <span className="max-w-40 truncate text-[11px] text-foreground">{latest?.title ?? '暂无章节'}</span>
          <span className="text-[10px] text-muted-foreground"><TimeAgo date={latest?.publishedAt ?? book.updatedAt} /></span>
        </span>
      }
    />
  )
}

function VoiceCard({ comment }: { comment: { id: string; authorId: string; content: string; bookId?: string; likes: number } }) {
  const user = useUser(comment.authorId)
  const books = useBooks()
  const book = books.find((b) => b.id === comment.bookId)
  return (
    <Link
      to={book ? `/book/${book.id}` : '/browse'}
      className="group flex flex-col gap-2 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-accent/40"
    >
      <div className="flex items-center gap-2">
        <UserAvatar user={user} size="xs" />
        <span className="truncate text-xs font-medium">{user?.name ?? '书友'}</span>
        <LevelBadge level={levelOf(user?.exp ?? 0)} size="xs" />
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <ThumbsUp className="size-3" />
          {formatCount(comment.likes)}
        </span>
      </div>
      <p className="line-clamp-2 text-[13px] leading-relaxed">{comment.content}</p>
      <Item size="xs" className="bg-muted/50 px-2">
        <ItemMedia>
          <BookCover book={book ?? { id: '', title: '作品', author: '' }} size="xs" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="text-[11px]">《{book?.title ?? '作品'}》</ItemTitle>
          <ItemDescription className="truncate text-[10px]">
            <MessageCircle className="mr-1 inline size-2.5" />
            段落评论
          </ItemDescription>
        </ItemContent>
      </Item>
    </Link>
  )
}
