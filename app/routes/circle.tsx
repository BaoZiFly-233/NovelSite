import { useState } from 'react'
import { useLoaderData, type LoaderFunctionArgs } from 'react-router'
import { circleTopics, type CircleDiscussion } from '../../shared/contracts/comment'
import { CommentThread } from '@/components/social/CommentThread'
import { TimeAgo } from '@/components/common/TimeAgo'
import { RouteLink as Link } from '@/lib/RouteLink'
import { PageHeading } from '@/components/common/PageHeading'
import { EmptyState } from '@/components/common/EmptyState'
import { Button } from '@/components/ui/button'
import { SITE } from '@/config/site'
import { apiGetPaged, withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, async () => {
    const source = new URL(request.url).searchParams
    const topic = circleTopics.find(item => item === source.get('topic')) ?? ''
    const params = new URLSearchParams({ topic, page: source.get('page') ?? '1' })
    return { topic, ...await apiGetPaged<CircleDiscussion>(`/api/v1/circle?${params}`) }
  })
}

export default function Circle() {
  const { topic, data, meta } = useLoaderData<typeof loader>()
  const [active, setActive] = useState('')
  const path = (page: number) => `?topic=${encodeURIComponent(topic)}&page=${page}`
  return <div className="mx-auto max-w-5xl space-y-5 px-4 pt-6 sm:px-6">
    <title>同好广场 · 海风团</title>
    <PageHeading artwork="circle" title="同好广场" description="这里收录书友自愿公开的章评，讨论可能涉及剧透。">
      <Button size="sm" asChild><Link to="/community">主题书单</Link></Button>
      <Button size="sm" variant="outline" asChild><a href={SITE.tieba} target="_blank" rel="noreferrer">去贴吧交流 ↗</a></Button>
    </PageHeading>
    <nav data-reveal-list="option" className="section-options" aria-label="公开话题">{['', ...circleTopics].map(value => (
      <Link key={value} to={`?topic=${encodeURIComponent(value)}`} viewTransition={false} preventScrollReset aria-current={topic === value ? 'page' : undefined}>{value || '全部'}</Link>
    ))}</nav>
    {!data.length && <EmptyState icon="review" title="这个话题还没有公开的章评" description="在章末写评论时选择公开话题，就能和更多书友交流。" action={<Button variant="outline" asChild><Link to="/browse">去书库看看</Link></Button>} />}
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
