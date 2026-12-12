import { Bookmark, Flame, Hash, ListPlus, MessageSquare, Plus, ThumbsUp, X } from 'lucide-react'
import { EmptyState } from '@/components/common/EmptyState'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useMemo, useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { BookCover } from '@/components/common/BookCover'
import { PromoCard } from '@/components/common/Promo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { PostCard } from '@/components/social/PostCard'
import { PostComposer } from '@/components/social/PostComposer'
import { UserCard } from '@/components/social/UserCard'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { SEED_TOPICS } from '@/data/community'
import { PROMOS } from '@/data/promo'
import { cn, formatCount } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useContentBooklists, useContentPosts, useContentPromos, useContentTopics, useContentUsers } from '@/lib/content-hooks'
import { useSocialService } from '@/services/social.service'
import { useCurrentUser, useUser } from '@/services/user.service'
import type { BookList } from '@/types'

type Tab = 'feed' | 'hot' | 'topics' | 'lists'

export default function CommunityPage() {
  const [params, setParams] = useSearchParams()
  const posts = useContentPosts()
  const booklists = useContentBooklists()
  const following = useSocialService((s) => s.following)
  const users = useContentUsers()
  const topics = useContentTopics(SEED_TOPICS)
  const promos = useContentPromos(PROMOS)
  const me = useCurrentUser()
  const [listOpen, setListOpen] = useState(false)

  const tab = (params.get('tab') as Tab) || 'feed'
  const topic = params.get('topic')

  const setTab = (v: Tab) => {
    const next = new URLSearchParams(params)
    next.set('tab', v)
    if (v !== 'feed') next.delete('topic')
    setParams(next)
  }

  const feed = useMemo(
    () =>
      posts
        .filter((p) => !topic || p.topics.includes(topic))
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)),
    [posts, topic],
  )
  const hot = useMemo(() => [...posts].sort((a, b) => b.likes - a.likes), [posts])
  const suggested = useMemo(
    () => Object.values(users).filter((u) => u.id !== me?.id && !following.includes(u.id)).slice(0, 5),
    [users, me, following],
  )

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold sm:text-3xl">社区</h1>
        <p className="mt-1 text-sm text-muted-foreground">分享读书日常、书单与段落，和同好聊聊</p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            <TabsList variant="line" className="mb-4 h-9 w-full justify-start overflow-x-auto">
              <TabsTrigger value="feed" className="gap-1.5">
                <MessageSquare className="size-3.5" />
                动态
              </TabsTrigger>
              <TabsTrigger value="hot" className="gap-1.5">
                <Flame className="size-3.5" />
                热门
              </TabsTrigger>
              <TabsTrigger value="topics" className="gap-1.5">
                <Hash className="size-3.5" />
                话题
              </TabsTrigger>
              <TabsTrigger value="lists" className="gap-1.5">
                <Bookmark className="size-3.5" />
                书单 {booklists.length}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {tab === 'feed' && (
            <div className="space-y-4">
              {topic && (
                <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5">
                  <Hash className="size-4 text-primary" />
                  <span className="text-sm font-medium">#{topic}#</span>
                  <span className="text-xs text-muted-foreground">{feed.length} 条动态</span>
                  <Button variant="ghost" size="xs" className="ml-auto" onClick={() => setTab('feed')}>
                    <X className="size-3.5" />
                    清除
                  </Button>
                </div>
              )}
              <PostComposer defaultTopic={topic ?? undefined} />
              {feed.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
              {feed.length === 0 && <EmptyState icon="post" title="这个话题还没有动态，来发第一条吧" />}
            </div>
          )}

          {tab === 'hot' && (
            <div className="space-y-4">
              {hot.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </div>
          )}

          {tab === 'topics' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {topics.map((t) => (
                <Link
                  key={t.id}
                  to={`/community?tab=feed&topic=${encodeURIComponent(t.name)}`}
                  className="group rounded-lg border border-border/70 bg-card p-4 transition-all hover:border-primary/40 hover:shadow-xs"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold group-hover:text-primary">#{t.name}#</h3>
                    <span className="inline-flex items-center gap-1 text-xs text-primary">
                      <Flame className="size-3.5" />
                      {t.heat}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{t.desc}</p>
                  <p className="mt-3 text-[11px] text-muted-foreground">{formatCount(t.posts)} 条讨论</p>
                </Link>
              ))}
            </div>
          )}

          {tab === 'lists' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">书友整理的主题书单</p>
                <Button size="sm" onClick={() => setListOpen(true)}>
                  <ListPlus className="size-3.5" />
                  创建书单
                </Button>
              </div>
              {booklists.map((l) => (
                <BookListCard key={l.id} list={l} />
              ))}
            </div>
          )}
        </div>

        {/* 侧栏 */}
        <aside className="space-y-4">
          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">热门话题</h3>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {topics.map((t) => (
                <Link
                  key={t.id}
                  to={`/community?tab=feed&topic=${encodeURIComponent(t.name)}`}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs transition-colors hover:border-primary/50 hover:text-primary',
                    topic === t.name && 'border-primary bg-primary/10 text-primary',
                  )}
                >
                  #{t.name}#
                </Link>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">推荐关注</h3>
            <div className="mt-3 space-y-3">
              {suggested.map((u) => (
                <UserCard key={u.id} userId={u.id} />
              ))}
            </div>
          </div>

          <PromoCard promo={promos[3]!} />
        </aside>
      </div>

      <CreateListDialog open={listOpen} onOpenChange={setListOpen} />
    </div>
  )
}

function BookListCard({ list }: { list: BookList }) {
  const creator = useUser(list.creatorId)
  const books = useBooks()
  const liked = useSocialService((s) => s.likedLists.includes(list.id))
  const saved = useSocialService((s) => s.savedLists.includes(list.id))
  const items = list.bookIds.map((id) => books.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b)

  return (
    <div className="rounded-lg border border-border/70 bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold">{list.title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{list.description}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="sm"
            className={cn('text-muted-foreground', liked && 'text-primary')}
            onClick={() => useSocialService.getState().toggleLikeList(list.id)}
          >
            <ThumbsUp className="size-4" />
            {list.likes}
          </Button>
          <Button
            variant={saved ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => useSocialService.getState().toggleSaveList(list.id)}
          >
            <Bookmark className={cn('size-4', saved && 'fill-current')} />
            {saved ? '已收藏' : '收藏'}
          </Button>
        </div>
      </div>

      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {items.map((b) => (
          <BookCover key={b.id} book={b} size="sm" link />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <UserAvatar user={creator} size="xs" link />
        <Link to={`/u/${list.creatorId}`} className="hover:text-primary">
          {creator?.name ?? '书友'}
        </Link>
        <span>· {items.length} 本</span>
        <span>· {formatCount(list.saves)} 人收藏</span>
        <span>· <TimeAgo date={list.createdAt} /></span>
        <span className="ml-auto flex gap-1">
          {list.tags.map((t) => (
            <span key={t} className="rounded-full bg-muted px-2 py-0.5">
              {t}
            </span>
          ))}
        </span>
      </div>
    </div>
  )
}

function CreateListDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const books = useBooks()
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [tags, setTags] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const submit = () => {
    if (!title.trim()) {
      toast.error('给书单起个名字吧')
      return
    }
    if (picked.length === 0) {
      toast.error('至少选一本书')
      return
    }
    const ok = useSocialService.getState().createBookList({
      title,
      description: desc,
      bookIds: picked,
      tags: tags
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 4),
    })
    if (ok) {
      setTitle('')
      setDesc('')
      setTags('')
      setPicked([])
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="">创建书单</DialogTitle>
          <DialogDescription>把几本书组织成一个主题，推荐给同好</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="书单标题" maxLength={30} />
          <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="一句话介绍这份书单" rows={2} maxLength={120} />
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="标签，用空格分隔（如：治愈 慢节奏）" />
          <div className="rounded-lg border border-border">
            <Command className="h-56">
              <CommandInput placeholder="搜索并添加作品…" />
              <CommandList>
                <CommandEmpty>没有找到作品</CommandEmpty>
                <CommandGroup>
                  {books.map((b) => (
                    <CommandItem key={b.id} value={`${b.title} ${b.author}`} onSelect={() => toggle(b.id)} className="gap-2">
                      <BookCover book={b} size="xs" />
                      <span className="truncate text-sm">{b.title}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{b.author}</span>
                      {picked.includes(b.id) && <Plus className="size-3.5 rotate-45 text-primary" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {picked.map((id) => {
              const b = books.find((x) => x.id === id)
              if (!b) return null
              return (
                <span key={id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                  {b.title}
                  <button onClick={() => toggle(id)} aria-label={`移除 ${b.title}`}>
                    <X className="size-3" />
                  </button>
                </span>
              )
            })}
          </div>
          <Button className="w-full" onClick={submit}>
            创建（{picked.length} 本）
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
