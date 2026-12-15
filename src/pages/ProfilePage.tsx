import { Award, BadgeCheck, BookOpen, Calendar, ExternalLink, List, MapPin, PenLine, Settings, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'

import { EmptyState } from '@/components/common/EmptyState'
import { BookCard } from '@/components/book/BookCard'
import { ReviewCard } from '@/components/book/ReviewCard'
import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { PrivateReadingFootprint, ProfileBannerPanel } from '@/components/common/ProfilePanels'
import { FollowButton } from '@/components/social/FollowButton'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatCount, formatDate } from '@/lib/utils'
import { useContentBooklists, useContentReviews } from '@/lib/content-hooks'
import { useBookService, useBooks } from '@/services/book.service'
import { levelOf } from '@/services/level.service'
import { ROLE_LABEL, useCurrentUser, useUser } from '@/services/user.service'
import { loadInteractions } from '@/services/social.service'
import { ProfileVisibility } from './TiebaVerification'
import { useUIStore } from '@/services/ui.service'
import { apiRequest } from '@/lib/api'
import type { Book } from '@/types'

export default function ProfilePage() {
  const { id } = useParams()
  const user = useUser(id)
  const me = useCurrentUser()
  const reviews = useContentReviews()
  const booklists = useContentBooklists()
  const shelf = useBookService((s) => s.shelf)
  const myId = me?.id
  const books = useBooks()
  const [library, setLibrary] = useState<{ userId: string; books: Book[] }>()
  useEffect(() => {
    if (!myId || myId !== id) return
    let cancelled = false
    void apiRequest<Book[]>('me/library/books').then((items) => { if (!cancelled) setLibrary({ userId: myId, books: items }) }).catch(() => {})
    return () => { cancelled = true }
  }, [id, myId])
  const libraryBooks = library?.userId === me?.id ? library?.books ?? books : books

  const userReviews = useMemo(() => reviews.filter((r) => r.authorId === id), [reviews, id])
  const userLists = useMemo(() => booklists.filter((l) => l.creatorId === id), [booklists, id])
  const shelfBooks = useMemo(() => shelf.map((i) => libraryBooks.find((b) => b.id === i.bookId)).filter((b): b is NonNullable<typeof b> => !!b), [shelf, libraryBooks])
  const authorBooks = useMemo(() => books.filter((b) => b.authorId === id), [books, id])
  const reviewIdKey = useMemo(() => userReviews.map(review => review.id).join(','), [userReviews])
  useEffect(() => {
    if (!me || !id) return
    void loadInteractions({ userIds: [id], reviewIds: reviewIdKey ? reviewIdKey.split(',') : [] })
  }, [me?.id, id, reviewIdKey])

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-xl">没有找到这个用户</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/browse">去书库看看</Link>
        </Button>
      </div>
    )
  }

  const isMe = me?.id === user.id
  const tieba = user.tieba

  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-5 sm:px-6 sm:pt-7">
      <ProfileBannerPanel banner={user.profileBanner} url={user.profileBannerUrl} editable={isMe} />
      <section className="relative mx-2 -mt-8 rounded-2xl border bg-card p-4 shadow-sm sm:mx-6 sm:-mt-10 sm:p-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <UserAvatar user={user} size="xl" className="ring-4 ring-background max-sm:size-16! max-sm:text-2xl!" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold [overflow-wrap:anywhere] sm:text-2xl">{user.name}</h1>
                {tieba?.badge && <span title="贴吧资料已通过人工审核" className="inline-flex items-center gap-1 text-sm font-medium text-cyan-800 dark:text-cyan-300"><BadgeCheck className="size-5 fill-cyan-700 text-white dark:fill-cyan-400 dark:text-cyan-950" />认证吧友</span>}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <LevelBadge level={levelOf(user.exp)} size="md" />
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">{ROLE_LABEL[user.role]}</span>
              </div>
            </div>
            {isMe ? (
              <div className="flex flex-wrap gap-2 max-sm:w-full">
                <Button variant="outline" size="sm" onClick={() => useUIStore.getState().setSettingsTab('profile')}>
                  <Settings />编辑资料
                </Button>
                <ProfileVisibility key={user.id} />
              </div>
            ) : (
              <FollowButton userId={user.id} size="default" />
            )}
          </div>

          {user.bio && <p className="mt-4 text-sm leading-relaxed [overflow-wrap:anywhere]">{user.bio}</p>}

          {(tieba?.nickname || tieba?.followedBars || tieba?.profileUrl) && (
            <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 border-l-2 border-cyan-500/60 pl-3 text-sm [overflow-wrap:anywhere]">
              {tieba.nickname && <span><span className="mr-2 text-muted-foreground">贴吧昵称</span>{tieba.nickname}</span>}
              {tieba.followedBars && <span><span className="mr-2 text-muted-foreground">关注的贴吧</span>{tieba.followedBars}</span>}
              {tieba.profileUrl && <a className="inline-flex items-center gap-1 text-primary hover:underline" href={tieba.profileUrl} target="_blank" rel="noopener noreferrer">贴吧主页<ExternalLink className="size-3.5" /></a>}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {user.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3" />
                {user.location}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Calendar className="size-3" />
              {formatDate(user.joinedAt)} 加入
            </span>
          </div>

          <div className="mt-6 grid max-w-sm grid-cols-4 divide-x">
            <Stat label="关注" value={formatCount(user.following)} />
            <Stat label="粉丝" value={formatCount(user.followers)} />
            <Stat label="获赞" value={formatCount(user.stats?.likesReceived ?? 0)} />
            <Stat label="书评" value={formatCount(user.stats?.reviews ?? 0)} />
          </div>
        </div>
      </section>

      {isMe && <PrivateReadingFootprint key={user.id} userId={user.id} />}

      <Tabs key={user.id} defaultValue={authorBooks.length ? 'works' : 'reviews'} className="mt-6">
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="reviews" className="gap-1.5">
            <PenLine className="size-3.5" />
            书评 {user.stats?.reviews ?? userReviews.length}
          </TabsTrigger>
          <TabsTrigger value="lists" className="gap-1.5">
            <List className="size-3.5" />
            书单 {user.stats?.booklists ?? userLists.length}
          </TabsTrigger>
          {authorBooks.length > 0 && (
            <TabsTrigger value="works" className="gap-1.5">
              <BookOpen className="size-3.5" />
              作品 {user.stats?.books ?? authorBooks.length}
            </TabsTrigger>
          )}
          <TabsTrigger value="badges" className="gap-1.5">
            <Award className="size-3.5" />
            徽章
          </TabsTrigger>
          {isMe && (
            <TabsTrigger value="shelf" className="gap-1.5">
              <Star className="size-3.5" />
              我的收藏
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="reviews" className="mt-4 space-y-4">
          {(user.stats?.reviews ?? 0) > userReviews.length && <p className="text-xs text-muted-foreground">最近 {userReviews.length} 篇书评 · 共 {user.stats?.reviews} 篇</p>}
          {userReviews.map((r) => (
            <ReviewCard key={r.id} review={r} showBook />
          ))}
          {userReviews.length === 0 && <EmptyState icon="review" title="还没有写书评" />}
        </TabsContent>

        <TabsContent value="lists" className="mt-4 grid gap-3 sm:grid-cols-2">
          {(user.stats?.booklists ?? 0) > userLists.length && <p className="text-xs text-muted-foreground sm:col-span-2">最近 {userLists.length} 份书单 · 共 {user.stats?.booklists} 份</p>}
          {userLists.map((l) => (
            <Link key={l.id} to={`/community?list=${encodeURIComponent(l.id)}#list-${l.id}`} className="rounded-xl border border-border/70 bg-card p-4 transition-colors hover:border-primary/40">
              <h3 className="text-base font-bold">{l.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{l.description}</p>
              <p className="mt-3 text-[11px] text-muted-foreground">
                {l.bookIds.length} 本 · {formatCount(l.saves)} 人收藏
              </p>
            </Link>
          ))}
          {userLists.length === 0 && <EmptyState icon="list" title="还没有创建书单" className="sm:col-span-2" />}
        </TabsContent>

        {authorBooks.length > 0 && (
          <TabsContent value="works" className="mt-4">
            {(user.stats?.books ?? 0) > authorBooks.length && <p className="mb-4 text-xs text-muted-foreground">最近 {authorBooks.length} 部作品 · 共 {user.stats?.books} 部</p>}
            <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 md:grid-cols-6">
              {authorBooks.map((b) => (
                <BookCard key={b.id} book={b} />
              ))}
            </div>
          </TabsContent>
        )}

        <TabsContent value="badges" className="mt-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {tieba?.badge && <div className="flex items-center gap-2 rounded-lg border bg-card p-3 text-sm font-medium"><BadgeCheck className="size-5 shrink-0 text-cyan-700 dark:text-cyan-300" />认证吧友</div>}
            {user.badges.map((b) => (
              <div key={b} className="flex items-center gap-3 rounded-lg border border-border/70 bg-card p-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Award className="size-4" />
                </span>
                <span className="text-sm font-medium">{b}</span>
              </div>
            ))}
            {!tieba?.badge && user.badges.length === 0 && <EmptyState icon="award" title="还没有徽章" className="col-span-full" />}
          </div>
        </TabsContent>

        {isMe && (
          <TabsContent value="shelf" className="mt-4">
            <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 md:grid-cols-6">
              {shelfBooks.map((b) => (
                <BookCard key={b.id} book={b} />
              ))}
            </div>
            {shelfBooks.length === 0 && <EmptyState icon="inbox" title="书架还是空的" />}
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center">
      <p className="text-base font-bold sm:text-lg">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  )
}
