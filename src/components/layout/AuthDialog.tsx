import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Link, useLocation, useNavigate } from 'react-router'

import { AccountField, EmailFields, NewPasswordFields, accountError, useMailOptions, validateNewPassword } from './AccountFields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { emailError, handleError, handleHint, nameError, normalizeHandle } from '../../../shared/contracts/account-rules.ts'
import { ApiError, apiLogin, apiRegister, authPost, publicRequest, restoreApiSession } from '@/lib/api'
import { useUserService } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'

const targets: Record<string, string> = {
  NAME_TAKEN: 'reg-name', INVALID_NAME: 'reg-name', HANDLE_TAKEN: 'reg-handle', INVALID_HANDLE: 'reg-handle',
  INVALID_CREDENTIALS: 'login-password',
}

function RegistrationIdentity({ problem }: { problem?: { id: string; message: string } }) {
  const [handle, setHandle] = useState('')
  const [status, setStatus] = useState<'checking' | 'free' | 'taken' | 'offline'>('checking')
  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  const invalid = handleError(handle)
  const normalized = normalizeHandle(handle)
  useEffect(() => {
    if (invalid) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const result = await publicRequest<{ available: boolean }>(`auth/check-handle?handle=${encodeURIComponent(normalized)}`, 'GET', controller.signal)
        if (!controller.signal.aborted) setStatus(result.available ? 'free' : 'taken')
      } catch {
        if (!controller.signal.aborted) setStatus('offline')
      }
    }, 350)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [handle, invalid, normalized])
  const hint = invalid ? handleHint : status === 'checking' ? '正在检查账号…' : status === 'offline' ? '将在提交时检查账号' : `@${normalized} 可以使用`
  return (
    <>
      <AccountField id="reg-name" label="昵称" placeholder="2–40 个字符，可重名，以后可以修改" autoComplete="nickname" required
        value={name} onChange={(event) => setName(event.target.value)} onBlur={() => setTouched(true)}
        error={problem?.id === 'reg-name' ? problem.message : touched ? nameError(name) : undefined} />
      <AccountField id="reg-handle" label="登录账号（公开，注册后不可修改）" placeholder="例如 seaside_07" required
        autoComplete="username" autoCapitalize="none" spellCheck={false} value={handle} hint={hint}
        onChange={(event) => { setHandle(event.target.value); setStatus('checking') }}
        error={problem?.id === 'reg-handle' ? problem.message : handle && invalid ? invalid : status === 'taken' ? '账号已被使用，请换一个账号' : undefined} />
    </>
  )
}

export function AuthDialog() {
  const open = useUIStore((state) => state.authOpen)
  const setOpen = useUIStore((state) => state.setAuthOpen)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState('login')
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const [resetLink, setResetLink] = useState<URLSearchParams>()
  const [sent, setSent] = useState(false)
  const [bindEmail, setBindEmail] = useState(false)
  const [factor, setFactor] = useState(false)
  useEffect(() => {
    if (!open || pathname !== '/forgot-password') return
    setTab('reset')
    const values = new URLSearchParams(hash.slice(1))
    if (values.has('email') && values.has('code')) {
      setResetLink(values)
      void navigate(pathname, { replace: true })
    }
  }, [open, pathname, hash, navigate])
  const [problem, setProblem] = useState<{ id: string; message: string }>()
  const options = useMailOptions(open)
  const preview = options?.previewAccounts
  const mail = options?.mailEnabled
  const unavailable = !options || (options.emailRequired && !mail)
  const verifyEmail = mail && (options.emailRequired || bindEmail)
  const reset = tab === 'reset'
  const register = tab === 'register'
  const changeTab = (next: string) => {
    setTab(next)
    setSent(false)
    setBindEmail(false)
    setFactor(false)
    setResetLink(undefined)
    setProblem(undefined)
  }
  const report = (id: string, message: string) => {
    setProblem({ id, message })
    requestAnimationFrame(() => document.getElementById(id)?.focus())
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading || (register && unavailable)) return
    const form = new FormData(event.currentTarget)
    const read = (key: string) => String(form.get(key) ?? '')
    const name = read(register ? 'reg-name' : 'login-name').trim()
    const handle = read('reg-handle')
    const password = read(register ? 'reg-password' : reset ? 'reset-password' : 'login-password')
    const email = reset && resetLink ? resetLink.get('email')! : read('email').trim()
    const code = reset && resetLink ? resetLink.get('code')! : read('code').trim()
    if (register) {
      const invalidName = nameError(name)
      if (invalidName) return report('reg-name', invalidName)
      const invalidHandle = handleError(handle)
      if (invalidHandle) return report('reg-handle', invalidHandle)
    }
    if (register || reset) {
      const invalid = (register || resetLink) && validateNewPassword(form, register ? 'reg' : 'reset')
      if (invalid) return report(invalid.id, invalid.message)
      if (reset || verifyEmail || email) {
        const message = emailError(email)
        if (message) return report(`${tab}-email`, message)
        if (register && !/^\d{6}$/.test(code)) return report(`${tab}-code`, '请输入 6 位邮箱验证码')
      }
    } else {
      if (!name) return report('login-name', '请输入登录账号、昵称或邮箱')
      if (!password) return report('login-password', '请输入密码')
    }
    setProblem(undefined)
    setLoading(true)
    try {
      if (reset) {
        if (!resetLink) {
          await authPost('email-code', { purpose: 'reset', email })
          setSent(true)
          return
        }
        const result = await authPost<{ changed: boolean }>('reset-password', { email, code, newPassword: password })
        if (!result?.changed) throw new Error('未收到密码重置确认')
        changeTab('login')
        if (useUserService.getState().currentUserId) await restoreApiSession().catch(() => toast.error('登录状态未确认，请刷新页面'))
        void navigate('/login', { replace: true })
        toast.success('密码已重置，请用新密码登录')
        return
      }
      const result = register ? await apiRegister({ name, handle, password, invitation: read('invitation').trim(), ...(email ? { email, code } : {}) })
        : await apiLogin(name, password, read('login-factor'), form.has('remember'))
      useUserService.getState().upsertApiUser(result.user)
      setOpen(false)
      changeTab('login')
      if (pathname === '/forgot-password') void navigate('/shelf', { replace: true })
      toast.success(register ? `注册成功，欢迎加入海风团，${result.user.name}` : `欢迎回来，${result.user.name}`)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
      if (code === 'FACTOR_REQUIRED' || code === 'INVALID_FACTOR') {
        setFactor(true)
        return report('login-factor', accountError(error))
      }
      const target = targets[code] ?? (code === 'INVALID_CODE' ? `${tab}-code` : code.includes('EMAIL') ? `${tab}-email` : '')
      const uncertain = register && (error instanceof DOMException || error instanceof TypeError)
      report(target, uncertain ? '未收到注册结果，请先尝试登录，避免重复注册。' : accountError(error))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (loading) return
      setOpen(next)
      if (!next) changeTab('login')
    }}>
      <DialogContent showCloseButton={!loading} className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-5 sm:max-w-[420px] sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-xl">{reset ? '找回密码' : register ? '加入海风团' : '欢迎回到海风团'}</DialogTitle>
          <DialogDescription>
            {reset ? '仅限已验证邮箱，重置后所有设备将退出登录。'
              : preview === 'local' ? (register ? '账号保存在本机，重启后仍可登录。请使用独立密码。' : '本机预览与官网账号独立。首次使用请先注册。')
              : preview === 'temporary' ? '临时调试账号仅在这次预览中有效。请单独注册，使用独立密码。'
              : register ? '注册为读者，作者认证请前往创作中心申请。' : '登录后继续上次的阅读。'}
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={changeTab}>
          {!reset && <TabsList aria-label="账号入口" className="w-full [&_[role=tab]]:flex-1">
            <TabsTrigger disabled={loading} value="login">登录</TabsTrigger>
            <TabsTrigger disabled={loading} value="register">{preview === 'local' ? '注册本机账号' : '注册'}</TabsTrigger>
          </TabsList>}
          <TabsContent value={tab} key={tab} className="mt-2 min-w-0">
            <form onSubmit={submit} onInput={() => setProblem(undefined)} noValidate aria-busy={loading}>
              <fieldset data-reveal-list="option" disabled={loading} className="min-w-0 space-y-3.5">
                {register ? (
                  <>
                    <RegistrationIdentity problem={problem} />
                    <NewPasswordFields prefix="reg" />
                    {mail && !options.emailRequired && (
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" className="size-4 accent-primary" checked={bindEmail} onChange={event => setBindEmail(event.target.checked)} />
                        同时验证邮箱（选填，可用于找回密码）
                      </label>
                    )}
                    {verifyEmail && <EmailFields purpose="register" />}
                    {options && !options.emailRequired && !verifyEmail && <p className="text-xs text-muted-foreground">未绑定邮箱时无法自助找回密码，请妥善保管登录信息。</p>}
                    {options === null && <p role="alert" className="text-sm text-destructive">读取注册设置失败，请检查网络后重新打开登录窗口。</p>}
                    {options && unavailable && <p role="status" className="text-sm text-muted-foreground">暂时无法验证邮箱，注册暂停。已有账号可照常登录。</p>}
                    <details className="text-sm">
                      <summary className="cursor-pointer text-primary">使用邀请码（选填）</summary>
                      <AccountField id="invitation" label="邀请码" autoComplete="off" hint="由已验证邮箱的书友提供，7 天内有效，仅可注册一次。作者资格需另行申请。" />
                    </details>
                  </>
                ) : reset ? (
                  <>
                    {resetLink ? <NewPasswordFields prefix="reset" /> : <>
                      <AccountField id="reset-email" name="email" type="email" label="注册邮箱" autoComplete="email" required onChange={() => setSent(false)} />
                      <p role="status" className="text-sm text-muted-foreground">{sent ? '如邮箱已验证，请查收重置邮件，链接 30 分钟内有效。' : options && !mail ? '邮件服务暂不可用，请通过账号申诉与帮助联系我们。' : '密码重置链接将在 30 分钟后失效。'}</p>
                    </>}
                  </>
                ) : (
                  <>
                    <AccountField id="login-name" label="账号" autoComplete="username" autoCapitalize="none" required placeholder={preview ? '预览账号或昵称' : '登录账号、昵称或邮箱'} />
                    <AccountField id="login-password" label="密码" type="password" required autoComplete="current-password" />
                    {factor && <>
                      <AccountField id="login-factor" label="动态码或一次性恢复码" required autoComplete="one-time-code" spellCheck={false} />
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="remember" />使用动态码后，信任此设备 30 天</label>
                    </>}
                  </>
                )}
                {problem && !['reg-name', 'reg-handle'].includes(problem.id) && <p role="alert" className="text-sm text-destructive">{problem.message}</p>}
                <Button type="submit" className="h-10 w-full" disabled={loading || (register && unavailable) || (reset && !resetLink && (!mail || sent))}>{loading ? '正在提交…' : register ? '注册并登录' : reset ? resetLink ? '重置密码' : '发送重置邮件' : '登录'}</Button>
                {!register && (mail || reset) && <button type="button" className="block w-full text-center text-sm text-primary hover:underline" onClick={() => changeTab(reset ? 'login' : 'reset')}>{reset ? '返回登录' : '忘记密码？'}</button>}
                <Link className="block text-center text-sm text-muted-foreground hover:underline" to="/support" onClick={() => { setOpen(false); changeTab('login') }}>账号申诉与帮助</Link>
              </fieldset>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
