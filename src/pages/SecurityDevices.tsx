import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AccountField, accountError } from '@/components/layout/AccountFields'
import { apiRequest } from '@/lib/api'
import type { FactorResult, SecurityInfo, SessionInfo } from '../../shared/contracts/security'

export function SecurityDevices({ onChange }: { onChange: (enabled: boolean) => void }) {
  const [info, setInfo] = useState<SecurityInfo>()
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [setup, setSetup] = useState<FactorResult['setup']>()
  const [codes, setCodes] = useState<string[]>()
  const [qr, setQr] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [mode, setMode] = useState<'start' | 'enable' | 'disable' | 'replace'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void Promise.all([apiRequest<SecurityInfo>('auth/factor', 'GET', undefined, controller.signal),
      apiRequest<SessionInfo[]>('auth/sessions', 'GET', undefined, controller.signal)]).then(([security, devices]) => {
      if (!controller.signal.aborted) { setInfo(security); setSessions(devices); onChange(security.enabled) }
    }).catch(reason => { if (!controller.signal.aborted) setError(accountError(reason)) })
    return () => controller.abort()
  }, [refresh, onChange])

  function close() {
    setSetup(undefined)
    setQr('')
    setCodes(undefined)
    setMode(undefined)
    setError('')
  }

  async function execute(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action(); setRefresh(value => value + 1) }
    catch (reason) { setError(accountError(reason)) }
    finally { setBusy(false) }
  }

  function configure(form: HTMLFormElement) {
    const values = new FormData(form)
    void execute(async () => {
      const result = await apiRequest<FactorResult>('auth/factor', 'POST', { action: mode, password: values.get('factor-password'), code: values.get('factor-code') })
      if (result.setup) {
        setSetup(result.setup)
        setMode('enable')
        const { default: QRCode } = await import('qrcode')
        setQr(await QRCode.toDataURL(result.setup.uri, { width: 200, margin: 2 }))
      } else {
        form.reset()
        close()
        setCodes(result.codes)
      }
    })
  }
  const revoke = (path: string, method = 'DELETE') => void execute(async () => { await apiRequest('auth/' + path, method) })
  return <div className="space-y-4 text-sm">
    <div className="space-y-3 rounded-2xl bg-muted/50 p-4">
      <h3 className="font-semibold">两步验证 · {info ? info.enabled ? '已开启' : '未开启' : '读取中'}</h3>
      {info && !info.available && <p className="text-muted-foreground">本站暂未配置验证器服务。</p>}
      {info?.enabled && <p>剩余 {info.remaining} 个一次性恢复码。</p>}
      {info && !mode && !codes && <div className="flex flex-wrap gap-2">
        {info.enabled ? <><Button variant="outline" onClick={() => setMode('replace')}>更换恢复码</Button><Button variant="ghost" onClick={() => setMode('disable')}>关闭两步验证</Button></>
          : info.available && <Button variant="outline" onClick={() => setMode('start')}>绑定验证器</Button>}
      </div>}
      {mode && <form onSubmit={event => { event.preventDefault(); configure(event.currentTarget) }}>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <AccountField label="请输入当前密码" type="password" id="factor-password" required autoComplete="current-password" />
          {setup && <div className="space-y-2"><p>请在 10 分钟内用验证器扫码，或手动输入下方密钥。</p>
            {qr && <img alt="验证器绑定二维码" src={qr} width={200} height={200} />}
            <code className="block select-all break-all">{setup.secret}</code></div>}
          {mode !== 'start' && <AccountField id="factor-code" required label={mode === 'enable' ? '六位动态码' : '动态码或一次性恢复码'} autoComplete="one-time-code" />}
          <p className="text-xs text-muted-foreground">变更两步验证后，其他设备将退出登录，已有信任和旧恢复码失效。</p>
          <div className="flex flex-wrap gap-2"><Button type="submit">{{ start: '生成二维码', enable: '确认启用', disable: '确认关闭', replace: '生成新恢复码' }[mode]}</Button>
          <Button type="button" variant="ghost" onClick={close}>取消</Button></div>
        </fieldset>
      </form>}
      {codes && <div className="space-y-3"><p>请立即保存恢复码。关闭后无法再次查看，每个只能用一次。</p>
        <pre className="select-all whitespace-pre-wrap break-all text-xs">{codes.join('\n')}</pre>
        <Button onClick={close}>已妥善保存</Button></div>}
    </div>
    <details><summary className="cursor-pointer font-medium">登录设备 · {sessions.length}</summary>
      <p className="my-2 text-xs text-muted-foreground">下线设备后，所有设备下次登录都需重新验证。</p>
      {sessions.map(item => <div key={item.id} className="flex items-center gap-3 border-b py-3">
        <div className="min-w-0 flex-1"><p className="break-words">{item.userAgent || '未知设备'}</p>
          <p className="text-xs text-muted-foreground">{item.ip} · {new Date(item.lastUsedAt).toLocaleString()}</p></div>
        {item.current ? <span>当前设备</span> : <Button size="sm" variant="outline" disabled={busy} onClick={() => revoke('sessions/' + item.id)}>下线</Button>}
      </div>)}
      {sessions.length > 1 && <Button className="mt-3" variant="outline" disabled={busy} onClick={() => revoke('sessions/revoke-all','POST')}>退出其他设备</Button>}
    </details>
    {!!info?.trusted.length && <details><summary className="cursor-pointer font-medium">可信设备 · {info.trusted.length}</summary>
      {info.trusted.map(item => <div key={item.id} className="flex items-center gap-3 py-2"><div className="min-w-0 flex-1 break-words">{item.agent || '未知设备'} · {new Date(item.expiresAt).toLocaleDateString()} 到期</div>
        <Button size="sm" disabled={busy} variant="outline" onClick={() => revoke('trusted/' + item.id)}>取消信任</Button></div>)}
    </details>}
    {error && <p role="alert" className="text-destructive">{error} <Button size="sm" variant="ghost" onClick={() => { setError(''); setRefresh(value => value + 1) }}>刷新状态</Button></p>}
  </div>
}
