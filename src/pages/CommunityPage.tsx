import { Bookmark, ListPlus, Plus, ThumbsUp, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { BookCover } from '@/components/common/BookCover'
import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { MaterialButton } from '@/components/ui/material-button'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { TimeAgo } from '@/components/common/TimeAgo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { cn, formatCount } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useSocialService } from '@/services/social.service'
import { useUser } from '@/services/user.service'
import type { BookList } from '@/types'
import { usePublicBooks } from '@/hooks/use-public-books'

const orders = { hot: '热门', new: '最新', saves: '收藏最多' }
const listUrl = (id: string) => `/community?list=${encodeURIComponent(id)}#list-${id}`

export default function CommunityPage() {
  const snapshot = useContentSnapshot()
  const booklists = snapshot?.booklists ?? []
  const pagination = snapshot?.listPage
  const [params] = useSearchParams()
  const sort = Object.hasOwn(orders, params.get('sort') ?? '') ? params.get('sort') : 'hot'
  const { hash } = useLocation()
  const navigate = useNavigate()
  const legacyId = !params.get('list') && /^#list-([\w-]+)$/.exec(hash)?.[1]
  const missingId = legacyId && !booklists.some(list => list.id === legacyId) && legacyId
  useEffect(() => {
    if (missingId) navigate(listUrl(missingId), { replace: true })
  }, [missingId, navigate])
  const [listOpen, setListOpen] = useState(false)
  const user = useCurrentUser()

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
      <PageHeading title="主题书单" artwork="books" description="跟着书友的推荐，发现下一本喜欢的故事。">
        <MaterialButton className="breeze-m3" startIcon={<ListPlus />} onClick={() => user ? setListOpen(true) : useUIStore.getState().setAuthOpen(true)}>
          创建书单
        </MaterialButton>
      </PageHeading>
      {params.get('list') ? <Link to="/community" className="my-5 inline-block text-primary">← 全部书单</Link> :
        <SegmentedControl className="expressive-group my-5" render={<nav />} aria-label="书单排序">
          {Object.entries(orders).map(([key, label]) => (
            <SegmentedControlItem key={key} render={<Link to={`/community?sort=${key}`} viewTransition={false} preventScrollReset />} aria-current={key === sort ? 'page' : undefined}>{label}</SegmentedControlItem>
          ))}
        </SegmentedControl>}
      <div className="space-y-4">
        {booklists.map((list) => <BookListCard key={list.id} list={list} />)}
      {!booklists.length && <EmptyState icon="list" title="还没有书单" description="把喜欢的作品放在一起，写几句推荐语，分享给同好。" />}
      </div>
      {pagination && (pagination.hasMore || pagination.page > 1) && (
        <nav aria-label="书单翻页" className="mt-6 flex justify-center gap-5 text-sm text-primary">
          {pagination.page > 1 && <Link to={`?sort=${sort}&page=${pagination.page - 1}`}>上一页</Link>}
          <span className="text-muted-foreground">第 {pagination.page} 页</span>
          {pagination.hasMore && <Link to={`?sort=${sort}&page=${pagination.page + 1}`}>下一页</Link>}
        </nav>
      )}
      <CreateListDialog open={listOpen} onOpenChange={setListOpen} />
    </div>
  )
}

function BookListCard({ list }: { list: BookList }) {
  const creator = useUser(list.creatorId)
  const books = useBooks()
  const liked = useSocialService((s) => s.likedLists.includes(list.id))
  const saved = useSocialService((s) => s.savedLists.includes(list.id))
  const likes = useSocialService((state) => state.likes[list.id] ?? list.likes)
  const saves = useSocialService((state) => state.saves[list.id] ?? list.saves)
  const items = list.bookIds.map((id) => books.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b)

  return (
    <div id={`list-${list.id}`} className="scroll-mt-24 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold [overflow-wrap:anywhere]"><Link to={listUrl(list.id)} className="hover:text-primary">{list.title}</Link></h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{list.description}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="sm"
            className={cn('text-muted-foreground', liked && 'text-primary')}
            onClick={() => useSocialService.getState().toggleLikeList(list.id, likes)}
          >
            <ThumbsUp className="size-4" />
            {likes}
          </Button>
          <Button
            variant={saved ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => useSocialService.getState().toggleSaveList(list.id, saves)}
          >
            <Bookmark className={cn('size-4', saved && 'fill-current')} />
            {saved ? '已收藏' : '收藏'}
          </Button>
        </div>
      </div>

      <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {items.map((b) => (
          <div key={b.id} data-book-card="" className="w-14 shrink-0">
            <BookCover book={b} size="sm" zoom />
            <Link to={`/book/${b.id}`} className="mt-1 block truncate text-xs hover:text-primary" title={b.title}>{b.title}</Link>
          </div>
        ))}
      </div>

      {items.some(book => list.recommendations?.[book.id]) && (
        <details className="mt-3 rounded-xl bg-muted/50 px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">逐本推荐与内容提醒</summary>
          {items.map(book => list.recommendations?.[book.id] && (
            <p key={book.id} className="mt-2 leading-relaxed [overflow-wrap:anywhere]">
              <Link className="text-primary" to={`/book/${book.id}`}>《{book.title}》</Link> {list.recommendations[book.id]}
            </p>
          ))}
        </details>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <UserAvatar user={creator} size="xs" link />
        <Link to={`/u/${list.creatorId}`} className="hover:text-primary">
          {creator?.name ?? '书友'}
        </Link>
        <span>· {items.length} 本</span>
        <span>· {formatCount(saves)} 人收藏</span>
        <span>· <TimeAgo date={list.createdAt} /></span>
        <span className="ml-auto flex flex-wrap gap-1 [overflow-wrap:anywhere]">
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
  const initialBooks = useBooks()
  const [query, setQuery] = useState('')
  const result = usePublicBooks(open ? `books?pageSize=24&q=${encodeURIComponent(query)}` : null, initialBooks)
  const books = [...new Map([...initialBooks, ...result.books].map((book) => [book.id, book])).values()]
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [tags, setTags] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [pickedBooks, setPickedBooks] = useState<typeof books>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const navigate = useNavigate()

  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const submit = async () => {
    if (saving) return
    if (title.trim().length < 2) {
      toast.error('书单标题至少 2 个字')
      return
    }
    if (picked.length === 0) {
      toast.error('至少选一本书')
      return
    }
    setSaving(true)
    const created = await useSocialService.getState().createBookList({
      title,
      description: desc,
      bookIds: picked,
      recommendations: Object.fromEntries(picked.map(id => [id, notes[id] ?? ''])),
      tags: tags
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 4),
    }).finally(() => setSaving(false))
    if (created) {
      setNotes({})
      setQuery('')
      setTitle('')
      setDesc('')
      setTags('')
      setPicked([])
      setPickedBooks([])
      onOpenChange(false)
      navigate(listUrl(created.id))
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!saving) onOpenChange(next) }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="">创建书单</DialogTitle>
          <DialogDescription>把几本书组织成一个主题，推荐给同好</DialogDescription>
        </DialogHeader>
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="书单标题" maxLength={30} />
          <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="一句话介绍这份书单" rows={2} maxLength={120} />
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="标签，用空格分隔（如：治愈 慢节奏）" />
          <div className="rounded-lg border border-border">
            <Command className="h-56" shouldFilter={false}>
              <CommandInput value={query} onValueChange={setQuery} placeholder="搜索并添加作品…" />
              <CommandList>
                <CommandEmpty>没有找到作品</CommandEmpty>
                <CommandGroup>
                  {result.books.map((b) => (
                    <CommandItem key={b.id} value={`${b.title} ${b.author}`} onSelect={() => { setPickedBooks((items) => [...new Map([...items, b].map((item) => [item.id, item])).values()]); toggle(b.id) }} className="gap-2">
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
          <div className="space-y-3">
            {picked.map((id) => {
              const b = pickedBooks.find((item) => item.id === id) ?? books.find((x) => x.id === id)
              if (!b) return null
              return (
                <div key={id}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    {b.title}
                    <button onClick={() => toggle(id)} aria-label={`移除 ${b.title}`} className="p-1"><X className="size-4" /></button>
                  </div>
                  <Input aria-label={`${b.title} 推荐语`} placeholder="推荐语或内容提醒（选填，最多 200 字）" value={notes[id] ?? ''} maxLength={200}
                    onChange={event => setNotes({ ...notes, [id]: event.target.value })} />
                </div>
              )
            })}
          </div>
          <Button className="w-full" onClick={submit} disabled={saving}>
            {saving ? '正在创建…' : `创建（${picked.length} 本）`}
          </Button>
        </fieldset>
      </DialogContent>
    </Dialog>
  )
}
