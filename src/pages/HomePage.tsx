import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Flame, Heart, MessageCircle, RefreshCw, Sparkles, Star, ThumbsUp, TrendingUp, Users } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { BookCard, BookRankItem, BookRow } from '@/components/book/BookCard'
import { BookCover } from '@/components/common/BookCover'
import { CategoryIcon } from '@/components/common/CategoryIcon'
import { LevelBadge } from '@/components/common/LevelBadge'
import { PromoBanner, PromoCard } from '@/components/common/Promo'
import { SectionHeader } from '@/components/common/SectionHeader'
import { UserAvatar } from '@/components/common/UserAvatar'
import { NumberTicker } from '@/components/magicui/NumberTicker'
import { PostCard } from '@/components/social/PostCard'
import { UserCard } from '@/components/social/UserCard'
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { type CarouselApi, Carousel, CarouselContent, CarouselItem } from '@/components/ui/carousel'
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CATEGORIES } from '@/config/site'
import { SEED_TOPICS } from '@/data/community'
import { HERO_SLIDES, PROMOS } from '@/data/promo'
import { useContentComments, useContentHero, useContentPosts, useContentPromos, useContentTopics, useContentUsers } from '@/lib/content-hooks'
import { cn, formatCount, mulberry32, shuffle } from '@/lib/utils'
import { rankBooks, useBooks, useChapters } from '@/services/book.service'
import { levelOf } from '@/services/level.service'
import { useUser } from '@/services/user.service'
import type { Book, CategoryId, Promo } from '@/types'

const HOT_TABS: CategoryId[] = ['玄幻', '仙侠', '科幻', '悬疑', '言情', '轻小说']
const UPDATE_TABS: CategoryId[] = ['玄幻', '仙侠', '奇幻', '科幻', '悬疑', '言情', '历史', '都市', '轻小说', '无限流']
const HERO_ICONS: Record<string, typeof Sparkles> = { Sparkles, Users, Heart, BookOpen }

export default function HomePage() {
  const books = useBooks()
  const posts = useContentPosts()
  const comments = useContentComments()
  const users = useContentUsers()
  const promos = useContentPromos(PROMOS)
  const topics = useContentTopics(SEED_TOPICS)
  const [cat, setCat] = useState<CategoryId>('玄幻')
  const [updateCat, setUpdateCat] = useState<'全部' | CategoryId>('全部')
  const [rankTab, setRankTab] = useState<'hot' | 'rise' | 'new'>('hot')
  const [shelfTab, setShelfTab] = useState<'new' | 'done' | 'random'>('new')
  const [seed, setSeed] = useState(0)

  // 分类下不足 12 本时，用其他分类的热门作品补齐，保证版面饱满
  const hot = useMemo(() => {
    const own = rankBooks(books, 'hot', cat).slice(0, 12)
    if (own.length >= 12) return own
    const ids = new Set(own.map((b) => b.id))
    return [...own, ...rankBooks(books, 'hot').filter((b) => !ids.has(b.id))].slice(0, 12)
  }, [books, cat])
  const ranked = useMemo(() => rankBooks(books, rankTab).slice(0, 8), [books, rankTab])
  const updates = useMemo(() => rankBooks(books, 'new', updateCat).slice(0, 10), [books, updateCat])
  const shelf = useMemo(() => {
    if (shelfTab === 'new') return rankBooks(books, 'new').slice(0, 6)
    if (shelfTab === 'done') return rankBooks(books, 'done').slice(0, 6)
    return shuffle(books, mulberry32(seed + 7)).slice(0, 6)
  }, [books, shelfTab, seed])
  const voices = useMemo(
    () =>
      comments
        .filter((c) => c.targetType === 'paragraph' && !c.replyToId)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
        .slice(0, 8),
    [comments],
  )
  const feed = useMemo(() => [...posts].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 3), [posts])

  const stats = [
    { label: '原创作品', value: books.length },
    { label: '连载中', value: books.filter((b) => b.status === 'serial').length },
    { label: '已完结', value: books.filter((b) => b.status === 'done').length },
    { label: '驻站书友', value: Object.keys(users).length },
  ]

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-4 sm:px-6">
      {/* 首屏 */}
      <section className="grid gap-3 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <HeroCarousel />
        </div>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:col-span-4 lg:grid-cols-1">
          <PromoCard promo={promos[0]!} />
          <PromoCard promo={promos[1]!} />
        </div>
      </section>

      {/* 指标 */}
      <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="flex items-baseline justify-between rounded-lg border border-border bg-card px-4 py-3">
            <span className="text-xs text-muted-foreground">{s.label}</span>
            <span className="text-xl font-semibold tracking-tight">
              <NumberTicker value={s.value} />
            </span>
          </div>
        ))}
      </section>

      {/* 分类入口 */}
      <section className="mt-3">
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {CATEGORIES.map((c) => (
            <Link
              key={c.id}
              to={`/browse?category=${encodeURIComponent(c.id)}`}
              className="group flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs transition-colors hover:bg-accent"
            >
              <CategoryIcon name={c.icon} className="size-3.5 text-muted-foreground transition-colors group-hover:text-primary" />
              {c.id}
            </Link>
          ))}
        </div>
      </section>

      {/* 热门连载 */}
      <section className="mt-8">
        <SectionHeader
          title="热门连载"
          subtitle="正在被最多人追读的作品"
          href="/browse"
          action={
            <Tabs value={cat} onValueChange={(v) => setCat(v as CategoryId)}>
              <TabsList variant="line" className="h-8">
                {HOT_TABS.map((c) => (
                  <TabsTrigger key={c} value={c} className="px-2 text-xs">
                    {c}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          }
        />
        <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6">
          {hot.map((b) => (
            <BookCard key={b.id} book={b} />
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

      {/* 最新段评 */}
      <section className="mt-8">
        <SectionHeader title="最新段评" subtitle="阅读页里点击段落，就能看到虚线下的讨论" href="/book/b1" more="去写段评" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {voices.map((c) => (
            <VoiceCard key={c.id} comment={c} />
          ))}
        </div>
      </section>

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
          {shelf.map((b) => (
            <BookCard key={b.id} book={b} />
          ))}
        </div>
      </section>

      {/* 社区 */}
      <section className="mt-8 grid gap-3 lg:grid-cols-12">
        <div className="min-w-0 space-y-3 lg:col-span-8">
          <SectionHeader title="社区动态" subtitle="书友们的读书日常" href="/community" />
          {feed.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
        </div>
        <aside className="min-w-0 space-y-3 lg:col-span-4">
          <div className="rounded-lg border border-border bg-card p-4">
            <h3 className="text-sm font-semibold">热门话题</h3>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[...topics]
                .sort((a, b) => b.heat - a.heat)
                .map((t) => (
                  <Link key={t.id} to={`/community?tab=feed&topic=${encodeURIComponent(t.name)}`}>
                    <Badge variant="secondary" className="font-normal hover:bg-accent">
                      #{t.name}#
                      <span className="ml-1 text-[10px] text-muted-foreground">{formatCount(t.posts)}</span>
                    </Badge>
                  </Link>
                ))}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <h3 className="text-sm font-semibold">活跃书友</h3>
            <div className="mt-3 space-y-3">
              {['u_r2', 'u_a4', 'u_r9', 'u_r10'].map((id) => (
                <UserCard key={id} userId={id} />
              ))}
            </div>
          </div>
          <PromoCard promo={promos[3]!} />
        </aside>
      </section>

      {/* 推广位 */}
      <section className="mt-8 grid gap-3 sm:grid-cols-3">
        {promos.slice(2, 5).map((p) => (
          <PromoCard key={p.id} promo={p} />
        ))}
      </section>

      <section className="mt-8">
        <PromoBanner promo={promos[5]!} />
      </section>
    </div>
  )
}

function HeroCarousel() {
  const navigate = useNavigate()
  const hero = useContentHero(HERO_SLIDES)
  const [api, setApi] = useState<CarouselApi>()
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    if (!api) return
    setCurrent(api.selectedScrollSnap())
    api.on('select', () => setCurrent(api.selectedScrollSnap()))
  }, [api])

  useEffect(() => {
    if (!api) return
    const t = window.setInterval(() => api.scrollNext(), 6500)
    return () => window.clearInterval(t)
  }, [api])

  return (
    <div className="relative">
      <Carousel setApi={setApi} opts={{ loop: true }}>
        <CarouselContent>
          {hero.map((s) => (
            <CarouselItem key={s.id}>
              <HeroSlide promo={s} onGo={() => navigate(s.href)} />
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
      <div className="absolute right-3 bottom-3 flex items-center gap-1">
        <div className="mr-1 flex gap-1">
          {hero.map((s, i) => (
            <button
              key={s.id}
              onClick={() => api?.scrollTo(i)}
              className={cn('h-1 rounded-full transition-all', i === current ? 'w-4 bg-primary' : 'w-1 bg-border')}
              aria-label={`第 ${i + 1} 张`}
            />
          ))}
        </div>
        <Button variant="outline" size="icon-xs" onClick={() => api?.scrollPrev()} aria-label="上一张">
          <ChevronLeft className="size-3.5" />
        </Button>
        <Button variant="outline" size="icon-xs" onClick={() => api?.scrollNext()} aria-label="下一张">
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}

function HeroSlide({ promo, onGo }: { promo: Promo; onGo: () => void }) {
  const books = useBooks()
  const book = books.find((b) => b.id === promo.bookId)
  const Icon = HERO_ICONS[promo.icon] ?? Sparkles

  const body = (
    <>
      <div className="flex items-center gap-2">
        <Badge variant={promo.image ? 'secondary' : 'secondary'} className={cn('text-[10px]', promo.image && 'bg-white/20 text-white')}>
          {promo.badge}
        </Badge>
      </div>
      <h2 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">{promo.title}</h2>
      <p className={cn('mt-1 text-sm', promo.image ? 'text-white/90' : 'text-foreground/80')}>{promo.subtitle}</p>
      <p className={cn('mt-1 line-clamp-2 text-xs leading-relaxed', promo.image ? 'text-white/75' : 'text-muted-foreground')}>{promo.desc}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant={promo.image ? 'secondary' : 'default'} onClick={onGo}>
          {promo.cta}
          <ArrowRight className="size-3.5" />
        </Button>
        {book && (
          <span className={cn('inline-flex items-center gap-3 text-xs', promo.image ? 'text-white/80' : 'text-muted-foreground')}>
            <span className={cn('inline-flex items-center gap-0.5', !promo.image && 'text-foreground')}>
              <Star className={cn('size-3', promo.image ? 'fill-white text-white' : 'fill-primary text-primary')} />
              {book.rating.toFixed(1)}
            </span>
            {book.author}
          </span>
        )}
      </div>
    </>
  )

  // 有背景图：整张图片横幅 + 渐变压暗，文字压在图上
  if (promo.image) {
    return (
      <div className="relative h-full min-h-[300px] overflow-hidden rounded-lg border border-border sm:h-[312px] sm:min-h-0">
        <img src={promo.image} alt="" className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/10" />
        <div className="relative flex h-full flex-col justify-center p-4 pb-12 text-white sm:p-6 sm:pb-12">
          <div className="max-w-lg">{body}</div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-[300px] flex-col gap-4 rounded-lg border border-border bg-card p-4 pb-12 sm:h-[312px] sm:min-h-0 sm:flex-row sm:items-center sm:gap-6 sm:p-6 sm:pb-12">
      {book ? (
        <BookCover book={book} size="xl" className="mx-auto w-[120px] sm:mx-0 sm:w-[160px]" />
      ) : (
        <HeroVisual promo={promo} icon={Icon} />
      )}
      <div className="flex min-w-0 flex-1 flex-col">{body}</div>
    </div>
  )
}

/** 活动类轮播的视觉：封面拼贴 / 志愿者头像组，避免空着 */
function HeroVisual({ promo, icon: Icon }: { promo: Promo; icon: typeof Sparkles }) {
  const books = useBooks()
  const users = useContentUsers()
  if (promo.kind === 'recruit') {
    const team = ['u_e2', 'u_e3', 'u_a1', 'u_r8'].map((id) => users[id]).filter(Boolean)
    return (
      <div className="mx-auto flex aspect-[2/3] w-[120px] shrink-0 flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border bg-muted/30 sm:mx-0 sm:w-[160px]">
        <Icon className="size-7 text-muted-foreground" />
        <AvatarGroup className="justify-center">
          {team.map((u) => (
            <Avatar key={u!.id} size="sm">
              <AvatarFallback className={cn('text-[10px] text-white')} style={{ background: `hsl(${u!.hue} 50% 52%)` }}>
                {u!.name.slice(0, 1)}
              </AvatarFallback>
            </Avatar>
          ))}
          <AvatarGroupCount className="size-6 text-[10px]" />
        </AvatarGroup>
        <span className="text-[11px] text-muted-foreground">已有 37 位志愿者</span>
      </div>
    )
  }
  const picks = books.slice(0, 4)
  return (
    <div className="mx-auto grid aspect-[2/3] w-[120px] shrink-0 grid-cols-2 gap-1.5 sm:mx-0 sm:w-[160px]">
      {picks.map((b) => (
        <BookCover key={b.id} book={b} fluid showAuthor={false} />
      ))}
    </div>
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
      to={book ? `/book/${book.id}` : '/community'}
      className="group flex flex-col gap-2 rounded-lg border border-border bg-card p-3 transition-colors hover:bg-accent/40"
    >
      <div className="flex items-center gap-2">
        <UserAvatar user={user} size="xs" />
        <span className="truncate text-xs font-medium">{user?.name ?? '书友'}</span>
        <LevelBadge level={levelOf(user?.exp ?? 0).level} size="xs" />
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <ThumbsUp className="size-3" />
          {formatCount(comment.likes)}
        </span>
      </div>
      <p className="line-clamp-2 text-[13px] leading-relaxed">{comment.content}</p>
      <Item size="xs" className="bg-muted/50 px-2">
        <ItemMedia>
          <BookCover book={book ?? { id: '', title: '作品', author: '', hue: 220 }} size="xs" />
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
