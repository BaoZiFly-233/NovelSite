import { Bookmark, ListPlus, ThumbsUp } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useOpened } from '@/hooks/use-opened'
import { useLocation, useNavigate, useSearchParams } from 'react-router'

import { EmptyState } from '@/components/common/EmptyState'
import { PageHeading } from '@/components/common/PageHeading'
import { MaterialButton } from '@/components/ui/material-button'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { useCurrentUser } from '@/services/user.service'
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
import { useUser } from '@/services/user.service'
import type { BookList } from '@/types'

const EMPTY_BOOKLISTS: BookList[] = []
const CreateListDialog = lazy(() => import('@/components/community/CreateListDialog').then(module => ({ default: module.CreateListDialog })))
const orders = { hot: '热门', new: '最新', saves: '收藏最多' }
const listUrl = (id: string) => `/community?list=${encodeURIComponent(id)}#list-${id}`

export default function CommunityPage() {
  const snapshot = useContentSnapshot()
  const booklists = snapshot?.booklists ?? EMPTY_BOOKLISTS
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
  const listMounted = useOpened(listOpen)
  const user = useCurrentUser()
  useEffect(() => {
    if (!user) return
    void loadInteractions({ listIds: booklists.map(list => list.id) })
  }, [user?.id, booklists])

  return (
    <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
      <PageHeading title="主题书单" artwork="books" description="跟着书友的推荐，发现下一本喜欢的故事。">
        <MaterialButton className="breeze-m3" leadingIcon={<ListPlus />} onClick={() => user ? setListOpen(true) : useUIStore.getState().setAuthOpen(true)}>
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
      {listMounted && <Suspense fallback={null}><CreateListDialog open={listOpen} onOpenChange={setListOpen} /></Suspense>}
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
    <div data-reveal="block" id={`list-${list.id}`} className="scroll-mt-24 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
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
