import { useState } from 'react'
import { toast } from 'sonner'

import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { apiLogin, apiRegister, type ApiAuthResult } from '@/lib/api'
import { levelOf } from '@/services/level.service'
import { ROLE_LABEL, useUserService } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'

const DEMO_ACCOUNTS = [
  { id: 'u_me', handle: 'banzhan' },
  { id: 'u_a1', handle: 'qingya' },
  { id: 'u_e2', handle: 'nanshan' },
] as const

/** 登录 / 注册弹窗：真实调用后端 /auth/login 与 /auth/register。 */
export function AuthDialog() {
  const open = useUIStore((s) => s.authOpen)
  const setOpen = useUIStore((s) => s.setAuthOpen)
  const users = useUserService((s) => s.users)
  const upsertApiUser = useUserService((s) => s.upsertApiUser)
  const [tab, setTab] = useState('login')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const apply = (result: ApiAuthResult) => {
    upsertApiUser(result.user)
    setOpen(false)
    setName('')
    setPassword('')
    toast.success(`欢迎回来，${result.user.name}`)
  }

  const doLogin = async (loginName = name, pwd = password) => {
    if (!loginName.trim() || !pwd) {
      toast.error('请输入账号和密码')
      return
    }
    setLoading(true)
    try {
      apply(await apiLogin(loginName.trim(), pwd))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '登录失败')
    } finally {
      setLoading(false)
    }
  }

  const doRegister = async () => {
    if (name.trim().length < 2) {
      toast.error('昵称至少 2 个字')
      return
    }
    if (password.length < 6) {
      toast.error('密码至少 6 位')
      return
    }
    setLoading(true)
    try {
      apply(await apiRegister({ name: name.trim(), password }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '注册失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle className="text-xl">欢迎来到据点</DialogTitle>
          <DialogDescription>登录后可以发段评、写书评、上传封面与头像，并同步到后端账号。</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab} className="mt-2">
          <TabsList className="w-full">
            <TabsTrigger value="login">登录</TabsTrigger>
            <TabsTrigger value="register">注册</TabsTrigger>
          </TabsList>

          <TabsContent value="login" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="login-name">账号</Label>
              <Input
                id="login-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="昵称 / handle / 邮箱"
                autoComplete="username"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="login-password">密码</Label>
              <Input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 6 位"
                autoComplete="current-password"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doLogin()
                }}
              />
            </div>
            <Button className="w-full" onClick={() => void doLogin()} disabled={loading}>
              {loading ? '登录中…' : '登录'}
            </Button>

            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">演示账号（密码均为 demo1234）</p>
              <div className="space-y-1.5">
                {DEMO_ACCOUNTS.map(({ id, handle }) => {
                  const u = users[id]
                  if (!u) return null
                  return (
                    <button
                      key={id}
                      disabled={loading}
                      onClick={() => void doLogin(handle, 'demo1234')}
                      className="flex w-full items-center gap-3 rounded-lg border border-border/70 px-3 py-2 text-left transition-colors hover:bg-muted disabled:opacity-60"
                    >
                      <UserAvatar user={u} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{u.name}</p>
                        <p className="text-[11px] text-muted-foreground">{ROLE_LABEL[u.role]}</p>
                      </div>
                      <LevelBadge level={levelOf(u.exp).level} size="sm" />
                    </button>
                  )
                })}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="register" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reg-name">昵称</Label>
              <Input id="reg-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="给自己起个名字" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reg-password">密码</Label>
              <Input
                id="reg-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 6 位"
                autoComplete="new-password"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doRegister()
                }}
              />
            </div>
            <Button className="w-full" onClick={() => void doRegister()} disabled={loading}>
              {loading ? '注册中…' : '注册并登录'}
            </Button>
            <p className="text-center text-[11px] text-muted-foreground">账号会保存到后端，密码使用 scrypt 加盐存储</p>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
