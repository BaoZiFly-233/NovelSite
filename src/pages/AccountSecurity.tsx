import { KeyRound, MailCheck, ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { AccountField, EmailFields, NewPasswordFields, accountError, useMailEnabled, validateNewPassword } from '@/components/layout/AccountFields'
import { Button } from '@/components/ui/button'
import { apiRequest } from '@/lib/api'
import { useUserService } from '@/services/user.service'
import type { User } from '@/types'
import { SecurityDevices } from './SecurityDevices'
import { ClosureForm } from './AccountClosure'

export function AccountSecurity({ user }: { user: User }) {
  const mail = useMailEnabled()
  const [mode, setMode] = useState<'password' | 'email' | null>(null)
  const [working, setWorking] = useState(false)
  const [factor, setFactor] = useState(false)
  const [problem, setProblem] = useState('')
  const [invitation, setInvitation] = useState<{ code: string; expiresAt: number }>()
  async function invite() {
    setWorking(true)
    try {
      setInvitation(await apiRequest('auth/invitations', 'POST'))
    } catch (error) { toast.error(accountError(error)) } finally { setWorking(false) }
  }
  const close = () => {
    setMode(null)
    setProblem('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (working || !mode) return
    const form = new FormData(event.currentTarget)
    const password = form.get('current-password')
    if (mode === 'password') {
      const invalid = validateNewPassword(form, 'change')
      if (invalid) {
        setProblem(invalid.message)
        document.getElementById(invalid.id)?.focus()
        return
      }
    }
    setProblem('')
    setWorking(true)
    try {
      if (mode === 'password') {
        const result = await apiRequest<{ changed: boolean }>('auth/change-password', 'POST', { oldPassword: password, newPassword: form.get('change-password'), factorCode: form.get('security-code') })
        if (!result?.changed) throw new Error('未收到密码修改确认')
        toast.success('密码已更新，其他设备已退出登录')
      } else {
        const result = await apiRequest<User>('auth/bind-email', 'POST', { email: form.get('email'), code: form.get('code'), password, factorCode: form.get('security-code') })
        if (result?.id !== user.id || !result.emailVerified) throw new Error('未收到邮箱验证确认')
        useUserService.getState().upsertApiUser(result)
        toast.success('邮箱已验证')
      }
      close()
    } catch (error) {
      setProblem(accountError(error))
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="mt-7 max-w-3xl space-y-4 border-t pt-5">
      <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 text-primary" />账号安全</h2>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="break-all font-medium">@{user.handle}</p>
          <p className="text-muted-foreground">固定登录账号，修改昵称后仍可使用</p>
        </div>
        {!mode && <Button variant="outline" onClick={() => setMode('password')}><KeyRound />修改密码</Button>}
      </div>
      {(mail || user.email) && <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 break-all text-sm">{user.email ? `${user.email} · ${user.emailVerified ? '已验证' : '未验证'}` : '暂未绑定邮箱'}</p>
        {mail && !mode && <Button variant="outline" onClick={() => setMode('email')}><MailCheck />{user.emailVerified ? '更换邮箱' : '验证邮箱'}</Button>}
      </div>}
      {user.emailVerified && !mode && <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div>邀请书友 · 7 天内有效，仅可使用一次
          {invitation && <p className="mt-1 select-all font-mono text-primary">{invitation.code}</p>}
        </div>
        <Button variant="outline" disabled={working} onClick={invite}>生成邀请码</Button>
      </div>}
      {mode && <form onSubmit={submit} onInput={() => setProblem('')} className="max-w-sm">
        <fieldset disabled={working} className="min-w-0 space-y-3">
          <input hidden autoComplete="username" value={user.handle} readOnly />
          <AccountField id="current-password" type="password" autoComplete="current-password" label="当前密码" required />
          {mode === 'email' ? <EmailFields purpose="bind" initial={user.email ?? ''} /> : <>
            <NewPasswordFields prefix="change" />
            <p className="text-xs text-muted-foreground">修改成功后，其他设备将退出登录。</p>
          </>}
          {factor && <AccountField id="security-code" label="动态码或一次性恢复码" autoComplete="one-time-code" required />}
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={working}>{working ? '正在保存…' : mode === 'password' ? '确认修改密码' : '确认绑定邮箱'}</Button>
            <Button type="button" variant="ghost" onClick={close}>取消</Button>
          </div>
        </fieldset>
      </form>}
      {!mode && <SecurityDevices onChange={setFactor} />}
      {!mode && user.role !== 'admin' && <ClosureForm factor={factor} />}
    </section>
  )
}
