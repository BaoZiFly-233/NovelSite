import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useState, type ComponentProps } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { emailError, passwordError, passwordHint } from '../../../shared/contracts/account-rules.ts'
import { ApiError, apiRequest, authPost, publicRequest } from '@/lib/api'

export function useMailOptions(active = true) {
  const [options, setOptions] = useState<{ mailEnabled: boolean; emailRequired: boolean }>()
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    void publicRequest<{ mailEnabled: boolean; emailRequired: boolean }>('auth/options', 'GET', controller.signal)
      .then(result => { if (!controller.signal.aborted) setOptions(result) })
      .catch(() => { if (!controller.signal.aborted) setOptions({ mailEnabled: false, emailRequired: true }) })
    return () => controller.abort()
  }, [active])
  return options
}

export function useMailEnabled() {
  return useMailOptions()?.mailEnabled
}

export function accountError(error: unknown) {
  if (error instanceof TypeError || error instanceof DOMException) return '网络连接异常，请检查网络后重试'
  return error instanceof Error ? error.message : '请求失败，请稍后再试'
}

type FieldProps = ComponentProps<typeof Input> & { id: string; label: string; error?: string; hint?: string }

export function AccountField({ id, label, error, hint, type, ...props }: FieldProps) {
  const [visible, setVisible] = useState(false)
  const secret = type === 'password'
  const toggle = visible ? '隐藏密码' : '显示密码'
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input id={id} name={id} type={secret && visible ? 'text' : type} className={secret ? 'h-10 [&>input]:h-full [&>input]:pr-11' : 'h-10 [&>input]:h-full'}
          aria-invalid={!!error} aria-describedby={error || hint ? `${id}-note` : undefined} {...props} />
        {secret && (
          <Button type="button" variant="ghost" size="icon-sm" className="absolute top-1 right-1" title={toggle}
            aria-label={toggle} aria-pressed={visible} onClick={() => setVisible(!visible)}>
            {visible ? <EyeOff /> : <Eye />}
          </Button>
        )}
      </div>
      {(hint || error) && <p id={`${id}-note`} aria-live="polite" className={error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{error || hint}</p>}
    </div>
  )
}

export function NewPasswordFields({ prefix, error }: { prefix: string; error?: string }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [touched, setTouched] = useState(false)
  return (
    <>
      <AccountField id={`${prefix}-password`} label={prefix === 'reg' ? '密码' : '新密码'} type="password" autoComplete="new-password"
        required hint={passwordHint} value={password} onChange={(event) => setPassword(event.target.value)} onBlur={() => setTouched(true)}
        error={error || (touched ? passwordError(password) : undefined)} />
      <AccountField id={`${prefix}-confirm`} label="确认密码" type="password" autoComplete="new-password" required
        value={confirm} onChange={(event) => setConfirm(event.target.value)}
        error={confirm && confirm !== password ? '两次输入的密码不一致' : undefined} />
    </>
  )
}

export function validateNewPassword(form: FormData, prefix: string) {
  const password = String(form.get(`${prefix}-password`) ?? '')
  const message = passwordError(password)
  if (message) return { id: `${prefix}-password`, message }
  if (password !== form.get(`${prefix}-confirm`)) return { id: `${prefix}-confirm`, message: '两次输入的密码不一致' }
}

type EmailPurpose = 'register' | 'bind'

export function EmailFields({ purpose, initial = '', error }: { purpose: EmailPurpose; initial?: string; error?: string }) {
  const [email, setEmail] = useState(initial)
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState('')
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!seconds) return
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])

  const send = async () => {
    const message = emailError(email)
    if (message) {
      setProblem(message)
      document.getElementById(`${purpose}-email`)?.focus()
      return
    }
    setSending(true)
    setProblem('')
    try {
      const body = { purpose, email: email.trim() }
      const result = purpose === 'bind'
        ? await apiRequest<{ accepted: boolean }>('auth/email-code', 'POST', body)
        : await authPost<{ accepted: boolean }>('email-code', body)
      if (!result?.accepted) throw new Error('未收到发送确认，请稍后重试')
      setSeconds(60)
      document.getElementById(`${purpose}-code`)?.focus()
    } catch (reason) {
      setProblem(accountError(reason))
      if (reason instanceof ApiError && reason.code === 'EMAIL_COOLDOWN') setSeconds(60)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-3">
      <AccountField id={`${purpose}-email`} name="email" type="email" autoComplete="email" autoCapitalize="none" readOnly={sending}
        label="邮箱" value={email} required maxLength={254} error={problem || error}
        onChange={(event) => { setEmail(event.target.value); setProblem(''); setCode('') }} />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <AccountField id={`${purpose}-code`} name="code" label="邮箱验证码" autoComplete="one-time-code" required
              inputMode="numeric" maxLength={6} placeholder="6 位数字" value={code} onChange={(event) => setCode(event.target.value)} />
          </div>
          <Button type="button" variant="outline" className="h-10" onClick={send} disabled={sending || seconds > 0}>
            {sending ? '发送中…' : seconds ? `${seconds} 秒后重发` : '发送验证码'}
          </Button>
        </div>
      {seconds > 0 && !problem && <p role="status" className="text-xs text-muted-foreground">
        请查收验证码。验证码 10 分钟内有效。
      </p>}
    </div>
  )
}
