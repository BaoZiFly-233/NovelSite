import { Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { EmptyState } from '@/components/common/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { apiPage, type ApiPage } from '@/lib/api'
import { RouteLink } from '@/lib/RouteLink'
import { HistoryRow } from '@/pages/ShelfPage'
import { useBookService, type LibraryBook } from '@/services/book.service'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { historySearchLimit, type HistoryItem } from '../../shared/contracts/library'
import { seoMeta, SITE_NAME } from '../lib/seo'

export function meta() {
  return seoMeta({ title: `阅读历史 · ${SITE_NAME}`, description: '按时间查看个人阅读记录。', path: '/history', robots: 'noindex,nofollow' })
}

type Entry = Omit<HistoryItem, 'bookId'> & { book: LibraryBook }

interface HistoryRequest { q: string; page: number; typing?: boolean }

function HistoryList() {
  const [input, setInput] = useState('')
  const [request, setRequest] = useState<HistoryRequest>({ q: '', page: 1 })
  const [result, setResult] = useState<{ request: HistoryRequest; value?: ApiPage<Entry> }>()
  const searchField = useRef<HTMLInputElement>(null)
  const summary = useRef<HTMLParagraphElement>(null)
  const composing = useRef(false)
  const loading = result?.request !== request
  const { data, meta } = loading ? {} : result.value ?? {}

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const { q, page } = request
      const params = `?page=${page}&pageSize=30`
      const response = q
        ? apiPage<Entry>('me/history/search' + params, 'POST', { q }, controller.signal)
        : apiPage<Entry>('me/history' + params, 'GET', undefined, controller.signal)
      void response.then(value => {
        if (controller.signal.aborted) return
        if (page > value.meta.totalPages) {
          setRequest(current => current === request ? { q, page: value.meta.totalPages } : current)
          return
        }
        setResult({ request, value })
      }).catch(() => { if (!controller.signal.aborted) setResult({ request }) })
    }, request.typing ? 250 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [request])

  function search(text: string) {
    setInput(text)
    const q = text.trim()
    if (!composing.current && q !== request.q) setRequest({ q, page: 1, typing: !!q })
  }

  function turn(page: number) {
    setRequest({ q: request.q, page })
    summary.current?.focus({ preventScroll: true })
    summary.current?.scrollIntoView({ block: 'start' })
  }

  return <section aria-label="我的阅读历史" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div role="search" aria-label="检索阅读历史" className="relative w-full sm:max-w-md">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={searchField} type="search" value={input} aria-label="搜索阅读历史" placeholder="搜索书名、作者或章节"
          autoComplete="off" spellCheck={false} maxLength={historySearchLimit}
          onCompositionStart={() => { composing.current = true }}
          onCompositionEnd={event => { composing.current = false; search(event.currentTarget.value) }}
          onChange={event => search(event.target.value)}
          className="h-10 rounded-full [&>input]:h-full [&>input]:px-10 [&>input]:text-sm [&>input::-webkit-search-cancel-button]:hidden" />
        {input && <Button variant="ghost" size="icon-sm" className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full"
          aria-label="清空搜索" onClick={() => { search(''); searchField.current?.focus() }}><X /></Button>}
      </div>
      <p role="status" ref={summary} tabIndex={-1} className="scroll-mt-32 rounded-sm text-sm text-muted-foreground tabular-nums focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
        {loading ? '正在读取历史…' : meta && `${request.q ? '找到' : '共'} ${meta.total} 条记录`}
      </p>
    </div>
    {!loading && !data && <EmptyState title="阅读历史加载失败" action={<Button variant="outline" onClick={() => turn(request.page)}>重试</Button>} />}
    {data?.length === 0 && (request.q
      ? <EmptyState icon="search" title="没有匹配的阅读记录" description="换个关键词，或清空搜索查看全部记录。" />
      : <EmptyState title="暂无阅读记录" description="阅读过的作品会出现在这里。" />)}
    <div aria-busy={loading} className="rounded-3xl bg-card">
      {data?.map(({ book, ...entry }) => <HistoryRow key={book.id} item={{ ...entry, bookId: book.id }} book={book} />)}
    </div>
    {meta && meta.totalPages > 1 && <nav aria-label="阅读历史分页" className="flex flex-wrap items-center justify-center gap-4 text-sm">
      {meta.page > 1 && <Button size="sm" variant="outline" onClick={() => turn(meta.page - 1)}>上一页</Button>}
      <span className="text-muted-foreground tabular-nums">第 {meta.page} / {meta.totalPages} 页</span>
      {meta.hasMore && <Button size="sm" variant="outline" onClick={() => turn(meta.page + 1)}>下一页</Button>}
    </nav>}
  </section>
}

export default function History() {
  const me = useCurrentUser()
  const historyRevision = useBookService(state => state.historyRevision)
  return <div className="breeze-m3 mx-auto max-w-3xl space-y-5 px-4 py-8">
    <header className="flex items-center justify-between"><h1 className="text-2xl font-bold">阅读历史</h1><Button asChild variant="outline"><RouteLink to="/shelf">我的书架</RouteLink></Button></header>
    {me ? <HistoryList key={`${me.id}:${historyRevision}`} /> : <Button onClick={() => useUIStore.getState().setAuthOpen(true)}>登录后查看</Button>}
  </div>
}
