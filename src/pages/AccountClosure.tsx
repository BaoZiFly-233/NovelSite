import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useConfirmation } from '@/components/ui/use-confirmation'
import { AccountField, accountError } from '@/components/layout/AccountFields'
import { apiRequest } from '@/lib/api'
import type { ClosureQueueItem, ClosureRequest } from '../../shared/contracts/security'

const actions = { keep: '匿名保留公开作品', unlist: '下架公开作品' }

export function ClosureForm({ factor }: { factor: boolean }) {
  const [request, setRequest] = useState<ClosureRequest | null>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const operation = new AbortController()
    void apiRequest<ClosureRequest | null>('auth/closure','GET',undefined,operation.signal).then(value => {
      if (!operation.signal.aborted) { setRequest(value); setError('') }
    }).catch(reason => { if (!operation.signal.aborted) setError(accountError(reason)) })
    return () => operation.abort()
  }, [open])
  async function send(form?: HTMLFormElement) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = form ? await apiRequest<ClosureRequest>('auth/closure','POST',Object.fromEntries(new FormData(form)))
        : await apiRequest<ClosureRequest>('auth/closure/' + request!.id,'DELETE')
      setRequest(result)
    } catch (reason) { setError(accountError(reason)) }
    finally { setBusy(false) }
  }
  return <details className="text-sm" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">申请注销账号</summary>
    {error && <p role="alert" className="my-2 text-destructive">{error}</p>}
    {open && request !== undefined && (request?.status === 'pending' ? <div className="mt-3 space-y-2">
      <p>等待管理员审核 · {actions[request.works]}</p>
      <Button disabled={busy} variant="outline" onClick={() => void send()}>撤回注销申请</Button>
    </div> : <form className="mt-3 max-w-sm space-y-3" onSubmit={event => { event.preventDefault(); void send(event.currentTarget) }}>
      {request?.status === 'rejected' && <p>退回原因：{request.note}</p>}
      {request?.status === 'withdrawn' && <p>上次申请已撤回。</p>}
      <p className="leading-6 text-muted-foreground">请先备份作品。通过后将永久关闭登录、清除个人资料并停止排期，历史互动、稿件和审核记录保留。审核前可以撤回。</p>
      <label className="grid gap-2">作品处理方式<select className="h-10 rounded-xl border bg-background px-2" name="works" required defaultValue="">
        <option value="">请选择</option><option value="keep">{actions.keep}</option><option value="unlist">{actions.unlist}</option></select></label>
      <AccountField type="password" autoComplete="current-password" id="password" label="确认当前密码" required />
      {factor && <AccountField autoComplete="one-time-code" id="factorCode" label="动态码或一次性恢复码" required />}
      <Button type="submit" variant="destructive" disabled={busy}>提交注销申请</Button>
    </form>)}
  </details>
}

export function ClosureQueue() {
  const [items, setItems] = useState<ClosureQueueItem[]>()
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const { ask, confirmation } = useConfirmation()
  useEffect(() => {
    const request = new AbortController()
    void apiRequest<ClosureQueueItem[]>('admin/closures','GET',undefined,request.signal).then(value => {
      if (!request.signal.aborted) { setItems(value); setError('') }
    }).catch(reason => { if (!request.signal.aborted) setError(accountError(reason)) })
    return () => request.abort()
  }, [reload])
  async function review(item: ClosureQueueItem, action: string, note: string) {
    if (busy) return
    setBusy(true)
    try { await apiRequest('admin/closures/' + item.id,'PATCH',{ action,note }); setReload(value => value + 1) }
    catch (reason) { setError(accountError(reason)) }
    finally { setBusy(false) }
  }
  return <section className="space-y-3">{confirmation}
    <div className="flex items-center gap-2"><h2 className="font-semibold">待审核注销申请</h2><Button disabled={busy} variant="ghost" onClick={() => setReload(value => value+1)}>刷新</Button></div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {items?.length === 0 && <p>暂无待审核的申请</p>}
    {items?.map(item => <form key={item.id} onSubmit={event => { event.preventDefault(); void review(item,'reject',String(new FormData(event.currentTarget).get('note'))) }} className="space-y-3 rounded-2xl border p-4">
      <h3>{item.name} · @{item.handle}</h3><p className="text-sm">{new Date(item.createdAt).toLocaleString()} · {item.books} 部公开作品 · {actions[item.works]}</p>
      <Textarea name="note" maxLength={500} required placeholder="退回时请说明原因" aria-label="退回原因" />
      <div className="flex gap-2"><Button type="submit" variant="outline" disabled={busy}>退回</Button>
        <Button type="button" disabled={busy} variant="destructive" onClick={() => ask({title:'永久注销账号？',description: item.name + ' 将无法再登录，并按本人选择' + actions[item.works] + '。此操作不可撤销。',action:'确认注销',destructive:true},() => void review(item,'approve',''))}>通过并注销</Button></div>
    </form>)}
  </section>
}
