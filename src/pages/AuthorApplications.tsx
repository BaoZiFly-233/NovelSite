import { useEffect, useState } from 'react'
import { Check, ExternalLink, RefreshCw, Send, Undo2 } from 'lucide-react'
import { toast } from 'sonner'

import { TimeAgo } from '@/components/common/TimeAgo'
import { PageHeading } from '@/components/common/PageHeading'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { authorStatementError } from '@/lib/content-rules'
import { apiMe, apiRequest, getApiToken } from '@/lib/api'
import { useCurrentUser, useUserService } from '@/services/user.service'

interface Application {
  id: string
  statement: string
  createdAt: string
  status: 'pending' | 'rejected' | 'approved'
  note: string
}

type Pending = Pick<Application, 'id' | 'createdAt'> & { name: string; handle: string } & (
  { statement: string } | { nickname: string; followedBars: string; profileUrl: string | null; hasProof: number }
)
const mine = 'me/author-application'

export function AuthorApplication() {
  const me = useCurrentUser()
  return <AuthorApplicationForm key={me?.id ?? 'guest'} />
}

function AuthorApplicationForm() {
  const [application, setApplication] = useState<Application | null>()
  const [statement, setStatement] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    const session = getApiToken()
    apiRequest<Application | null>(mine).then(async (result) => {
      if (!active || session !== getApiToken()) return
      if (result?.status === 'approved' || revision > 0) {
        const user = await apiMe()
        if (!active || session !== getApiToken()) return
        useUserService.getState().upsertApiUser(user)
      }
      setApplication(result)
      if (result?.status === 'rejected') setStatement(result.statement)
    }).catch(() => {
      if (active && session === getApiToken()) setError('暂时无法获取审核状态')
    }).finally(() => { if (active && session === getApiToken()) setBusy(false) })
    return () => { active = false }
  }, [revision])

  async function submit() {
    if (busy || authorStatementError(statement)) return
    const session = getApiToken()
    setBusy(true)
    setError('')
    try {
      const result = await apiRequest<Application>(mine, 'POST', { statement })
      if (session !== getApiToken()) return
      if (result?.status !== 'pending') throw new Error('请刷新确认申请状态')
      setApplication(result)
      toast.success('申请已提交')
    } catch (err) {
      if (session !== getApiToken()) return
      setError(err instanceof Error ? err.message : '提交失败')
    } finally {
      if (session === getApiToken()) setBusy(false)
    }
  }

  const pending = application?.status === 'pending'
  return (
    <section className="mx-auto max-w-3xl space-y-5 px-4 pt-6 sm:px-6">
      <PageHeading title="作者认证" artwork="creator" description={<>欢迎原创与授权转载。请先阅读<a className="text-primary underline" href="/standards" target="_blank" rel="noreferrer">《收录公约》</a>，认证通过后即可提交作品资料。</>} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {application === undefined && !error && <p role="status">正在获取申请状态…</p>}
      {pending && <div className="space-y-2">
        <p role="status" className="font-medium text-primary">已提交，等待管理员审核</p>
        <p className="whitespace-pre-wrap break-words text-sm leading-7">{application.statement}</p>
      </div>}
      {application !== undefined && !pending && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          {application?.status === 'rejected' && <p className="break-words text-sm text-muted-foreground">上次申请已退回：{application.note}</p>}
          <Label htmlFor="author-statement">创作计划或原创试读片段</Label>
          <Textarea id="author-statement" value={statement} onChange={(e) => setStatement(e.target.value)}
            disabled={busy} required minLength={20} maxLength={2000} rows={9} className="min-h-52 leading-7"
            placeholder="想写什么样的故事？可以附上笔名、作品介绍或一小段正文。" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">至少 20 字 · {statement.trim().length} / 2000</span>
            <Button disabled={busy || !!authorStatementError(statement)} type="submit"><Send />{application ? '重新申请' : '提交申请'}</Button>
          </div>
        </form>
      )}
      {(pending || error) && <Button variant="outline" disabled={busy} onClick={() => { setError(''); setBusy(true); setRevision((n) => n + 1) }}><RefreshCw />刷新状态</Button>}
    </section>
  )
}

function ReviewRow({ item, onReviewed }: { item: Pending; onReviewed: () => void }) {
  const [note, setNote] = useState('')
  const tieba = 'nickname' in item
  const queue = tieba ? 'admin/tieba-applications' : 'admin/author-applications'
  const [busy, setBusy] = useState(false)
  async function decide(action: 'approve' | 'reject') {
    if (busy) return
    const session = getApiToken()
    setBusy(true)
    try {
      const result = await apiRequest<{ id: string; status: string }>(queue + '/' + encodeURIComponent(item.id), 'PATCH', { action, note })
      if (session !== getApiToken()) return
      if (result?.id !== item.id || result.status !== (action === 'approve' ? 'approved' : 'rejected')) throw new Error('请刷新确认审核结果')
      toast.success(action === 'approve' ? tieba ? '贴吧资料审核已通过' : '已通过作者认证' : '申请已退回')
      onReviewed()
    } catch (err) {
      if (session !== getApiToken()) return
      toast.error(err instanceof Error ? err.message : '审核失败')
      setBusy(false)
    }
  }
  return (
    <article className="space-y-3 border-b py-5">
      <h3 className="break-words font-semibold">{item.name} <span className="text-xs font-normal text-muted-foreground">@{item.handle} · <TimeAgo date={item.createdAt} /></span></h3>
      {tieba ? <>
        <p className="break-all text-sm">贴吧昵称：{item.nickname}</p>
        {item.hasProof ? <ReviewProof id={item.id} /> : <p className="break-all text-sm">旧申请未附截图{item.followedBars && ` · ${item.followedBars}`}</p>}
        {item.profileUrl && <Button variant="outline" size="sm" asChild><a href={item.profileUrl} target="_blank" rel="noopener noreferrer">贴吧主页<ExternalLink /></a></Button>}
      </> : <p className="whitespace-pre-wrap break-words text-sm leading-7">{item.statement}</p>}
      <Textarea aria-label="审核意见" placeholder="审核意见（退回时必填）" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy || !note.trim()} onClick={() => void decide('reject')}><Undo2 />退回</Button>
        <Button disabled={busy} onClick={() => void decide('approve')}><Check />{tieba ? '通过审核' : '通过认证'}</Button>
      </div>
    </article>
  )
}

function ReviewProof({ id }: { id: string }) {
  const [image, setImage] = useState('')
  const [loading, setLoading] = useState(false)
  async function toggle() {
    if (image) return setImage('')
    const session = getApiToken()
    setLoading(true)
    try {
      const result = await apiRequest<{ image: string }>(`admin/tieba-applications/${encodeURIComponent(id)}/proof`)
      if (session === getApiToken()) setImage(result.image)
    } catch { toast.error('截图无法读取，请刷新审核队列') }
    finally { setLoading(false) }
  }
  return <div className="space-y-2">
    <Button variant="outline" size="sm" disabled={loading} aria-expanded={!!image} onClick={() => void toggle()}>{image ? '收起截图' : loading ? '读取中…' : '查看审核截图'}</Button>
    {image && <div className="max-h-[60dvh] overflow-auto"><img src={image} alt="待审贴吧截图" className="max-w-full" /></div>}
  </div>
}

export function ReviewQueue({ kind }: { kind: 'author' | 'tieba' }) {
  const me = useCurrentUser()
  return <ApplicationQueue key={`${me?.id ?? 'guest'}:${kind}`} kind={kind} />
}

function ApplicationQueue({ kind }: { kind: 'author' | 'tieba' }) {
  const queue = `admin/${kind}-applications`
  const [items, setItems] = useState<Pending[]>()
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    const session = getApiToken()
    apiRequest<Pending[]>(queue).then((data) => { if (active && session === getApiToken()) setItems(data) })
      .catch(() => { if (active && session === getApiToken()) setError(true) })
    return () => { active = false }
  }, [revision, queue])
  const refresh = () => { setError(false); setRevision((n) => n + 1) }
  return (
    <section className="max-w-3xl">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{kind === 'author' ? '待审核作者' : '待审核吧友'}</h2>
        <Button size="sm" variant="ghost" onClick={refresh}><RefreshCw />刷新</Button>
      </div>
      {error ? <p role="alert">暂时无法获取审核队列</p> : !items ? <p role="status">正在加载…</p> : !items.length ? (
        <p className="py-8 text-sm text-muted-foreground">暂无待审核申请</p>
      ) : items.map((item) => <ReviewRow key={item.id} item={item} onReviewed={refresh} />)}
    </section>
  )
}
