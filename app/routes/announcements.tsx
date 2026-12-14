import { useLoaderData, type LoaderFunctionArgs } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'
import { PageHeading } from '@/components/common/PageHeading'
import { EmptyState } from '@/components/common/EmptyState'
import { apiGet, withApiRequest } from '../lib/api.server'

export function loader({request}: LoaderFunctionArgs) {
  return withApiRequest(request, async () => {
    const announcements = await apiGet<{id:string; tag:string; text:string; href?:string}[]>('/api/v1/announcements')
    const pages = Math.max(1, Math.ceil(announcements.length / 20))
    const page = Math.min(pages, Math.max(1, Math.floor(Number(new URL(request.url).searchParams.get('page')) || 1)))
    return { page, pages, items: announcements.slice((page - 1) * 20, page * 20) }
  })
}

export default function Announcements() {
  const { page, pages, items } = useLoaderData<typeof loader>()
  return <section className="mx-auto max-w-5xl space-y-5 px-4 pt-6 sm:px-6">
    <title>站内公告 · 海风团</title>
    <PageHeading title="站内公告" artwork="announcements" description="海风团的站务通知、活动和更新消息。" />
    {!items.length && <EmptyState icon="inbox" title="暂无公告" />}
    {items.map(item => <article key={item.id} className="rounded-2xl border bg-card p-5 leading-8 [overflow-wrap:anywhere]">
      <strong className="mr-3 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary">{item.tag || '公告'}</strong>
      {item.href?.startsWith('/') && !item.href.startsWith('//') ? <Link to={item.href}>{item.text}</Link> : item.text}
    </article>)}
    {pages > 1 && <nav aria-label="公告翻页" className="flex justify-center gap-4 text-sm">{page > 1 && <Link to={`?page=${page - 1}`}>上一页</Link>}第 {page} 页{page < pages && <Link to={`?page=${page + 1}`}>下一页</Link>}</nav>}
  </section>
}
