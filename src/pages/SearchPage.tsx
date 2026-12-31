import { ChevronRight, Hash, History, Search, X } from 'lucide-react'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'

import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { BookCard } from '@/components/book/BookCard'
import { UserCard } from '@/components/social/UserCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SEARCH_SUGGESTIONS } from '@/config/site'
import { useBooks } from '@/services/book.service'
import { useContentSnapshot } from '@/lib/content-context'
import { useUIStore } from '@/services/ui.service'
import { loadInteractions } from '@/services/social.service'
import { useCurrentUser } from '@/services/user.service'

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const bookResults = useBooks()
  const snapshot = useContentSnapshot()
  const hasMoreBooks = snapshot?.searchHasMoreBooks
  const userResults = Object.values(snapshot?.users ?? {})
  const listResults = snapshot?.booklists ?? []
  const history = useUIStore((s) => s.searchHistory)
  const addSearch = useUIStore((s) => s.addSearch)
  const clearSearch = useUIStore((s) => s.clearSearch)
  const me = useCurrentUser()
  const userIdKey = userResults.map(user => user.id).join(',')
  useEffect(() => {
    if (!me || !userIdKey) return
    void loadInteractions({ userIds: userIdKey.split(',') })
  }, [me?.id, userIdKey])

  const submit = (keyword: string) => {
    const query = keyword.trim()
    if (query) addSearch(query)
    setParams(query ? { q: query } : {})
  }

  return (
    <div className="mx-auto max-w-[1000px] px-4 pt-6 sm:px-6">
      <PageHeading artwork="search" title="站内搜索" description="查找作品、作者、标签、用户和主题书单。">
      <form key={q} role="search"
        onSubmit={(e) => {
          e.preventDefault()
          submit(String(new FormData(e.currentTarget).get('keyword') ?? ''))
        }}
        className="site-search-form relative"
      >
        <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          name="keyword" type="search" defaultValue={q}
          aria-label="站内搜索" placeholder="书名、作者或标签"
          className="peer h-11 rounded-full [&>input]:h-full [&>input]:pr-24 [&>input]:pl-10 [&>input]:text-sm"
          autoFocus={!q}
        />
          <Button type="button" variant="ghost" size="icon-sm" className="absolute top-1/2 right-[68px] -translate-y-1/2 peer-has-[:placeholder-shown]:hidden" onClick={event => {
            const field = event.currentTarget.form?.querySelector('input')
            if (field) { field.value = ''; field.focus() }
            if (q) setParams({})
          }} aria-label="清空搜索">
            <X className="size-3.5" />
          </Button>
        <Button type="submit" size="sm" className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full">
          搜索
        </Button>
      </form>
      </PageHeading>

      {!q.trim() ? (
        <div className="mt-8 space-y-6">
          <section>
            <h2 className="flex items-center gap-1.5 text-base font-bold">
              <Hash className="size-4 text-primary" />
              试试这些标签
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {SEARCH_SUGGESTIONS.map(keyword => (
                <Button key={keyword} variant="secondary" className="min-h-9 rounded-full px-4" onClick={() => submit(keyword)}>{keyword}</Button>
              ))}
            </div>
          </section>

          {history.length > 0 && (
            <section>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-bold"><History className="size-4 text-primary" />最近搜索</h2>
                <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={clearSearch}>
                  清空
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {history.map((h) => (
                  <button key={h} onClick={() => submit(h)} className="max-w-full cursor-pointer truncate rounded-full bg-muted px-3 py-2 text-sm transition-colors hover:bg-muted/70">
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
            <TabsTrigger value="books">作品 {bookResults.length}{hasMoreBooks && '+'}</TabsTrigger>
            <TabsTrigger value="users">用户 {userResults.length}</TabsTrigger>
            <TabsTrigger value="lists">书单 {listResults.length}</TabsTrigger>
          </TabsList>

          <TabsContent value="books" className="mt-5">
            {hasMoreBooks && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">按人气显示前 {bookResults.length} 本</p>
                <Button asChild variant="outline" size="sm" className="rounded-full">
                  <Link to={`/browse?${new URLSearchParams({ q, sort: 'hot' })}`}>在书库查看全部<ChevronRight aria-hidden /></Link>
                </Button>
              </div>
            )}
            {bookResults.length ? (
              <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5 md:grid-cols-6">
                {bookResults.map((b) => (
                  <BookCard key={b.id} book={b} />
                ))}
              </div>
            ) : (
              <EmptyState icon="search" title={<>没有找到「{q}」相关的作品</>} />
            )}
          </TabsContent>

          <TabsContent value="users" className="mt-5">
            <div data-reveal-list="card" className="grid gap-3 sm:grid-cols-2">
              {userResults.map((u) => (
                <UserCard key={u.id} userId={u.id} className="rounded-lg border border-border/70 bg-card p-4" />
              ))}
            </div>
            {userResults.length === 0 && <EmptyState icon="search" title="没有找到相关用户" />}
          </TabsContent>

          <TabsContent value="lists" data-reveal-list="card" className="mt-5 grid gap-3 sm:grid-cols-2">
            {listResults.map((l) => (
              <Link key={l.id} to={`/community?list=${encodeURIComponent(l.id)}#list-${l.id}`} className="rounded-lg border border-border/70 bg-card p-4">
                <h3 className="text-base font-bold">{l.title}</h3>
                <p className="mt-1 text-xs text-muted-foreground">{l.description}</p>
                <p className="mt-2 text-[11px] text-muted-foreground">{l.bookIds.length} 本</p>
              </Link>
            ))}
            {listResults.length === 0 && <EmptyState icon="search" title="没有找到相关书单" className="sm:col-span-2" />}
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
