import { Bookmark, ListPlus, Plus, ThumbsUp, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { BookCover } from '@/components/common/BookCover'
import { EmptyState } from '@/components/common/EmptyState'
import { TimeAgo } from '@/components/common/TimeAgo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useContentBooklists } from '@/lib/content-hooks'
import { RouteLink as Link } from '@/lib/RouteLink'
import { cn, formatCount } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { useSocialService } from '@/services/social.service'
import { useUser } from '@/services/user.service'
import type { BookList } from '@/types'
import { usePublicBooks } from '@/hooks/use-public-books'

export default function CommunityPage() {
  const booklists = useContentBooklists()
  const [listOpen, setListOpen] = useState(false)

  return (
    <div className="mx-auto max-w-4xl px-4 pt-6 sm:px-6">
      <header className="mb-5 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold sm:text-3xl">主题书单</h1>
        <Button size="sm" onClick={() => setListOpen(true)}>
          <ListPlus className="size-3.5" />
          创建书单
        </Button>
      </header>
      <div className="space-y-4">
        {booklists.map((list) => <BookListCard key={list.id} list={list} />)}
        {!booklists.length && <EmptyState icon="book" title="还没有书单" />}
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
  const likes = useSocialService((state) => state.likes[list.id] ?? list.likes)
  const saves = useSocialService((state) => state.saves[list.id] ?? list.saves)
  const items = list.bookIds.map((id) => books.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b)

  return (
    <div id={`list-${list.id}`} className="scroll-mt-24 rounded-lg border border-border/70 bg-card p-4">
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
          <BookCover key={b.id} book={b} size="sm" link />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <UserAvatar user={creator} size="xs" link />
        <Link to={`/u/${list.creatorId}`} className="hover:text-primary">
          {creator?.name ?? '书友'}
        </Link>
        <span>· {items.length} 本</span>
        <span>· {formatCount(saves)} 人收藏</span>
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
  const initialBooks = useBooks()
  const [query, setQuery] = useState('')
  const result = usePublicBooks(open ? `books?pageSize=24&q=${encodeURIComponent(query)}` : null, initialBooks)
  const books = [...new Map([...initialBooks, ...result.books].map((book) => [book.id, book])).values()]
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [tags, setTags] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [pickedBooks, setPickedBooks] = useState<typeof books>([])

  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const submit = async () => {
    if (!title.trim()) {
      toast.error('给书单起个名字吧')
      return
    }
    if (picked.length === 0) {
      toast.error('至少选一本书')
      return
    }
    const ok = await useSocialService.getState().createBookList({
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
      setPickedBooks([])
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
          <div className="flex flex-wrap gap-1.5">
            {picked.map((id) => {
              const b = pickedBooks.find((item) => item.id === id) ?? books.find((x) => x.id === id)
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
