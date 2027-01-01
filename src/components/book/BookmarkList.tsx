import { useEffect, useRef, useState } from 'react'
import { Bookmark, Search, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { bookmarkSearchLimit } from '../../../shared/contracts/library'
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

interface BookmarkListProps { bookId?: string; onClose?: () => void }
interface SearchRequest { page: number; q: string; typing?: boolean }

export default function BookmarkList(props: BookmarkListProps) {
  const owner = useCurrentUser()?.id
  return owner ? <Bookmarks key={JSON.stringify([owner, props.bookId])} {...props} owner={owner} /> : null
}

function Bookmarks({ owner, bookId, onClose }: BookmarkListProps & { owner: string }) {
  const revision = useReaderService(state => state.bookmarkRevision)
  const [input, setInput] = useState('')
  const [request, setRequest] = useState<SearchRequest>({ page: 1, q: '' })
  const [result, setResult] = useState<{ request: SearchRequest; revision: number; value?: ApiPage<Entry> }>()
  const field = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const heading = useRef<HTMLParagraphElement>(null)
  const { q, page } = request
  const loading = result?.request !== request || result.revision !== revision
  const value = loading ? undefined : result.value

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const params = new URLSearchParams({ page: String(page), pageSize: '30' })
    if (bookId) params.set('bookId', bookId)
    const timer = window.setTimeout(async () => {
      try {
        // 摘录可能含私人内容，搜索词只随 JSON 正文提交。
        const data = q
          ? await apiPage<Entry>(`me/bookmarks/search?${params}`, 'POST', { q }, signal)
          : await apiPage<Entry>(`me/bookmarks?${params}`, 'GET', undefined, signal)
        if (signal.aborted) return
        if (!bookId && !q) useReaderService.setState({ bookmarkCount: data.meta.total })
        if (page > data.meta.totalPages) {
          setRequest(current => current === request ? { q, page: data.meta.totalPages } : current)
          return
        }
        setResult({ request, revision, value: data })
      } catch {
        if (!signal.aborted) setResult({ request, revision })
      }
    }, request.typing ? 250 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [bookId, page, q, request, revision])

  function search(text: string) {
    const next = text.trim()
    setRequest(current => current.q === next ? current : { q: next, page: 1, typing: !!next })
  }

  function clear() {
    setInput('')
    search('')
    field.current?.focus()
  }

  function turn(next: number) {
    setRequest({ q, page: next })
    const element = heading.current
    element?.focus({ preventScroll: true })
    if (bookId) element?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0, behavior: 'instant' })
    else element?.scrollIntoView({ block: 'center' })
  }

  const meta = value?.meta
  return <section aria-label={bookId ? '本书书签' : '全部书签'} className="space-y-2">
    <div role="search" aria-label="检索书签" className="relative w-full sm:max-w-md">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input ref={field} value={input} type="search" autoComplete="off" maxLength={bookmarkSearchLimit}
        aria-label="搜索书签" placeholder={bookId ? '搜索章节或摘录' : '搜索书名、章节或摘录'}
        className="h-10 rounded-full [&>input]:h-full [&>input]:px-10 [&>input]:text-sm"
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={event => { composing.current = false; search(event.currentTarget.value) }}
        onChange={event => {
          setInput(event.target.value)
          if (!composing.current) search(event.target.value)
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && input && !event.nativeEvent.isComposing && !composing.current) {
            event.preventDefault()
            event.stopPropagation()
            clear()
          }
        }} />
      {input && <Button variant="ghost" size="icon-sm" aria-label="清空书签搜索"
        className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full" onClick={clear}><X /></Button>}
    </div>
    <p ref={heading} tabIndex={-1} role="status" className="px-2 py-1 text-xs text-muted-foreground">
      {loading ? '正在加载书签…' : meta && (meta.total
        ? `${q ? '找到' : '共'} ${meta.total} 个书签 · 第 ${meta.page} / ${meta.totalPages} 页`
        : q ? '没有匹配的书签，试试其他关键词。' : '阅读时点顶部书签图标，记下当前位置。')}
    </p>
    {!loading && !value && <p role="alert" className="p-4 text-sm">书签加载失败 <Button size="sm" variant="outline" onClick={() => setRequest({ q, page })}>重试</Button></p>}
    {value?.data.map(item => <div key={item.id} data-bookmark-id={item.id}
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
    {meta && meta.totalPages > 1 && <div className="flex justify-between gap-2 py-2">
      <Button variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => turn(page - 1)}>上一页书签</Button>
      <Button variant="outline" size="sm" disabled={loading || !meta.hasMore} onClick={() => turn(page + 1)}>下一页书签</Button>
    </div>}
  </section>
}
