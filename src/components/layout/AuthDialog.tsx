import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { AccountField, EmailFields, NewPasswordFields, accountError, useMailEnabled, validateNewPassword } from './AccountFields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { emailError, handleError, handleHint, nameError, normalizeHandle } from '@/lib/account-rules'
import { ApiError, apiLogin, apiRegister, authPost, publicRequest } from '@/lib/api'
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
      <AccountField id="reg-name" label="昵称" placeholder="2–24 个字符，以后可以修改" autoComplete="nickname" required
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
  const [problem, setProblem] = useState<{ id: string; message: string }>()
  const mail = useMailEnabled(open)
  const reset = tab === 'reset'
  const register = tab === 'register'
  const changeTab = (next: string) => {
    setTab(next)
    setProblem(undefined)
  }
  const report = (id: string, message: string) => {
    setProblem({ id, message })
    requestAnimationFrame(() => document.getElementById(id)?.focus())
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return
    const form = new FormData(event.currentTarget)
    const read = (key: string) => String(form.get(key) ?? '')
    const name = read(register ? 'reg-name' : 'login-name').trim()
    const handle = read('reg-handle')
    const password = read(register ? 'reg-password' : reset ? 'reset-password' : 'login-password')
    const email = read('email').trim()
    const code = read('code').trim()
    if (register) {
      const invalidName = nameError(name)
      if (invalidName) return report('reg-name', invalidName)
      const invalidHandle = handleError(handle)
      if (invalidHandle) return report('reg-handle', invalidHandle)
    }
    if (register || reset) {
      const invalid = validateNewPassword(form, register ? 'reg' : 'reset')
      if (invalid) return report(invalid.id, invalid.message)
      if (reset || email) {
        const message = emailError(email)
        if (message) return report(`${tab}-email`, message)
        if (!/^\d{6}$/.test(code)) return report(`${tab}-code`, '请输入 6 位邮箱验证码')
      }
    } else {
      if (!name) return report('login-name', '请输入登录账号、昵称或邮箱')
      if (!password) return report('login-password', '请输入密码')
    }
    setProblem(undefined)
    setLoading(true)
    try {
      if (reset) {
        const result = await authPost<{ changed: boolean }>('reset-password', { email, code, newPassword: password })
        if (!result?.changed) throw new Error('未收到密码重置确认')
        changeTab('login')
        toast.success('密码已重置，请用新密码登录')
        return
      }
      const result = register ? await apiRegister({ name, handle, password, ...(email ? { email, code } : {}) }) : await apiLogin(name, password)
      useUserService.getState().upsertApiUser(result.user)
      setOpen(false)
      changeTab('login')
      toast.success(register ? `注册成功，欢迎加入海风团，${result.user.name}` : `欢迎回来，${result.user.name}`)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : ''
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
          <DialogDescription>{reset ? '仅限已验证邮箱，重置后所有设备将退出登录。' : register ? '注册为读者，作者认证请前往创作中心申请。' : '登录后继续上次的阅读。'}</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={changeTab}>
          {!reset && <TabsList className="w-full">
            <TabsTrigger disabled={loading} value="login">登录</TabsTrigger>
            <TabsTrigger disabled={loading} value="register">注册</TabsTrigger>
          </TabsList>}
          <TabsContent value={tab} key={tab} className="mt-2 min-w-0">
            <form onSubmit={submit} onInput={() => setProblem(undefined)} noValidate aria-busy={loading}>
              <fieldset disabled={loading} className="min-w-0 space-y-3.5">
                {register ? (
                  <>
                    <RegistrationIdentity problem={problem} />
                    <NewPasswordFields prefix="reg" />
                    {mail && <EmailFields purpose="register" />}
                  </>
                ) : reset ? (
                  <>
                    <EmailFields purpose="reset" />
                    <NewPasswordFields prefix="reset" />
                  </>
                ) : (
                  <>
                    <AccountField id="login-name" label="账号" autoComplete="username" autoCapitalize="none" required placeholder="登录账号、昵称或邮箱" />
                    <AccountField id="login-password" label="密码" type="password" required autoComplete="current-password" />
                  </>
                )}
                {problem && !['reg-name', 'reg-handle'].includes(problem.id) && <p role="alert" className="text-sm text-destructive">{problem.message}</p>}
                <Button type="submit" className="h-10 w-full" disabled={loading}>{loading ? '正在提交…' : register ? '注册并登录' : reset ? '重置密码' : '登录'}</Button>
                {!register && (mail || reset) && <button type="button" className="block w-full text-center text-sm text-primary hover:underline" onClick={() => changeTab(reset ? 'login' : 'reset')}>{reset ? '返回登录' : '忘记密码？'}</button>}
              </fieldset>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
