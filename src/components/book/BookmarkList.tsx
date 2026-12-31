import { useEffect, useRef, useState } from 'react'
import { Bookmark, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TimeAgo } from '@/components/common/TimeAgo'
import { RouteLink } from '@/lib/RouteLink'
import { apiPage, type ApiPage } from '@/lib/api'
import { useReaderService } from '@/services/reader.service'
import { useCurrentUser } from '@/services/user.service'
import type { Bookmark as Entry } from '@/types'

function locationLabel(item: Entry) {
  const pos = item.position
  if (!pos) return '旧书签 · 回到章首'
  if (item.outdated) return '章节已更新 · 回到章首'
  if (pos.kind === 'comic') return `第 ${pos.index + 1} 页`
  if (pos.kind === 'start') return '章首'
  return `第 ${pos.index + 1} 段${pos.offset ? ' · 第 ' + (pos.offset + 1) + ' 个字符' : ''}`
}

export default function BookmarkList({ bookId, onClose }: { bookId?: string; onClose?: () => void }) {
  const owner = useCurrentUser()?.id
  const revision = useReaderService(state => state.bookmarkRevision)
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ key: string; value?: ApiPage<Entry> }>()
  const heading = useRef<HTMLParagraphElement>(null)
  const key = JSON.stringify([bookId, page, revision, retry])
  const loading = result?.key !== key
  const value = result?.value

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(page), pageSize: '30' })
    if (bookId) params.set('bookId', bookId)
    void apiPage<Entry>(`me/bookmarks?${params}`, 'GET', undefined, controller.signal).then(data => {
      if (controller.signal.aborted) return
      if (!bookId) useReaderService.setState({ bookmarkCount: data.meta.total })
      if (page > data.meta.totalPages) { setPage(data.meta.totalPages); return }
      setResult({ key, value: data })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key })
    })
    return () => controller.abort()
  }, [bookId, key, page])

  function turn(next: number) {
    setPage(next)
    const element = heading.current
    element?.focus({ preventScroll: true })
    if (bookId) element?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0, behavior: 'instant' })
    else element?.scrollIntoView({ block: 'center' })
  }

  if (!value) return loading ? <p role="status" className="p-4 text-sm">正在加载书签…</p>
    : <p role="alert" className="p-4 text-sm">书签加载失败 <Button size="sm" variant="outline" onClick={() => setRetry(v => v + 1)}>重试</Button></p>
  const { meta, data } = value
  return <section aria-label={bookId ? '本书书签' : '全部书签'} aria-busy={loading} className="space-y-2">
    <p ref={heading} tabIndex={-1} aria-live="polite" className="px-2 py-1 text-xs text-muted-foreground">
      {meta.total ? `共 ${meta.total} 个书签 · 第 ${meta.page} / ${meta.totalPages} 页` : '阅读时点顶部书签图标，记下当前位置。'}
    </p>
    {data.map(item => <div key={item.id} data-bookmark-id={item.id}
      className={`flex items-start gap-2 ${bookId ? 'rounded-xl px-2 py-2 hover:bg-muted' : 'shelf-entry p-4'}`}>
      <RouteLink to={`/read/${item.bookId}/${item.chapterId}`} replace={false} state={{ bookmarkId: item.id, bookmarkOwner: owner }}
        onClick={event => {
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) onClose?.()
        }} className="min-w-0 flex-1 space-y-1 rounded-lg text-sm hover:text-primary focus-visible:ring-2 [overflow-wrap:anywhere]">
        <span className="block font-semibold">{!bookId && item.bookTitle + ' · '}{item.chapterTitle}</span>
        {item.position?.kind === 'text' && <span className="line-clamp-2 border-l-2 border-primary/40 pl-2 text-muted-foreground">{item.excerpt}</span>}
        {!item.position && item.excerpt && <span className="line-clamp-2 text-muted-foreground">{item.excerpt}</span>}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 text-primary"><Bookmark size={13} />{locationLabel(item)}</span>
          <TimeAgo date={item.createdAt} />
        </span>
      </RouteLink>
      <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive"
        aria-label="删除书签" disabled={loading} onClick={() => void useReaderService.getState().removeBookmark(item.id)}>
        <Trash2 className="size-4" />
      </Button>
    </div>)}
    {meta.totalPages > 1 && <div className="flex justify-between gap-2 py-2">
      <Button variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => turn(page - 1)}>上一页书签</Button>
      <Button variant="outline" size="sm" disabled={loading || !meta.hasMore} onClick={() => turn(page + 1)}>下一页书签</Button>
    </div>}
  </section>
}
