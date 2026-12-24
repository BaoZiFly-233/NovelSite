import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest } from '@/lib/api'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { NovelImport } from '@/pages/NovelImport'
import { ClosureQueue } from '@/pages/AccountClosure'
import { ReviewSettings } from '@/pages/ReviewSettings'
import { ReviewQueue } from '@/pages/AuthorApplications'
import { GuideQueue } from '@/pages/GuideSubmissions'
import { CommentImages } from '@/components/social/CommentImages'
import type { CommentMedia } from '../../shared/contracts/comment'
import { isDuty, staffDuties, staffLabels } from '../../shared/contracts/staff'

const CurationPanel = lazy(() => import('@/pages/CurationPanel'))
const panels = { 'novel-import': '小说导入', curation: '书库运营', publishing: '发布策略', author: '作者审核', guides: '收录核查', tieba: '吧友审核', closures: '注销审核' }
type Section = 'overview' | 'users' | 'content' | 'reports' | 'promo-requests' | 'promos' | 'announcements' | 'audit-logs' | keyof typeof panels
type AdminRow = Record<string, unknown> & { id: string; media?: CommentMedia[] }
const sections: Array<[Section, string]> = [['overview', '概览'], ['users', '用户'], ['content', '内容审核'],
  ...Object.entries(panels) as [keyof typeof panels, string][], ['reports', '举报'], ['promo-requests', '推广申请'], ['promos', '推广位'], ['announcements', '公告'], ['audit-logs', '审计日志']]
const labels: Record<string, string> = { users: '用户', content: '内容', engagement: '互动', total: '总计', active: '正常', authors: '作者', newToday: '今日新增', dau: '今日活跃', books: '作品', chapters: '章节', comments: '评论', posts: '动态', reviews: '书评', booklists: '书单', pendingReports: '待处理举报', pendingPromos: '待审推广', hidden: '已隐藏', votesToday: '今日推荐票', checkinsToday: '今日签到', commentsToday: '今日评论', postsToday: '今日动态', readingMinutesToday: '今日阅读分钟' }

function DutyEditor({ row, busy, save }: { row: AdminRow; busy: boolean; save: (path: string, body: unknown) => Promise<void> }) {
  const previous = Array.isArray(row.duties) ? row.duties.filter(isDuty) : []
  const [selected, setSelected] = useState(previous)
  const dirty = staffDuties.some(duty => selected.includes(duty) !== previous.includes(duty))
  return <details className="w-full rounded-2xl bg-muted/50 p-3 text-sm">
    <summary className="cursor-pointer font-medium">站务岗位 · {previous.map(duty => staffLabels[duty]).join('、') || '未分配'}</summary>
    <fieldset data-reveal-list="option" className="mt-3 flex flex-wrap items-center gap-4" disabled={busy}>
      <legend className="mb-2 text-xs text-muted-foreground">岗位不改变账号身份。主编包含编辑权限，取消全部勾选可撤销岗位。</legend>
      {staffDuties.map(duty => <label key={duty} className="flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-primary" checked={selected.includes(duty)} onChange={event => {
          setSelected(event.target.checked ? [...selected, duty] : selected.filter(item => item !== duty))
        }} />{staffLabels[duty]}
      </label>)}
      <Button size="sm" disabled={!dirty} onClick={() => void save(`users/${encodeURIComponent(row.id)}/duties`, { previous, duties: selected })}>保存岗位</Button>
    </fieldset>
  </details>
}

export default function AdminRoute() {
  const me = useCurrentUser()
  return <AdminWorkspace key={me?.id ?? 'guest'} me={me} />
}

function AdminWorkspace({ me }: { me: ReturnType<typeof useCurrentUser> }) {
  const userId = me?.id
  const role = me?.role
  const [section, setSection] = useState<Section>('overview')
  const [contentType, setContentType] = useState('comments')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<AdminRow[]>([])
  const [overview, setOverview] = useState<Record<string, Record<string, number>>>({})
  const scope = section === 'content' ? section + ':' + contentType : section
  const [displayed, setDisplayed] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const [promoTitle, setPromoTitle] = useState('')
  const [promoHref, setPromoHref] = useState('')
  const revision = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++revision.current
    if (!userId || role !== 'admin') return
    if (Object.hasOwn(panels, section)) return
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '30', q: query })
      if (section === 'content') params.set('type', contentType)
      const data = await apiRequest<AdminRow[] | Record<string, Record<string, number>>>(`admin/${section}?${params}`)
      if (request !== revision.current) return
      setDisplayed(scope)
      if (section === 'overview' && !Array.isArray(data)) setOverview(data)
      else { setRows(Array.isArray(data) ? data : []); setMore(Array.isArray(data) && data.length === 30) }
    } catch (failure) { if (request === revision.current) setError(failure instanceof Error ? failure.message : '加载失败') }
    finally { if (request === revision.current) setLoading(false) }
  }, [userId, role, section, contentType, page, query, scope])
  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])
  const mutate = async (path: string, body: unknown, method = 'PATCH') => {
    if (busy) return
    setBusy(true)
    try { await apiRequest(`admin/${path}`, method, body); toast.success('已保存'); await refresh() }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : '保存失败') }
    finally { setBusy(false) }
  }
  if (me?.role !== 'admin') return <div className="mx-auto max-w-xl px-4 py-20 text-center"><h1 className="text-2xl font-bold">管理工作台</h1><p className="my-5 text-muted-foreground">请使用管理员账号登录。</p><Button onClick={() => useUIStore.getState().setAuthOpen(true)}>登录</Button><Link className="ml-5 underline" to="/">返回首页</Link></div>
  return <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="mr-auto"><h1 className="text-2xl font-bold">管理工作台</h1><p className="mt-1 text-sm text-muted-foreground">{me.name} · 内容与站点运营</p></div><Link className="rounded-full bg-primary/10 px-4 py-2 text-sm font-medium text-primary" to="/support?scope=inbox">客服收件箱</Link>{!Object.hasOwn(panels, section) && <Button variant="outline" disabled={loading} onClick={() => void refresh()}>刷新</Button>}</div>
    <Tabs value={section} onValueChange={value => { setSection(value as Section); setPage(1); setDisplayed(undefined); setRows([]); setQuery(''); setSearch('') }}>
      <TabsList aria-label="管理功能" className="w-full justify-start">
        {sections.map(([value, label]) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)}
      </TabsList>
    </Tabs>
    {section === 'closures' ? <ClosureQueue key={userId} /> : section === 'publishing' ? <ReviewSettings /> : section === 'guides' ? <GuideQueue /> :
    section === 'author' || section === 'tieba' ? <ReviewQueue key={section} kind={section} /> :
    section === 'curation' ? <Suspense fallback={<p data-loading-placeholder="" role="status">正在打开书库运营…</p>}><CurationPanel key={userId} /></Suspense> : section === 'novel-import' ? <NovelImport key={userId} /> : <>
    {section !== 'overview' && <form className="flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); setQuery(search); setPage(1) }}>
      {section === 'content' && <select aria-label="内容类型" className="rounded-md border bg-background px-3" value={contentType} onChange={(event) => { setContentType(event.target.value); setDisplayed(undefined); setPage(1) }}><option value="comments">评论</option><option value="reviews">书评</option><option value="posts">动态</option></select>}
      {['users', 'content'].includes(section) && <><Input className="max-w-sm" aria-label="搜索" placeholder="搜索名称或正文" value={search} onChange={(event) => setSearch(event.target.value)} /><Button type="submit">搜索</Button></>}
      <Input className="max-w-sm" aria-label="处理备注" placeholder="审核理由或处理备注" value={note} onChange={(event) => setNote(event.target.value)} />
    </form>}
    {section === 'announcements' && <form className="flex flex-wrap items-start gap-3" onSubmit={(event) => { event.preventDefault(); if (announcement.trim()) void mutate('announcements', { text: announcement, active: true }, 'POST') }}><Textarea aria-label="新公告内容" className="max-w-xl" value={announcement} onChange={(event) => setAnnouncement(event.target.value)} required maxLength={1000} placeholder="发布站内公告" /><Button disabled={busy} type="submit">发布公告</Button></form>}
    {section === 'promos' && <form className="flex flex-wrap gap-3" onSubmit={(event) => { event.preventDefault(); if (promoHref.startsWith('/') && !promoHref.startsWith('//')) void mutate('promos', { title: promoTitle, href: promoHref, position: 'sidebar', kind: 'book', active: true }, 'POST'); else toast.error('请输入站内路径') }}><Input aria-label="推广标题" className="max-w-xs" placeholder="推广标题" required value={promoTitle} onChange={(event) => setPromoTitle(event.target.value)} /><Input aria-label="推广链接" className="max-w-xs" placeholder="站内链接，例如 /book/b1" required value={promoHref} onChange={(event) => setPromoHref(event.target.value)} /><Button type="submit" disabled={busy}>创建推广位</Button></form>}
    {error && <div role="alert" className="rounded-lg border border-destructive p-4 text-destructive">{error}<Button variant="outline" className="ml-3" onClick={() => void refresh()}>重试</Button></div>}
    {displayed !== scope ? !error && <p data-loading-placeholder="" role="status">正在加载…</p> : section === 'overview' ? <div aria-busy={loading} data-refreshing={loading || undefined} data-reveal-list="block" className="grid gap-4 sm:grid-cols-3">{['users', 'content', 'engagement'].map((group) => <section key={group} className="rounded-xl border p-5"><h2 className="mb-4 font-semibold">{labels[group]}</h2><dl className="space-y-3">{Object.entries(overview[group] ?? {}).map(([key, value]) => <div key={key} className="flex justify-between gap-3"><dt className="text-muted-foreground">{labels[key] ?? key}</dt><dd className="font-medium tabular-nums">{value.toLocaleString()}</dd></div>)}</dl></section>)}</div> : <div className="space-y-3" data-reveal-list="row" aria-busy={loading} inert={loading} data-refreshing={loading || undefined}>{!rows.length && !error && <p className="py-8 text-muted-foreground">暂无记录</p>}{rows.map((row) => <article key={row.id} className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><h2 className="break-words font-semibold">{String(row.name ?? row.title ?? (section === 'content' && contentType === 'reviews' ? row.content : undefined) ?? row.action ?? row.text ?? row.reason ?? row.id)}</h2><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{(() => { const value = section === 'content' && contentType === 'reviews' ? (row.body ?? row.content) : (row.content ?? row.detail ?? row.description ?? row.reason); if (value == null) return ''; return typeof value === 'string' ? value : JSON.stringify(value) })()}</p><p className="mt-2 break-words text-xs text-muted-foreground">{[row.actorName, row.authorName, row.reporterName, row.userName, row.status, row.role, row.createdAt].filter(Boolean).map(String).join(' · ')}</p></div>
      {section === 'reports' && row.targetType === 'comment' && <div className="w-full rounded-lg bg-muted/60 p-3 text-sm">
        <p className="mb-1 text-xs text-muted-foreground">被举报评论 · {String(row.commentAuthor ?? '未知用户')} · {row.commentStatus === 'visible' ? '公开' : row.commentStatus === 'hidden' ? '已隐藏' : '已删除'}</p>
        <p className="whitespace-pre-wrap break-words">{String(row.commentContent ?? '')}</p>
      </div>}
      {!!row.media?.length && <div className="w-full"><CommentImages items={row.media} commentId={String(row.targetId ?? row.id)} canSave={false} /></div>}
      <div className="flex flex-wrap gap-2">
        {section === 'users' && row.id !== me.id && row.role !== 'admin' && !!row.hasPassword && <DutyEditor row={row} busy={busy} save={mutate} />}
        {section === 'reports' && row.targetType === 'comment' && ['visible', 'hidden'].includes(String(row.commentStatus)) && <Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`content/comments/${encodeURIComponent(String(row.targetId))}`, { action: row.commentStatus === 'visible' ? 'hide' : 'restore', reason: note })}>{row.commentStatus === 'visible' ? '隐藏评论' : '恢复评论'}</Button>}
        {section === 'users' && <><Button size="sm" variant="outline" disabled={busy || row.id === me.id} onClick={() => void mutate(`users/${row.id}`, { status: row.status === 'active' ? 'muted' : 'active' })}>{row.status === 'active' ? '禁言' : '恢复账号'}</Button><Button size="sm" variant="outline" disabled={busy || row.id === me.id} onClick={() => void mutate(`users/${row.id}`, { role: row.role === 'author' ? 'reader' : 'author' })}>{row.role === 'author' ? '设为读者' : '设为作者'}</Button></>}
        {section === 'content' && <><Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`content/${contentType}/${row.id}`, { action: 'hide', reason: note })}>隐藏</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`content/${contentType}/${row.id}`, { action: 'restore', reason: note })}>恢复</Button></>}
        {section === 'reports' && <><Button size="sm" disabled={busy} onClick={() => void mutate(`reports/${row.id}`, { action: 'reviewing', note })}>复核</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`reports/${row.id}`, { action: 'dismiss', note })}>驳回</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`reports/${row.id}`, { action: 'action', note })}>标记已处理</Button></>}
        {section === 'promo-requests' && row.status === 'pending' && <><Button size="sm" disabled={busy} onClick={() => void mutate(`promo-requests/${row.id}`, { action: 'approve', note })}>通过</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`promo-requests/${row.id}`, { action: 'reject', note })}>驳回</Button></>}
        {['announcements', 'promos'].includes(section) && <Button size="sm" variant="outline" disabled={busy} onClick={() => void mutate(`${section}/${row.id}`, { active: !row.active })}>{row.active ? '停用' : '启用'}</Button>}
      </div></div>
    </article>)}</div>}
    {!['overview', 'announcements', 'promos'].includes(section) && <div className="flex items-center gap-4"><Button variant="outline" disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>上一页</Button><span className="text-sm">第 {page} 页</span><Button variant="outline" disabled={!more || loading} onClick={() => setPage(page + 1)}>下一页</Button></div>}
    </>}
  </div>
}

export function meta() { return [{ title: '管理工作台 · 海风团' }, { name: 'robots', content: 'noindex,nofollow' }] }
export function headers() { return { 'Cache-Control': 'private, no-store' } }
