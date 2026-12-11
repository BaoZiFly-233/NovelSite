import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { PROMO_SLOTS } from '@/data/promo'
import { cn, formatDate } from '@/lib/utils'
import { useBookService } from '@/services/book.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import type { PromoKind } from '@/types'

const KINDS: { id: PromoKind; label: string }[] = [
  { id: 'book', label: '作品推广' },
  { id: 'activity', label: '站内活动' },
  { id: 'recruit', label: '招募 / 共建' },
  { id: 'notice', label: '公告通知' },
]

/** 站内推广位申请表单（推广页与创作中心共用） */
export function PromoApplyForm() {
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  const requests = useBookService((s) => s.promoRequests)
  const [kind, setKind] = useState<PromoKind>('book')
  const [title, setTitle] = useState('')
  const [slot, setSlot] = useState(PROMO_SLOTS[0]!.id)
  const [dateRange, setDateRange] = useState('')
  const [reason, setReason] = useState('')
  const [contact, setContact] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!me) {
      setAuthOpen(true)
      return
    }
    if (!title.trim() || !reason.trim()) {
      toast.error('请填写推广标题与理由')
      return
    }
    useBookService.getState().submitPromo({
      kind,
      title: title.trim(),
      slot: PROMO_SLOTS.find((s) => s.id === slot)?.name ?? slot,
      dateRange: dateRange.trim() || '尽快',
      reason: reason.trim(),
      contact: contact.trim() || me.name,
    })
    setTitle('')
    setReason('')
    setDateRange('')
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
                {PROMO_SLOTS.map((s) => (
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

        <Button type="submit">提交申请</Button>
        <p className="text-[11px] text-muted-foreground">申请由编辑志愿者人工审核，不收取任何费用。</p>
      </form>

      <div className="rounded-lg border border-border/70 bg-card p-5">
        <h3 className="text-base font-bold">我的申请</h3>
        <div className="mt-3 space-y-2.5">
          {requests.map((r) => (
            <div key={r.id} className="rounded-lg border border-border/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-medium">{r.title}</p>
                <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px]', r.status === 'approved' ? 'bg-primary/10 text-primary' : 'bg-primary/10 text-primary')}>
                  {r.status === 'approved' ? '已通过' : '待审核'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {r.slot} · {r.dateRange} · {formatDate(r.createdAt)}
              </p>
            </div>
          ))}
          {requests.length === 0 && <p className="py-8 text-center text-xs text-muted-foreground">还没有提交过申请</p>}
        </div>
      </div>
    </div>
  )
}
