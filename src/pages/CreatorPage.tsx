import { BarChart3, BookPlus, Eye, FileText, Heart, Megaphone, PenLine, Save, Send, Ticket } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { BookCover } from '@/components/common/BookCover'
import { ImageUpload } from '@/components/common/ImageUpload'
import { PromoApplyForm } from '@/components/promo/PromoApplyForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { CATEGORIES } from '@/config/site'
import { cn, countWords, formatCount, hashString } from '@/lib/utils'
import { useBook, useBookService, useBooks } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import type { CategoryId } from '@/types'

const HUE_SWATCHES = [6, 28, 40, 148, 178, 218, 262, 322, 344]

export default function CreatorPage() {
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  const books = useBooks()
  const drafts = useBookService((s) => s.drafts)
  const [tab, setTab] = useState('works')
  const [createOpen, setCreateOpen] = useState(false)
  const [bookId, setBookId] = useState<string>('')

  const myBooks = useMemo(() => books.filter((b) => b.authorId === me?.id), [books, me])
  const activeBookId = bookId || myBooks[0]?.id || ''

  if (!me) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <p className="text-xl">登录后开始创作</p>
        <p className="mt-2 text-sm text-muted-foreground">创建作品、发布章节、查看数据</p>
        <Button className="mt-4" onClick={() => setAuthOpen(true)}>
          登录 / 注册
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">创作中心</h1>
          <p className="mt-1 text-sm text-muted-foreground">用爱发电：创建作品、发布章节、申请站内推广</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <BookPlus className="size-4" />
          创建新作品
        </Button>
      </header>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="works" className="gap-1.5">
            <FileText className="size-3.5" />
            我的作品
          </TabsTrigger>
          <TabsTrigger value="write" className="gap-1.5">
            <PenLine className="size-3.5" />
            写章节
          </TabsTrigger>
          <TabsTrigger value="stats" className="gap-1.5">
            <BarChart3 className="size-3.5" />
            数据看板
          </TabsTrigger>
          <TabsTrigger value="promo" className="gap-1.5">
            <Megaphone className="size-3.5" />
            推广位申请
          </TabsTrigger>
        </TabsList>

        {/* 作品 */}
        <TabsContent value="works" className="mt-4">
          {myBooks.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-16 text-center">
              <p className="text-lg">还没有作品</p>
              <p className="mt-1 text-sm text-muted-foreground">创建第一本书，发布第一章，获得 150 点经验</p>
              <Button className="mt-4" onClick={() => setCreateOpen(true)}>
                <BookPlus className="size-4" />
                创建新作品
              </Button>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {myBooks.map((b) => (
                <div key={b.id} className="flex gap-3.5 rounded-lg border border-border/70 bg-card p-4">
                  <BookCover book={b} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link to={`/book/${b.id}`} className="truncate text-base font-bold hover:text-primary">
                        {b.title}
                      </Link>
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{b.category}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{b.synopsis}</p>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                      <span>{b.chapters} 章</span>
                      <span>{formatCount(b.views)} 阅读</span>
                      <span>{formatCount(b.votes)} 票</span>
                      <span>更新于 <TimeAgo date={b.updatedAt} /></span>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="xs"
                        onClick={() => {
                          setBookId(b.id)
                          setTab('write')
                        }}
                      >
                        <PenLine className="size-3" />
                        写章节
                      </Button>
                      <Button asChild size="xs" variant="outline">
                        <Link to={`/book/${b.id}`}>查看书页</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* 写作 */}
        <TabsContent value="write" className="mt-4">
          {myBooks.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-16 text-center text-sm text-muted-foreground">先创建一部作品，再来写章节</p>
          ) : (
            <ChapterEditor key={activeBookId} bookId={activeBookId} onBookChange={setBookId} books={myBooks.map((b) => ({ id: b.id, title: b.title }))} draft={drafts[activeBookId]} />
          )}
        </TabsContent>

        {/* 数据 */}
        <TabsContent value="stats" className="mt-4">
          <StatsBoard books={myBooks} />
        </TabsContent>

        {/* 推广 */}
        <TabsContent value="promo" className="mt-4">
          <PromoApplyForm />
        </TabsContent>
      </Tabs>

      <CreateBookDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(id) => { setBookId(id); setTab('write') }} />
    </div>
  )
}

function ChapterEditor({
  bookId,
  books,
  draft,
  onBookChange,
}: {
  bookId: string
  books: { id: string; title: string }[]
  draft?: { title: string; content: string; updatedAt: string }
  onBookChange: (id: string) => void
}) {
  const book = useBook(bookId)
  const [title, setTitle] = useState(draft?.title ?? '')
  const [content, setContent] = useState(draft?.content ?? '')
  const [savedAt, setSavedAt] = useState<string | null>(draft?.updatedAt ?? null)
  const words = countWords(content)
  const paragraphs = content.split(/\n\s*\n|\n/).filter((p) => p.trim()).length

  // 自动保存草稿
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!title.trim() && !content.trim()) return
      const now = new Date().toISOString()
      useBookService.getState().saveDraft(bookId, { title, content, updatedAt: now })
      setSavedAt(now)
    }, 1200)
    return () => window.clearTimeout(t)
  }, [title, content, bookId])

  const publish = () => {
    if (!content.trim()) return
    const ch = useBookService.getState().publishChapter({ bookId, title, content })
    if (ch) {
      setTitle('')
      setContent('')
      setSavedAt(null)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
      <div className="rounded-lg border border-border/70 bg-card p-5">
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <div className="space-y-1.5">
            <Label>作品</Label>
            <Select value={bookId} onValueChange={onBookChange}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {books.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ch-title">章节标题</Label>
            <Input id="ch-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：第一章 山中一日" maxLength={40} />
          </div>
        </div>

        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="在这里写作。每行一段，发布时会自动按段落切分。"
          rows={18}
          className="mt-4 resize-y text-base leading-relaxed"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {words} 字 · {paragraphs} 段
            {savedAt && <span className="ml-2">草稿已保存 <TimeAgo date={savedAt} /></span>}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                useBookService.getState().saveDraft(bookId, { title, content, updatedAt: new Date().toISOString() })
                setSavedAt(new Date().toISOString())
              }}
            >
              <Save className="size-3.5" />
              保存草稿
            </Button>
            <Button size="sm" disabled={!content.trim()} onClick={publish}>
              <Send className="size-3.5" />
              发布章节
            </Button>
          </div>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="rounded-lg border border-border/70 bg-card p-4">
          <h3 className="text-base font-bold">发布提示</h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
            <li>· 每行会成为一个段落，阅读页支持点击段落发段评。</li>
            <li>· 首次发布章节可获得 50 点经验。</li>
            <li>· 发布后可以在书页与阅读页立即看到。</li>
            <li>· 草稿只保存在本机浏览器里。</li>
          </ul>
        </div>
        {book && (
          <div className="rounded-lg border border-border/70 bg-card p-4">
            <h3 className="text-base font-bold">当前作品</h3>
            <div className="mt-3 flex gap-3">
              <BookCover book={book} size="xs" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{book.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{book.chapters} 章 · {book.status === 'done' ? '完结' : '连载'}</p>
                <Button asChild variant="link" size="xs" className="mt-1 px-0">
                  <Link to={`/book/${book.id}`}>查看书页</Link>
                </Button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  )
}

function StatsBoard({ books }: { books: ReturnType<typeof useBooks> }) {
  const totals = books.reduce(
    (acc, b) => ({ views: acc.views + b.views, votes: acc.votes + b.votes, likes: acc.likes + b.likes, followers: acc.followers + b.followers }),
    { views: 0, votes: 0, likes: 0, followers: 0 },
  )
  const seed = books[0]?.id ?? 'empty'
  const days = Array.from({ length: 14 }, (_, i) => {
    const h = hashString(`${seed}-${i}`)
    return 20 + (h % 80)
  })
  const max = Math.max(...days)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Metric label="总阅读" value={formatCount(totals.views)} icon={<Eye className="size-4" />} />
        <Metric label="推荐票" value={formatCount(totals.votes)} icon={<Ticket className="size-4" />} />
        <Metric label="赞赏" value={formatCount(totals.likes)} icon={<Heart className="size-4" />} />
        <Metric label="收藏" value={formatCount(totals.followers)} icon={<BookPlus className="size-4" />} />
      </div>

      <div className="rounded-lg border border-border/70 bg-card p-5">
        <h3 className="text-base font-bold">近 14 日阅读趋势</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">演示数据 · 接入后端后显示真实曲线</p>
        <div className="mt-5 flex h-40 items-end gap-1.5">
          {days.map((v, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex w-full flex-1 items-end">
                <div className="w-full rounded-t-sm bg-primary/70 transition-all hover:bg-primary" style={{ height: `${(v / max) * 100}%` }} />
              </div>
              <span className="text-[10px] text-muted-foreground">{i % 2 === 0 ? `D${i + 1}` : ''}</span>
            </div>
          ))}
        </div>
      </div>

      {books.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">创建作品后这里会显示数据</p>}
    </div>
  )
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border/70 bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-bold">{value}</p>
    </div>
  )
}

function CreateBookDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const me = useCurrentUser()
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<CategoryId>('玄幻')
  const [tags, setTags] = useState('')
  const [synopsis, setSynopsis] = useState('')
  const [tagline, setTagline] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [hue, setHue] = useState(218)

  const submit = () => {
    if (!title.trim()) return
    const book = useBookService.getState().createBook({
      title,
      category,
      tags: tags.split(/[,，\s]+/).filter(Boolean).slice(0, 5),
      synopsis: synopsis || '作者还没有写简介。',
      tagline,
      hue,
      coverUrl,
    })
    setTitle('')
    setTags('')
    setSynopsis('')
    setTagline('')
    setCoverUrl('')
    onOpenChange(false)
    onCreated(book.id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="">创建新作品</DialogTitle>
          <DialogDescription>创建后可立即发布章节。上传封面，或留空由色相与标题排印自动生成</DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 sm:grid-cols-[160px_1fr]">
          <div className="mx-auto sm:mx-0">
            <BookCover book={{ id: 'preview', title: title || '书名', author: me?.name ?? '', hue, coverUrl }} size="lg" className="w-[150px]" />
            <ImageUpload value={coverUrl} onChange={setCoverUrl} label="封面（可选）" className="mt-3" />
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="book-title">书名</Label>
              <Input id="book-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="给你的故事起个名字" maxLength={20} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>分类</Label>
                <Select value={category} onValueChange={(v) => setCategory(v as CategoryId)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="book-tags">标签</Label>
                <Input id="book-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="空格分隔，如：群像 慢热" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="book-tagline">一句话推荐语</Label>
              <Input id="book-tagline" value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="会显示在分享海报与推荐位上" maxLength={40} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="book-synopsis">简介</Label>
              <Textarea id="book-synopsis" value={synopsis} onChange={(e) => setSynopsis(e.target.value)} rows={3} maxLength={300} />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label>封面色相</Label>
          <div className="flex flex-wrap gap-2">
            {HUE_SWATCHES.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHue(h)}
                style={{ backgroundColor: `hsl(${h} 58% 78%)` }}
                className={cn('size-7 rounded-md ring-offset-2 ring-offset-background transition-transform', hue === h && 'scale-110 ring-2 ring-primary')}
                aria-label={`色相 ${h}`}
              />
            ))}
          </div>
        </div>

        <Button onClick={submit} disabled={!title.trim()}>
          创建作品
        </Button>
      </DialogContent>
    </Dialog>
  )
}
