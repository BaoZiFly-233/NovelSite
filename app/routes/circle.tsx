import { useEffect, useRef, useState } from 'react'
import { Form, useLoaderData, useLocation, useNavigation, useNavigationType, type LoaderFunctionArgs } from 'react-router'
import { Search } from 'lucide-react'
import { circleSearchLimit, circleTopics, type CircleDiscussion } from '../../shared/contracts/comment'
import { CommentThread } from '@/components/social/CommentThread'
import { TimeAgo } from '@/components/common/TimeAgo'
import { RouteLink as Link } from '@/lib/RouteLink'
import { PageHeading } from '@/components/common/PageHeading'
import { EmptyState } from '@/components/common/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SITE } from '@/config/site'
import { apiGetPaged, withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, async () => {
    const source = new URL(request.url).searchParams
    const topic = circleTopics.find(item => item === source.get('topic')) ?? ''
    const q = source.get('q')?.trim() ?? ''
    if (q.length > circleSearchLimit) {
      return { topic, q: '', invalid: true, data: [], meta: { page: 1, total: 0, hasMore: false } }
    }
    const params = new URLSearchParams({ topic, q, page: source.get('page') ?? '1' })
    return { topic, q, invalid: false, ...await apiGetPaged<CircleDiscussion>(`/api/v1/circle?${params}`) }
  })
}

function circlePath(topic: string, q: string, page = 1) {
  const params = new URLSearchParams()
  if (topic) params.set('topic', topic)
  if (q) params.set('q', q)
  if (page > 1) params.set('page', String(page))
  return params.size ? `/circle?${params}` : '/circle'
}

function CircleSearch({ q, topic }: { q: string; topic: string }) {
  const input = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const submitted = useRef<string | null>(null)
  const location = useLocation()
  const navigationType = useNavigationType()
  const pending = useNavigation().location?.pathname === '/circle'
  useEffect(() => {
    const value = submitted.current
    submitted.current = null
    if (!input.current) return
    // 保留请求发出后继续输入的内容，浏览器前进后退时则以地址栏为准。
    if (navigationType !== 'POP' && value?.trim() === q && input.current.value !== value) return
    input.current.value = q
  }, [location.key, navigationType, q])

  return <Form action="/circle" method="get" role="search" aria-label="搜索同好广场"
    className="flex flex-wrap items-center gap-2" onSubmit={event => {
      if (composing.current) event.preventDefault()
      else submitted.current = input.current?.value ?? ''
    }}>
    {topic && <input type="hidden" name="topic" value={topic} />}
    <Input ref={input} name="q" defaultValue={q} type="search" maxLength={circleSearchLimit}
      aria-label="搜索书名、章节或章评" placeholder="搜索书名、章节或章评" autoComplete="off"
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
      className="h-10 min-w-36 flex-1 rounded-full sm:max-w-md [&>input]:h-full [&>input]:px-4" />
    <Button type="submit" className="rounded-full"><Search />搜索</Button>
    {(q || pending) && <Button variant="ghost" asChild><Link to={circlePath(topic, '')} onClick={event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return
      submitted.current = ''
      if (input.current) input.current.value = ''
      input.current?.focus()
    }}>清空搜索</Link></Button>}
  </Form>
}

export default function Circle() {
  const { topic, q, invalid, data, meta } = useLoaderData<typeof loader>()
  const [active, setActive] = useState('')
  const path = (page: number) => circlePath(topic, q, page)
  return <div className="mx-auto max-w-5xl space-y-5 px-4 pt-6 sm:px-6">
    <title>同好广场 · 海风团</title>
    <PageHeading artwork="circle" title="同好广场" description="这里收录书友自愿公开的章评，讨论可能涉及剧透。">
      <Button size="sm" asChild><Link to="/community">主题书单</Link></Button>
      <Button size="sm" variant="outline" asChild><a href={SITE.tieba} target="_blank" rel="noreferrer">去贴吧交流 ↗</a></Button>
    </PageHeading>
    <nav data-reveal-list="option" className="section-options" aria-label="公开话题">{['', ...circleTopics].map(value => (
      <Link key={value} to={circlePath(value, q)} viewTransition={false} preventScrollReset aria-current={topic === value ? 'page' : undefined}>{value || '全部'}</Link>
    ))}</nav>
    <CircleSearch q={q} topic={topic} />
    {q && <p role="status" className="text-sm text-muted-foreground [overflow-wrap:anywhere]">「{q}」找到 {meta.total} 条公开章评</p>}
    {invalid ? <p role="alert">搜索词最多 {circleSearchLimit} 字，请缩短后重试。</p> : !data.length && (
      meta.page > 1 ? <EmptyState icon="review" title="这一页没有章评" action={<Link to={path(1)} className="text-primary">回到第一页</Link>} />
        : q ? <EmptyState icon="search" title="没有匹配的公开章评" description="试试其他关键词或切换话题。" />
          : <EmptyState icon="review" title="这个话题还没有公开的章评" description="在章末写评论时选择公开话题，就能和更多书友交流。" action={<Button variant="outline" asChild><Link to="/browse">去书库看看</Link></Button>} />
    )}
    {data.map(item => <article data-reveal="row" key={item.id} className="space-y-3 rounded-2xl border bg-card p-5">
      <header className="flex flex-wrap gap-3 text-sm"><strong className="text-primary">{item.topic}</strong>{item.name}<TimeAgo date={item.createdAt} /></header>
      <Link className="block font-semibold hover:text-primary" to={`/book/${item.bookId}`}>《{item.title}》</Link>
      <p className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{item.content}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link className="text-xs text-muted-foreground" to={`/read/${item.bookId}/${item.chapterId}?comment=${item.id}`}>{item.chapterTitle} ↗</Link>
        <Button variant="ghost" size="sm" aria-expanded={active === item.id} onClick={() => setActive(active === item.id ? '' : item.id)}>{active === item.id ? '收起讨论' : '本章讨论 · 回复与举报'}</Button>
      </div>
      {active === item.id && <CommentThread targetType="chapter" targetId={item.chapterId} chapterId={item.chapterId} bookId={item.bookId} ownerId={item.ownerId} />}
    </article>)}
    {(meta.page > 1 || meta.hasMore) && <nav aria-label="广场翻页" className="flex justify-center gap-6 text-sm">{meta.page > 1 && <Link to={path(meta.page - 1)}>上一页</Link>}第 {meta.page} 页{meta.hasMore && <Link to={path(meta.page + 1)}>下一页</Link>}</nav>}
  </div>
}
