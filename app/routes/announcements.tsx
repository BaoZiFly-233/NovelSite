import { useEffect, useRef } from 'react'
import { Form, useLoaderData, useLocation, useNavigation, useNavigationType, type LoaderFunctionArgs } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'
import { PageHeading } from '@/components/common/PageHeading'
import { EmptyState } from '@/components/common/EmptyState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { apiGet, withApiRequest } from '../lib/api.server'

const pageSize = 20

export function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, async () => {
    const params = new URL(request.url).searchParams
    const q = params.get('q')?.trim() ?? ''
    const tag = params.get('tag')?.trim() ?? ''
    const keyword = q.toLowerCase()
    const announcements = await apiGet<{ id: string; tag: string; text: string; href?: string }[]>('/api/v1/announcements')
    const entries = announcements.map(item => ({ ...item, tag: item.tag?.trim() || '公告' }))
    const tags = [...new Set(entries.map(item => item.tag))]
    const matches = entries.filter(item =>
      (!tag || item.tag === tag) &&
      (!keyword || item.tag.toLowerCase().includes(keyword) || item.text.toLowerCase().includes(keyword))
    )
    const pages = Math.max(1, Math.ceil(matches.length / pageSize))
    const requested = Number(params.get('page'))
    const page = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1
    return {
      q, tag, tags, page, pages, total: matches.length,
      items: matches.slice((page - 1) * pageSize, page * pageSize),
    }
  })
}

export default function Announcements() {
  const { q, tag, tags, page, pages, total, items } = useLoaderData<typeof loader>()
  const location = useLocation()
  const navigationType = useNavigationType()
  const input = useRef<HTMLInputElement>(null)
  const category = useRef<HTMLSelectElement>(null)
  const submitted = useRef<{ text: string; tag: string } | null>(null)
  const composing = useRef(false)
  const busy = useNavigation().location?.pathname === '/announcements'
  const filtered = Boolean(q || tag)
  useEffect(() => {
    const previous = submitted.current
    submitted.current = null
    const restore = navigationType === 'POP' || !previous || previous.text.trim() !== q || previous.tag !== tag
    if (input.current && (restore || (!composing.current && input.current.value === previous.text))) input.current.value = q
    if (category.current && (restore || category.current.value === previous.tag)) category.current.value = tag
  }, [location.key, navigationType, q, tag])
  function pageLink(target: number) {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (tag) params.set('tag', tag)
    params.set('page', String(target))
    return `/announcements?${params}`
  }

  return <section className="mx-auto max-w-5xl space-y-5 px-4 pt-6 sm:px-6">
    <title>站内公告 · 海风团</title>
    <PageHeading title="站内公告" artwork="announcements" description="海风团的站务通知、活动和更新消息。" />
    <Form method="get" action="/announcements" role="search" aria-label="搜索公告"
      onSubmit={event => {
        if (composing.current) event.preventDefault()
        else submitted.current = { text: input.current?.value ?? '', tag: category.current?.value ?? '' }
      }}
      className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,12rem)_auto_auto]">
      <Input ref={input} type="search" name="q" defaultValue={q} placeholder="搜索公告正文或标签" aria-label="公告关键词"
        onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
        className="col-span-full h-10 rounded-xl sm:col-span-1" />
      <select ref={category} name="tag" defaultValue={tag} aria-label="公告标签" className="h-10 min-w-0 rounded-xl border border-input bg-background px-3 text-sm">
        <option value="">全部标签</option>
        {tag && !tags.includes(tag) && <option value={tag}>{tag}（已失效）</option>}
        {tags.map(label => <option key={label} value={label}>{label}</option>)}
      </select>
      <Button type="submit" className="h-10 rounded-xl sm:h-10">搜索</Button>
      <Button asChild variant="ghost" className="h-10 rounded-xl sm:h-10"><Link to="/announcements" onClick={() => { submitted.current = null }}>重置</Link></Button>
    </Form>
    <p role="status" aria-busy={busy} className="text-sm text-muted-foreground">
      {filtered ? `找到 ${total} 条公告` : `共 ${total} 条公告`}
    </p>
    {!items.length && (filtered
      ? <EmptyState icon="search" title="没有匹配的公告" description="换个关键词，或重置筛选条件。" />
      : <EmptyState icon="inbox" title="暂无公告" />)}
    {items.map(item => <article key={item.id} className="rounded-2xl border bg-card p-5 leading-8 [overflow-wrap:anywhere]">
      <strong className="mr-3 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary">{item.tag}</strong>
      {item.href?.startsWith('/') && !item.href.startsWith('//') ? <Link to={item.href}>{item.text}</Link> : item.text}
    </article>)}
    {pages > 1 && <nav aria-label="公告翻页" className="flex flex-wrap items-center justify-center gap-4 text-sm">
      {page > 1 && <Link className="py-3 text-primary" to={pageLink(page - 1)}>上一页</Link>}
      <span>第 {page} / {pages} 页</span>
      {page < pages && <Link className="py-3 text-primary" to={pageLink(page + 1)}>下一页</Link>}
    </nav>}
  </section>
}
