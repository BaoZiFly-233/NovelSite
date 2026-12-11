import { Award, BookOpen, Calendar, List, MapPin, MessageSquare, PenLine, Settings, Star } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { BookCard } from '@/components/book/BookCard'
import { ReviewCard } from '@/components/book/ReviewCard'
import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { FollowButton } from '@/components/social/FollowButton'
import { PostCard } from '@/components/social/PostCard'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatCount, formatDate } from '@/lib/utils'
import { useBookService, useBooks } from '@/services/book.service'
import { levelProgress } from '@/services/level.service'
import { useSocialService } from '@/services/social.service'
import { ROLE_LABEL, useCurrentUser, useUser } from '@/services/user.service'

export default function ProfilePage() {
  const { id } = useParams()
  const user = useUser(id)
  const me = useCurrentUser()
  const posts = useSocialService((s) => s.posts)
  const comments = useSocialService((s) => s.comments)
  const reviews = useSocialService((s) => s.reviews)
  const booklists = useSocialService((s) => s.booklists)
  const shelf = useBookService((s) => s.shelf)
  const books = useBooks()
  const [tab, setTab] = useState('posts')

  const userPosts = useMemo(() => posts.filter((p) => p.authorId === id).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)), [posts, id])
  const userReviews = useMemo(() => reviews.filter((r) => r.authorId === id), [reviews, id])
  const userLists = useMemo(() => booklists.filter((l) => l.creatorId === id), [booklists, id])
  const likesReceived = useMemo(
    () =>
      userPosts.reduce((n, p) => n + p.likes, 0) +
      comments.filter((c) => c.authorId === id).reduce((n, c) => n + c.likes, 0) +
      userReviews.reduce((n, r) => n + r.likes, 0),
    [userPosts, comments, userReviews, id],
  )
  const shelfBooks = useMemo(() => shelf.map((i) => books.find((b) => b.id === i.bookId)).filter((b): b is NonNullable<typeof b> => !!b), [shelf, books])
  const authorBooks = useMemo(() => books.filter((b) => b.authorId === id), [books, id])

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-xl">没有找到这个用户</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/community">去社区看看</Link>
        </Button>
      </div>
    )
  }

  const isMe = me?.id === user.id
  const prog = levelProgress(user.exp)

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <section className="overflow-hidden rounded-lg border border-border/70 bg-card">
        <div
          className="h-24 bg-muted/60 sm:h-32"
          style={{
            backgroundImage: 'radial-gradient(color-mix(in oklab, var(--foreground) 14%, transparent) 1px, transparent 1px)',
            backgroundSize: '14px 14px',
          }}
        />
        <div className="px-5 pb-5 sm:px-8">
          <div className="-mt-10 flex flex-wrap items-end gap-4 sm:-mt-12">
            <UserAvatar user={user} size="xl" className="ring-4 ring-card" />
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold sm:text-2xl">{user.name}</h1>
                <LevelBadge level={prog.level.level} size="md" />
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">{ROLE_LABEL[user.role]}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{prog.level.title}</p>
            </div>
            {isMe ? (
              <Button asChild variant="outline" size="sm">
                <Link to="/settings">
                  <Settings className="size-3.5" />
                  编辑资料
                </Link>
              </Button>
            ) : (
              <FollowButton userId={user.id} size="default" />
            )}
          </div>

          <p className="mt-4 text-sm leading-relaxed">{user.bio || '这个人很安静，还没有写签名。'}</p>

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

          {/* 等级进度 */}
          <div className="mt-4 max-w-md">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full transition-all" style={{ width: `${prog.percent}%`, background: prog.level.color }} />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {prog.next ? `经验 ${user.exp} / ${prog.next.need} · 距离 LV${prog.next.level} 还差 ${prog.remain}` : `经验 ${user.exp} · 已满级`}
            </p>
          </div>

          <div className="mt-5 grid max-w-lg grid-cols-4 gap-2 rounded-lg bg-muted/50 p-3">
            <Stat label="关注" value={formatCount(user.following)} />
            <Stat label="粉丝" value={formatCount(user.followers)} />
            <Stat label="获赞" value={formatCount(likesReceived)} />
            <Stat label="书评" value={formatCount(userReviews.length)} />
          </div>
        </div>
      </section>

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="posts" className="gap-1.5">
            <MessageSquare className="size-3.5" />
            动态 {userPosts.length}
          </TabsTrigger>
          <TabsTrigger value="reviews" className="gap-1.5">
            <PenLine className="size-3.5" />
            书评 {userReviews.length}
          </TabsTrigger>
          <TabsTrigger value="lists" className="gap-1.5">
            <List className="size-3.5" />
            书单 {userLists.length}
          </TabsTrigger>
          {authorBooks.length > 0 && (
            <TabsTrigger value="works" className="gap-1.5">
              <BookOpen className="size-3.5" />
              作品 {authorBooks.length}
            </TabsTrigger>
          )}
          <TabsTrigger value="badges" className="gap-1.5">
            <Award className="size-3.5" />
            徽章
          </TabsTrigger>
          {isMe && (
            <TabsTrigger value="shelf" className="gap-1.5">
              <Star className="size-3.5" />
              收藏
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="posts" className="mt-4 space-y-4">
          {userPosts.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
          {userPosts.length === 0 && <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">还没有发布动态</p>}
        </TabsContent>

        <TabsContent value="reviews" className="mt-4 space-y-4">
          {userReviews.map((r) => (
            <ReviewCard key={r.id} review={r} showBook />
          ))}
          {userReviews.length === 0 && <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">还没有写书评</p>}
        </TabsContent>

        <TabsContent value="lists" className="mt-4 grid gap-3 sm:grid-cols-2">
          {userLists.map((l) => (
            <Link key={l.id} to="/community?tab=lists" className="rounded-lg border border-border/70 bg-card p-4 transition-colors hover:border-primary/40">
              <h3 className="text-base font-bold">{l.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{l.description}</p>
              <p className="mt-3 text-[11px] text-muted-foreground">
                {l.bookIds.length} 本 · {formatCount(l.saves)} 人收藏
              </p>
            </Link>
          ))}
          {userLists.length === 0 && <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground sm:col-span-2">还没有创建书单</p>}
        </TabsContent>

        {authorBooks.length > 0 && (
          <TabsContent value="works" className="mt-4">
            <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 md:grid-cols-6">
              {authorBooks.map((b) => (
                <BookCard key={b.id} book={b} />
              ))}
            </div>
          </TabsContent>
        )}

        <TabsContent value="badges" className="mt-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {user.badges.map((b) => (
              <div key={b} className="flex items-center gap-3 rounded-lg border border-border/70 bg-card p-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Award className="size-4" />
                </span>
                <span className="text-sm font-medium">{b}</span>
              </div>
            ))}
            {user.badges.length === 0 && <p className="col-span-full py-10 text-center text-sm text-muted-foreground">还没有徽章</p>}
          </div>
        </TabsContent>

        {isMe && (
          <TabsContent value="shelf" className="mt-4">
            <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 md:grid-cols-6">
              {shelfBooks.map((b) => (
                <BookCard key={b.id} book={b} />
              ))}
            </div>
            {shelfBooks.length === 0 && <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">书架还是空的</p>}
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
