import { Flame, Search, X } from 'lucide-react'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

import { BookCard } from '@/components/book/BookCard'
import { UserCard } from '@/components/social/UserCard'
import { PostCard } from '@/components/social/PostCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { HOT_SEARCHES } from '@/config/site'
import { searchBooks, useBooks } from '@/services/book.service'
import { useSocialService } from '@/services/social.service'
import { useUIStore } from '@/services/ui.service'
import { useUserService } from '@/services/user.service'

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const books = useBooks()
  const users = useUserService((s) => s.users)
  const posts = useSocialService((s) => s.posts)
  const booklists = useSocialService((s) => s.booklists)
  const history = useUIStore((s) => s.searchHistory)
  const addSearch = useUIStore((s) => s.addSearch)
  const clearSearch = useUIStore((s) => s.clearSearch)

  const key = q.trim().toLowerCase()
  const bookResults = useMemo(() => searchBooks(books, q), [books, q])
  const userResults = useMemo(
    () => (key ? Object.values(users).filter((u) => u.name.toLowerCase().includes(key) || u.bio.toLowerCase().includes(key)) : []),
    [users, key],
  )
  const postResults = useMemo(() => (key ? posts.filter((p) => p.content.toLowerCase().includes(key)) : []), [posts, key])
  const listResults = useMemo(
    () => (key ? booklists.filter((l) => l.title.toLowerCase().includes(key) || l.description.toLowerCase().includes(key)) : []),
    [booklists, key],
  )

  const submit = (keyword: string) => {
    const k = keyword.trim()
    if (!k) return
    addSearch(k)
    setParams({ q: k })
  }

  return (
    <div className="mx-auto max-w-[1000px] px-4 pt-6 sm:px-6">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit(q)
        }}
        className="relative"
      >
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setParams({ q: e.target.value }, { replace: true })}
          placeholder="搜索书名 / 作者 / 标签 / 用户 / 动态…"
          className="h-11 rounded-full pr-20 pl-10"
          autoFocus
        />
        {q && (
          <Button type="button" variant="ghost" size="icon-xs" className="absolute top-1/2 right-14 -translate-y-1/2" onClick={() => setParams({}, { replace: true })}>
            <X className="size-3.5" />
          </Button>
        )}
        <Button type="submit" size="sm" className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full">
          搜索
        </Button>
      </form>

      {!key ? (
        <div className="mt-8 space-y-6">
          <section>
            <h2 className="flex items-center gap-1.5 text-base font-bold">
              <Flame className="size-4 text-primary" />
              热搜
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {HOT_SEARCHES.map((h, i) => (
                <button
                  key={h}
                  onClick={() => submit(h)}
                  className="flex items-center gap-1.5 rounded-full border border-border/80 px-3 py-1.5 text-sm transition-colors hover:border-primary/50 hover:text-primary"
                >
                  <span className="text-xs font-bold text-muted-foreground">{i + 1}</span>
                  {h}
                </button>
              ))}
            </div>
          </section>

          {history.length > 0 && (
            <section>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">最近搜索</h2>
                <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={clearSearch}>
                  清空
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {history.map((h) => (
                  <button key={h} onClick={() => submit(h)} className="rounded-full bg-muted px-3 py-1.5 text-sm transition-colors hover:bg-muted/70">
                    {h}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <Tabs defaultValue="books" className="mt-6">
          <TabsList variant="line" className="h-9 w-full justify-start">
            <TabsTrigger value="books">作品 {bookResults.length}</TabsTrigger>
            <TabsTrigger value="users">用户 {userResults.length}</TabsTrigger>
            <TabsTrigger value="posts">动态 {postResults.length}</TabsTrigger>
            <TabsTrigger value="lists">书单 {listResults.length}</TabsTrigger>
          </TabsList>

          <TabsContent value="books" className="mt-5">
            {bookResults.length ? (
              <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 md:grid-cols-6">
                {bookResults.map((b) => (
                  <BookCard key={b.id} book={b} />
                ))}
              </div>
            ) : (
              <p className="py-16 text-center text-sm text-muted-foreground">没有找到「{q}」相关的作品</p>
            )}
          </TabsContent>

          <TabsContent value="users" className="mt-5">
            <div className="grid gap-3 sm:grid-cols-2">
              {userResults.map((u) => (
                <UserCard key={u.id} userId={u.id} className="rounded-lg border border-border/70 bg-card p-4" />
              ))}
            </div>
            {userResults.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground">没有找到相关用户</p>}
          </TabsContent>

          <TabsContent value="posts" className="mt-5 space-y-4">
            {postResults.map((p) => (
              <PostCard key={p.id} post={p} />
            ))}
            {postResults.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground">没有找到相关动态</p>}
          </TabsContent>

          <TabsContent value="lists" className="mt-5 grid gap-3 sm:grid-cols-2">
            {listResults.map((l) => (
              <div key={l.id} className="rounded-lg border border-border/70 bg-card p-4">
                <h3 className="text-base font-bold">{l.title}</h3>
                <p className="mt-1 text-xs text-muted-foreground">{l.description}</p>
                <p className="mt-2 text-[11px] text-muted-foreground">{l.bookIds.length} 本</p>
              </div>
            ))}
            {listResults.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground sm:col-span-2">没有找到相关书单</p>}
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
