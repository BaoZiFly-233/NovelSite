import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ClipboardCheck, RefreshCw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeading } from '@/components/common/PageHeading'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { apiRequest, assetUrl } from '@/lib/api'
import { IllustratedText, IllustrationChanges } from '@/components/book/IllustratedText'
import { paragraphDiff } from '@/lib/paragraph-diff'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { canWork } from '../../shared/contracts/staff'
import { reviewChecklist, submissionKinds, submissionStates, type EditorialList, type ReviewAction, type ReviewDetail, type ReviewTask } from '../../shared/contracts/editorial'
import { seoMeta, SITE_NAME } from '../lib/seo'

export function meta() {
  return seoMeta({ title: `编辑工作台 · ${SITE_NAME}`, description: '领取和处理投稿。', path: '/editor', robots: 'noindex,nofollow' })
}

const scopes = { all: '全部待审', mine: '我的任务', final: '待复审', handled: '已处理' }
const actions: Record<string, string> = { submit: '提交', claim: '领取', release: '释放', assign: '分配', approve: '通过', return: '退修', withdraw: '撤回', publish: '发布', schedule: '排期', unschedule: '取消定时', failed: '发布失败' }
type Member = { id: string; name: string; handle: string }
const failure = (reason: unknown) => reason instanceof Error ? reason.message : '操作失败，请刷新后重试'

function update(task: ReviewTask, action: ReviewAction, extra: Record<string, unknown> = {}, signal?: AbortSignal) {
  return apiRequest<ReviewTask>(`editor/tasks/${task.id}`, 'PATCH', { action, version: task.version, ...extra }, signal)
}

export default function EditorRoute() {
  const user = useCurrentUser()
  if (!user || !canWork(user, 'editor')) return <div className="mx-auto max-w-lg px-4 py-20 text-center">
    <h1 className="text-2xl font-bold">编辑工作台</h1>
    <p className="my-4 text-muted-foreground">{user ? '当前账号没有编辑岗位。' : '请使用已获授权的账号登录。'}</p>
    {!user && <Button onClick={() => useUIStore.getState().setAuthOpen(true)}>登录</Button>}
  </div>
  return <Queue key={user.id} userId={user.id} chief={canWork(user, 'managing_editor')} />
}

function Queue({ userId, chief }: { userId: string; chief: boolean }) {
  const [scope, setScope] = useState('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [request, setRequest] = useState(0)
  const [response, setResponse] = useState<{ scope: string; request: number; data: EditorialList<ReviewTask> }>()
  const result = response?.scope === scope ? response.data : undefined
  const refreshing = !!result && response?.request !== request
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<ReviewDetail>()
  const reload = () => { setSelected(undefined); setError(''); setRequest(count => count + 1) }
  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ scope, page: String(page), q: query })
    void apiRequest<EditorialList<ReviewTask>>('editor/tasks?' + params, 'GET', undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) { setResponse({ scope, request, data }); setError('') }
    }).catch(reason => { if (!controller.signal.aborted) setError(failure(reason)) })
    return () => controller.abort()
  }, [scope, page, query, request])

  async function open(task: ReviewTask, claim: boolean) {
    if (busy) return
    setBusy(true)
    try {
      if (claim) await update(task, 'claim')
      setSelected(await apiRequest<ReviewDetail>(`editor/tasks/${task.id}`))
    } catch (reason) { toast.error(failure(reason)); reload() }
    finally { setBusy(false) }
  }

  return <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
    <PageHeading title="编辑工作台" artwork="creator" description="初审和复审由不同人员完成，领取后可查看稿件。">
      {!selected && <Button variant="outline" onClick={reload} disabled={busy}><RefreshCw />刷新队列</Button>}
    </PageHeading>
    {selected ? <Review key={selected.id} task={selected} userId={userId} chief={chief} close={reload} /> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs className="min-w-0 max-w-full" value={scope} onValueChange={value => { setScope(value); setPage(1); reload() }}>
          <TabsList aria-label="审核队列" className="justify-start">
            {Object.entries(scopes).map(([key, label]) => <TabsTrigger key={key} value={key} disabled={busy}>{label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
        <form className="flex max-w-full gap-2" onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setPage(1); reload() }}>
          <Input aria-label="搜索稿件" placeholder="作品、章节或作者" value={search} onChange={event => setSearch(event.target.value)} />
          <Button type="submit" aria-label="搜索稿件队列" variant="secondary" disabled={busy}><Search />搜索</Button>
        </form>
      </div>
      {error ? <p role="alert" className="text-destructive">{error}</p> : !result ? <p data-loading-placeholder="" role="status">正在加载队列…</p> : !result.items.length ?
        <div className="rounded-3xl bg-muted/50 p-10 text-center text-muted-foreground"><ClipboardCheck className="mx-auto mb-3 size-8 text-primary" />此队列暂无稿件</div> :
        <ul data-reveal-list="row" data-refreshing={refreshing || undefined} aria-busy={refreshing} inert={refreshing} className="divide-y rounded-3xl border bg-card px-5">{result.items.map(task => <li key={task.id} className="flex flex-wrap items-center justify-between gap-4 py-5">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-primary">{submissionKinds[task.kind]} · {submissionStates[task.status]} · {new Date(task.createdAt).toLocaleString()}</p>
            <h2 className="break-words text-lg font-semibold">{task.title}</h2><p className="text-sm text-muted-foreground">《{task.bookTitle}》 · {task.author}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {task.ownerName && <span>{task.ownerName} 正在处理</span>}
            {scope === 'handled' || task.ownerId === userId ? <Button disabled={busy} onClick={() => void open(task, false)}>查看稿件</Button> : <>
              {task.canClaim && <Button disabled={busy} onClick={() => void open(task, true)}>领取审核</Button>}
              {chief && <Button variant="outline" disabled={busy} onClick={() => void open(task, false)}>查看与分配</Button>}
              {task.firstReviewer === userId && <span>等待另一位编辑复审</span>}
            </>}
          </div>
        </li>)}</ul>}
      <div className="flex items-center justify-center gap-3 text-sm"><Button variant="outline" disabled={busy || refreshing || page <= 1} onClick={() => { setPage(page - 1); reload() }}>上一页</Button>
        第 {page} 页<Button variant="outline" disabled={busy || refreshing || !result?.more} onClick={() => { setPage(page + 1); reload() }}>下一页</Button></div>
    </>}
  </div>
}

function Review({ task, userId, chief, close }: { task: ReviewDetail; userId: string; chief: boolean; close: () => void }) {
  const [note, setNote] = useState('')
  const [internal, setInternal] = useState('')
  const [checks, setChecks] = useState<boolean[]>(() => reviewChecklist.map(() => false))
  const [team, setTeam] = useState<Member[]>([])
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [locked, setLocked] = useState(true)
  const [error, setError] = useState('')
  const { ask, confirmation } = useConfirmation()
  const editable = ['initial','final'].includes(task.status)
  const mine = editable && task.ownerId === userId
  const original = task.current?.content
  const differences = useMemo(() => original === undefined ? undefined : paragraphDiff(original, task.content), [original, task.content])
  useEffect(() => {
    if (!mine) return
    const controller = new AbortController()
    const timer = window.setInterval(() => {
      void update(task, 'renew', {}, controller.signal).catch(reason => {
        if (!controller.signal.aborted) {
          window.clearInterval(timer)
          setLocked(false)
          setError(failure(reason) + '，请复制未提交意见后返回队列。')
        }
      })
    }, 30_000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [task, mine])
  useEffect(() => {
    if (!chief || !editable) return
    const controller = new AbortController()
    void apiRequest<Member[]>('editor/team', 'GET', undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setTeam(data)
    }).catch(reason => { if (!controller.signal.aborted) setError(failure(reason)) })
    return () => controller.abort()
  }, [chief, editable])

  async function act(action: ReviewAction) {
    if (busy) return
    setBusy(true)
    try {
      await update(task, action, { checks, note, internal, userId: target })
      toast.success(action === 'approve' ? task.status === 'initial' ? '已送交复审' : '复审通过' : '已' + actions[action])
      close()
    } catch (reason) { setError(failure(reason)) }
    finally { setBusy(false) }
  }

  function confirmReview() {
    const action = task.status === 'initial' ? '通过初审' : '通过复审'
    const description = task.status === 'initial' ? '通过后由另一位编辑复审。' : task.mode === 'hold' ? '作者可自行决定发布时间。'
      : task.scheduledAt ? '按作者设定时间发布，已到期的稿件会立即发布。' : '通过后将立即更新公开内容或作品状态。'
    ask({ title: action + '？', action, description }, () => act('approve'))
  }

  return <>
    {confirmation}
    <Button variant="ghost" disabled={busy} onClick={close}><ArrowLeft />返回队列</Button>
    <div data-review-detail="" className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <article data-reveal="block" className="min-w-0 rounded-3xl border bg-card p-5 sm:p-8">
        <p className="text-sm text-primary">{submissionKinds[task.kind]} · 《{task.bookTitle}》 · {task.author}</p>
        <h2 className="mt-3 break-words text-xl font-semibold">{task.title}</h2>
        {task.current && <p className="mt-2 text-sm text-muted-foreground">原题 {task.current.title} · 删除用减号标注，新增用加号标注</p>}
        <div className="mt-5 space-y-3 break-words leading-8">
          {differences ? differences.map((change, index) => change.kind === 'same' ? <p key={index}>{change.text}</p>
            : change.kind === 'added' ? <ins key={index} className="block rounded-lg bg-primary/10 px-2 text-primary no-underline">＋ {change.text}</ins>
              : <del key={index} className="block rounded-lg bg-destructive/10 px-2 text-destructive">− {change.text}</del>)
            : <IllustratedText {...task} />}
          {task.current && <IllustrationChanges previous={task.current.illustrations} next={task.illustrations} />}
          {task.current && !!task.illustrations?.length && <details><summary className="cursor-pointer text-primary">查看完整图文排版</summary><IllustratedText {...task} /></details>}
          {task.pages.map((url, index) => <img key={index} alt={`漫画第 ${index + 1} 页`} loading="lazy" className="mx-auto max-w-full rounded-lg" src={assetUrl(url)} />)}
        </div>
      </article>
      <aside className="min-w-0 space-y-4 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
        <section className="space-y-4 rounded-3xl bg-muted/60 p-5">
          <h2 className="font-semibold">{submissionStates[task.status]}{mine && locked ? ' · 已领取' : ''}</h2>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {mine && <fieldset data-reveal-list="option" className="min-w-0 space-y-3 text-sm" disabled={!locked || busy}>
            <legend className="mb-3 text-muted-foreground">审核清单</legend>
            {reviewChecklist.map((label, index) => <label key={label} className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={checks[index]} onChange={() => setChecks(list => list.map((value, item) => item === index ? !value : value))} />{label}
            </label>)}
            <label className="block space-y-2"><span>给作者的意见</span><Textarea placeholder="退修时请说明修改建议" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} /></label>
            <label className="block space-y-2"><span>内部备注 · 仅编辑可见</span><Textarea value={internal} maxLength={1000} onChange={event => setInternal(event.target.value)} /></label>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!checks.every(Boolean)} onClick={confirmReview}>{task.status === 'initial' ? '通过初审' : '通过复审'}</Button>
              <Button variant="outline" disabled={!note.trim()} onClick={() => void act('return')}>退修</Button>
              <Button variant="ghost" onClick={() => void act('release')}>释放任务</Button>
            </div>
          </fieldset>}
          {chief && editable && <div className="flex gap-2">
            <select className="min-w-0 flex-1 rounded-xl border bg-background px-2 text-sm" aria-label="交接给编辑" value={target} onChange={event => setTarget(event.target.value)}>
              <option value="">选择编辑</option>
              {team.filter(member => member.id !== task.firstReviewer && member.id !== task.ownerId).map(member => <option key={member.id} value={member.id}>{member.name} @{member.handle}</option>)}
            </select>
            <Button variant="outline" disabled={!target || busy} onClick={() => void act('assign')}>分配</Button>
          </div>}
        </section>
        <details className="rounded-3xl border p-5 text-sm" open>
          <summary className="cursor-pointer font-medium">审核记录</summary>
          <ol className="mt-3 space-y-3">{task.events.map((event, index) => <li key={index} className="space-y-1 break-words border-l-2 border-primary/30 pl-3">
            <p>{event.name} · {actions[event.action] ?? event.action}</p>
            <time className="text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</time>
            {event.note && <p className="whitespace-pre-wrap">{event.note}</p>}
            {!!event.checks.length && <p className="text-xs text-muted-foreground">已核对：{event.checks.join('、')}</p>}
            {event.internal && <p className="whitespace-pre-wrap text-muted-foreground">内部 · {event.internal}</p>}
          </li>)}</ol>
        </details>
      </aside>
    </div>
  </>
}
