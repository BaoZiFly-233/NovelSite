import { BadgeCheck, Eye, RefreshCw, Send } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useRevalidator } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ProfileImagePicker } from '@/components/common/ProfileImagePicker'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useUIStore } from '@/services/ui.service'
import { Input } from '@/components/ui/input'
import { tiebaFieldError } from '../../shared/contracts/content-rules.ts'
import { Label } from '@/components/ui/label'
import { apiRequest, getApiToken } from '@/lib/api'
import { useCurrentUser } from '@/services/user.service'

const defaults = { badge: true, nickname: true, followedBars: false, profileUrl: true }
type Visibility = typeof defaults

interface Application {
  id: string
  status: 'pending' | 'approved' | 'rejected'
  nickname: string
  followedBars: string
  profileUrl: string | null
  note: string
  visibility: Visibility
}

function VisibilityOptions({ value, onChange, item, disabled }: {
  value: Visibility
  onChange: (next: Visibility) => void
  item?: Application
  disabled: boolean
}) {
  const fields = [
    ['badge', '认证吧友徽章'], ['nickname', '贴吧昵称'], ['followedBars', '关注的贴吧'], ['profileUrl', '贴吧主页链接'],
  ] as const
  return (
    <fieldset className="divide-y border-y text-sm">
      {fields.map(([key, label]) => {
        if (key === 'followedBars' && !item?.followedBars) return null
        if (key === 'profileUrl' && item && !item.profileUrl) return null
        const detail = key !== 'badge' && item?.[key]
        return (
          <label key={key} className="flex min-h-11 items-center justify-between gap-4 py-2">
            <span className="min-w-0">{label}{detail && <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</span>}</span>
            <Switch aria-label={label} disabled={disabled} checked={value[key]} onCheckedChange={(checked) => onChange({ ...value, [key]: checked })} />
          </label>
        )
      })}
    </fieldset>
  )
}

export function ProfileVisibility() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="sm"><Eye />主页公开设置</Button></DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>主页公开设置</DialogTitle>
          <DialogDescription>审核通过后，所有访客都能看到开启的贴吧资料。审核意见始终保密。</DialogDescription>
        </DialogHeader>
        {open && <TiebaVerification onSaved={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

export function TiebaVerification({ onSaved }: { onSaved?: () => void }) {
  const me = useCurrentUser()
  return <VerificationForm key={me?.id ?? 'guest'} onSaved={onSaved} />
}

function VerificationForm({ onSaved }: { onSaved?: () => void }) {
  const { revalidate } = useRevalidator()
  const [visibility, setVisibility] = useState(defaults)
  const [item, setItem] = useState<Application | null>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [proof, setProof] = useState<File | null>(null)
  useEffect(() => {
    let active = true
    const session = getApiToken()
    apiRequest<Application | null>('me/tieba').then((data) => {
      if (!active || session !== getApiToken()) return
      setItem(data)
      setVisibility(data?.visibility ?? defaults)
    })
      .catch(() => { if (active && session === getApiToken()) setError('暂时无法读取认证状态') })
      .finally(() => { if (active && session === getApiToken()) setBusy(false) })
    return () => { active = false }
  }, [revision])

  async function apply(form?: FormData) {
    if (busy) return
    const session = getApiToken()
    setBusy(true)
    setError('')
    try {
      if (form) {
        const message = tiebaFieldError(String(form.get('nickname') ?? ''), '贴吧昵称', 64)
        if (message) throw new Error(message)
        if (!proof) throw new Error('请上传贴吧截图')
        form.set('proof', proof)
        form.set('visibility', JSON.stringify({ ...visibility, followedBars: false }))
      }
      const data = form
        ? await apiRequest<Application>('me/tieba', 'POST', form)
        : await apiRequest<Application>('me/tieba/visibility', 'PATCH', { id: item?.id, visibility })
      if (session !== getApiToken()) return
      if (!data?.id || (form ? data.status !== 'pending' : data.id !== item?.id)) throw new Error('请刷新确认申请状态')
      setItem(data)
      setProof(null)
      setVisibility(data.visibility)
      if (onSaved) {
        void revalidate()
        onSaved()
      }
      toast.success(form ? '资料已提交' : '公开设置已保存')
    } catch (reason) {
      if (session !== getApiToken()) return
      setError(reason instanceof Error ? reason.message : '操作失败，请稍后再试')
    } finally {
      if (session === getApiToken()) setBusy(false)
    }
  }

  return (
    <section className={`max-w-lg space-y-3 text-sm max-md:[&_input]:scroll-my-20 max-md:[&_button]:scroll-my-20 ${onSaved ? '' : 'mt-7 border-t pt-5'}`}>
      {!onSaved && <h2 className="flex items-center gap-2 text-base font-semibold"><BadgeCheck className="size-4 text-primary" />贴吧资料审核</h2>}
      {item === undefined && !error && <p role="status">正在获取认证状态…</p>}
      {item?.status === 'approved' && <p role="status" className="text-primary">贴吧资料已通过审核</p>}
      {item?.status === 'pending' && <p role="status">资料已提交，等待管理员审核。</p>}
      {item?.status === 'rejected' && <p className="break-words text-destructive">退回原因：{item.note}</p>}
      {(item?.status === 'approved' || item?.status === 'pending') && <>
        {!onSaved && <p className="text-muted-foreground">审核通过后，开启的项目对所有主页访客可见。</p>}
        <VisibilityOptions value={visibility} onChange={setVisibility} item={item} disabled={busy} />
        <Button disabled={busy} onClick={() => void apply()}>保存公开设置</Button>
      </>}
      {onSaved && (item === null || item?.status === 'rejected') && (
        <Button onClick={() => { onSaved(); useUIStore.getState().setSettingsTab('profile') }}>前往设置提交贴吧资料</Button>
      )}
      {!onSaved && (item === null || item?.status === 'rejected') && (
        <form key={item?.id} autoComplete="off" className="max-w-lg space-y-3" onSubmit={(event) => { event.preventDefault(); void apply(new FormData(event.currentTarget)) }}>
          <p className="text-muted-foreground">自愿提交，由海风团管理员人工审核。</p>
          <Label htmlFor="tieba-name">贴吧昵称</Label>
          <Input id="tieba-name" name="nickname" required maxLength={64} defaultValue={item?.nickname} />
          <p className="text-muted-foreground">请截取能看清贴吧昵称和本吧关注状态的画面，无关信息可打码。无需公开关注列表。截图仅供管理员审核，审核结束后删除。</p>
          <ProfileImagePicker kind="proof" file={proof} onChange={setProof} disabled={busy} />
          <Label htmlFor="tieba-profile">贴吧个人主页链接（选填）</Label>
          <Input type="url" id="tieba-profile" name="profileUrl" maxLength={2048} defaultValue={item?.profileUrl ?? ''} placeholder="https://tieba.baidu.com/home/main?id=…" />
          <p className="font-medium">主页公开设置</p>
          <p className="text-muted-foreground">审核通过后，开启的项目对所有访客可见。主页链接也可能透露贴吧昵称。</p>
          <VisibilityOptions value={visibility} onChange={setVisibility} disabled={busy} />
          <Button type="submit" disabled={busy}><Send />{item ? '重新提交' : '提交资料'}</Button>
        </form>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {(error || item?.status === 'pending') && <Button variant="outline" disabled={busy} onClick={() => { setBusy(true); setError(''); setRevision(revision + 1) }}><RefreshCw />刷新状态</Button>}
    </section>
  )
}
