import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { apiRequest, getApiToken, publicRequest } from '@/lib/api'
import { cn, formatDate } from '@/lib/utils'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import type { PromoKind, PromoRequest } from '@/types'

const KINDS: { id: PromoKind; label: string }[] = [
  { id: 'book', label: '作品推广' },
  { id: 'activity', label: '站内活动' },
  { id: 'notice', label: '公告通知' },
]

/** 站内推广位申请表单（推广页与创作中心共用） */
export function PromoApplyForm() {
  const me = useCurrentUser()
  return <ApplicationForm key={me?.id} />
}

function ApplicationForm() {
  const me = useCurrentUser()
  const userId = me?.id
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  const [requests, setRequests] = useState<PromoRequest[]>([])
  const [slots, setSlots] = useState<{ id: string; name: string; position: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState(false)
  const [kind, setKind] = useState<PromoKind>('book')
  const [title, setTitle] = useState('')
  const [slot, setSlot] = useState('')
  const [dateRange, setDateRange] = useState('')
  const [reason, setReason] = useState('')
  const [contact, setContact] = useState('')

  useEffect(() => {
    let active = true
    const session = getApiToken()
    Promise.all([
      publicRequest<typeof slots>('promo-slots'),
      userId ? apiRequest<PromoRequest[]>('me/promo-requests') : [],
    ]).then(([available, mine]) => {
      if (!active || session !== getApiToken()) return
      setSlots(available)
      setSlot((current) => available.some((item) => item.id === current) ? current : available[0]?.id ?? '')
      setRequests(mine)
    }).catch(() => { if (active && session === getApiToken()) setFailed(true) })
    return () => { active = false }
  }, [userId, revision])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const session = getApiToken()
    if (busy) return
    if (!me) {
      setAuthOpen(true)
      return
    }
    if (!title.trim() || !reason.trim()) {
      toast.error('请填写推广标题与理由')
      return
    }
    setBusy(true)
    try {
      const result = await apiRequest<Pick<PromoRequest, 'id' | 'status'>>('promo-requests', 'POST', {
        kind, title: title.trim(), slot, dateRange: dateRange.trim() || '尽快', reason: reason.trim(), contact: contact.trim() || me.name,
      })
      if (session !== getApiToken()) return
      if (!result?.id || result.status !== 'pending') throw new Error('未收到推广申请确认')
      toast.success('推广位申请已提交')
      setTitle('')
      setReason('')
      setDateRange('')
      setFailed(false)
      setRevision((value) => value + 1)
    } catch (error) {
      if (session !== getApiToken()) return
      toast.error(error instanceof Error ? error.message : '申请失败，请重试')
    } finally { if (session === getApiToken()) setBusy(false) }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <form onSubmit={submit} className="space-y-4 rounded-lg border border-border/70 bg-card p-5">
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs transition-colors',
                kind === k.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted',
              )}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="promo-title">推广标题</Label>
            <Input id="promo-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：《青崖白鹿》新章上线" maxLength={40} />
          </div>
          <div className="space-y-1.5">
            <Label>申请位置</Label>
            <Select value={slot} onValueChange={setSlot}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {slots.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {s.position}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="promo-date">期望时间</Label>
            <Input id="promo-date" value={dateRange} onChange={(e) => setDateRange(e.target.value)} placeholder="如：5 月 1 日 – 5 月 7 日" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="promo-contact">联系方式</Label>
            <Input id="promo-contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="站内昵称 / 邮箱" />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="promo-reason">推广理由</Label>
          <Textarea id="promo-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={4} placeholder="介绍一下作品或活动，以及为什么值得被推荐" maxLength={500} />
        </div>

        <Button type="submit" disabled={busy || !slot}>{busy ? '提交中…' : '提交申请'}</Button>
        <p className="text-xs text-muted-foreground">{!slot ? '暂无可申请的推广位' : '申请由管理员审核，不收取任何费用。'}</p>
      </form>

      <div className="rounded-lg border border-border/70 bg-card p-5">
        <h3 className="text-base font-bold">我的申请</h3>
        {failed && <Button variant="outline" onClick={() => { setFailed(false); setRevision((value) => value + 1) }}>加载失败，重试</Button>}
        <div className="mt-3 space-y-2.5">
          {requests.map((r) => (
            <div key={r.id} className="rounded-lg border border-border/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-medium">{r.title}</p>
                <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px]', r.status === 'approved' ? 'bg-primary/10 text-primary' : 'bg-primary/10 text-primary')}>
                  {{ approved: '已通过', cancelled: '已撤回', rejected: '已退回', pending: '待审核' }[r.status]}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {slots.find((item) => item.id === r.slot)?.name ?? r.slot} · {r.dateRange} · {formatDate(r.createdAt)}
              </p>
              {r.reviewNote && <p className="mt-2 text-xs">{r.reviewNote}</p>}
            </div>
          ))}
          {requests.length === 0 && <p className="py-8 text-center text-xs text-muted-foreground">还没有提交过申请</p>}
        </div>
      </div>
    </div>
  )
}
