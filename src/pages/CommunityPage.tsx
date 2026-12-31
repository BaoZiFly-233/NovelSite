import { Bookmark, ListPlus, Search, ThumbsUp, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useOpened } from '@/hooks/use-opened'
import { useLocation, useNavigate, useNavigation, useNavigationType, useSearchParams } from 'react-router'

import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { Input } from '@/components/ui/input'
import { MaterialButton } from '@/components/ui/material-button'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { useUIStore } from '@/services/ui.service'
import { TimeAgo } from '@/components/common/TimeAgo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'
import { cn, formatCount } from '@/lib/utils'
import { useBooks } from '@/services/book.service'
import { BookCover } from '@/components/common/BookCover'
import { loadInteractions, useSocialService } from '@/services/social.service'
import { useCurrentUser, useUser } from '@/services/user.service'
import type { BookList } from '@/types'

const EMPTY_BOOKLISTS: BookList[] = []
const CreateListDialog = lazy(() => import('@/components/community/CreateListDialog').then(module => ({ default: module.CreateListDialog })))
const orders = { hot: '热门', new: '最新', saves: '收藏最多' }

type ListFilters = { q: string; sort?: string; page: number }

function communityUrl({ q, sort, page = 1, list }: Partial<ListFilters> & { list?: string }) {
  const params = new URLSearchParams()
  if (list) params.set('list', list)
  if (q) params.set('q', q)
  if (sort) params.set('sort', sort)
  if (page > 1 && Number.isSafeInteger(page)) params.set('page', String(page))
  return `/community${params.size ? `?${params}` : ''}${list ? `#list-${encodeURIComponent(list)}` : ''}`
}

function BookListSearch({ q, sort, pendingQuery }: { q: string; sort?: string; pendingQuery: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const navigationType = useNavigationType()
  const field = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const submitted = useRef<string | null>(null)
  useEffect(() => {
    const value = submitted.current
    submitted.current = null
    // 本次搜索返回时保留提交后的新输入，前进后退仍恢复历史记录中的搜索词。
    if (navigationType === 'PUSH' && value?.trim() === q && field.current?.value !== value) return
    if (field.current) field.current.value = q
  }, [location.key, navigationType, q])

  function clearSearch() {
    submitted.current = null
    if (field.current) {
      field.current.value = ''
      field.current.focus()
    }
    if (q) navigate(communityUrl({ sort }))
    else if (pendingQuery) {
      // 首次搜索尚未写入历史，用当前地址打断导航，保留排序、页码和返回位置。
      navigate(location, { replace: true, state: location.state, preventScrollReset: true })
    }
  }

  return (
    <form role="search" aria-label="搜索主题书单" action="/community" method="get" className="relative flex w-full items-center sm:max-w-sm"
      onSubmit={event => {
        event.preventDefault()
        if (composing.current) return
        const value = field.current?.value ?? ''
        submitted.current = value
        navigate(communityUrl({ q: value.trim(), sort }))
      }}>
      <Input ref={field} type="search" name="q" defaultValue={q}
        aria-label="搜索书单标题或简介" placeholder="搜索书单标题或简介"
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !composing.current && (q || pendingQuery || event.currentTarget.value)) {
            event.preventDefault()
            clearSearch()
          }
        }}
        className="peer h-11 rounded-full [&>input]:h-full [&>input]:pr-24" />
      {sort && <input type="hidden" name="sort" value={sort} />}
      <Button type="button" variant="ghost" size="icon"
        className={cn('absolute right-12 rounded-full text-muted-foreground', !q && !pendingQuery && 'peer-has-[:placeholder-shown]:hidden')}
        aria-label="清空搜索" onClick={clearSearch}><X /></Button>
      <Button type="submit" variant="ghost" size="icon" className="absolute right-1 rounded-full text-primary" aria-label="搜索书单"><Search /></Button>
    </form>
  )
}

function BookListFeedback({ q, sort, page, count }: ListFilters & { count: number }) {
  if (count) return q && <span className="sr-only">「{q}」第 {page} 页，显示 {count} 份书单</span>
  if (page > 1) return <EmptyState icon="list" title="这一页没有书单" action={<Link to={communityUrl({ q, sort })} className="text-primary">回到第一页</Link>} />
  if (q) return <EmptyState icon="search" title="没有匹配的书单" description="换个关键词，或清空搜索查看全部书单。" />
  return <EmptyState icon="list" title="还没有书单" description="把喜欢的作品放在一起，写几句推荐语，分享给同好。" />
}

export default function CommunityPage() {
  const snapshot = useContentSnapshot()
  const booklists = snapshot?.booklists ?? EMPTY_BOOKLISTS
  const pagination = snapshot?.listPage
  const [params] = useSearchParams()
  const q = params.get('q')?.trim() ?? ''
  const order = params.get('sort')
  const sort = order && Object.hasOwn(orders, order) ? order : undefined
  const page = pagination?.page ?? Number(params.get('page') ?? 1)
  const filters = { q, sort, page }
  const listId = params.get('list')
  const { hash } = useLocation()
  const navigate = useNavigate()
  const destination = useNavigation().location
  const loading = destination?.pathname === '/community'
  const pendingQuery = loading && new URLSearchParams(destination.search).has('q')
  const legacyId = !listId && /^#list-([\w-]+)$/.exec(hash)?.[1]
  const legacyUrl = legacyId && !booklists.some(list => list.id === legacyId) && communityUrl({ ...filters, list: legacyId })
  useEffect(() => {
    if (legacyUrl) navigate(legacyUrl, { replace: true })
  }, [legacyUrl, navigate])
  const [listOpen, setListOpen] = useState(false)
  const listMounted = useOpened(listOpen)
  const userId = useCurrentUser()?.id
  useEffect(() => {
    if (!userId || !booklists.length) return
    void loadInteractions({ listIds: booklists.map(list => list.id) })
  }, [userId, booklists])

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
      <PageHeading title="主题书单" artwork="books" description="跟着书友的推荐，发现下一本喜欢的故事。">
        <MaterialButton className="breeze-m3" leadingIcon={<ListPlus />} onClick={() => userId ? setListOpen(true) : useUIStore.getState().setAuthOpen(true)}>
          创建书单
        </MaterialButton>
      </PageHeading>
      {listId ? <Link to={communityUrl(filters)} className="my-5 inline-block text-primary">← {q ? '返回搜索结果' : '全部书单'}</Link> :
        <div className="my-5 flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl className="expressive-group" render={<nav />} aria-label="书单排序">
            {Object.entries(orders).map(([key, label]) => (
              <SegmentedControlItem key={key} render={<Link to={communityUrl({ q, sort: key })} viewTransition={false} preventScrollReset />} aria-current={key === (sort ?? 'hot') ? 'page' : undefined}>{label}</SegmentedControlItem>
            ))}
          </SegmentedControl>
          <BookListSearch q={q} sort={sort} pendingQuery={pendingQuery} />
        </div>}
      <div role="status">
        {loading ? <span className="sr-only">正在加载书单…</span> : !listId && <BookListFeedback {...filters} count={booklists.length} />}
      </div>
      <div className="space-y-4" aria-busy={loading} data-refreshing={loading || undefined}>
        {booklists.map((list) => <BookListCard key={list.id} list={list} href={communityUrl({ ...filters, list: list.id })} />)}
      </div>
      {pagination && (pagination.hasMore || pagination.page > 1) && (
        <nav aria-label="书单翻页" className="mt-6 flex justify-center gap-5 text-sm text-primary">
          {pagination.page > 1 && <Link to={communityUrl({ ...filters, page: pagination.page - 1 })}>上一页</Link>}
          <span className="text-muted-foreground">第 {pagination.page} 页</span>
          {pagination.hasMore && <Link to={communityUrl({ ...filters, page: pagination.page + 1 })}>下一页</Link>}
        </nav>
      )}
      {listMounted && <Suspense fallback={null}><CreateListDialog open={listOpen} onOpenChange={setListOpen} /></Suspense>}
    </div>
  )
}

function BookListCard({ list, href }: { list: BookList; href: string }) {
  const creator = useUser(list.creatorId)
  const books = useBooks()
  const liked = useSocialService((s) => s.likedLists.includes(list.id))
  const saved = useSocialService((s) => s.savedLists.includes(list.id))
  const likes = useSocialService((state) => state.likes[list.id] ?? list.likes)
  const saves = useSocialService((state) => state.saves[list.id] ?? list.saves)
  const items = list.bookIds.map((id) => books.find((b) => b.id === id)).filter((b): b is NonNullable<typeof b> => !!b)

  return (
    <div data-reveal="block" id={`list-${list.id}`} className="scroll-mt-24 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold [overflow-wrap:anywhere]"><Link to={href} className="hover:text-primary">{list.title}</Link></h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{list.description}</p>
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
