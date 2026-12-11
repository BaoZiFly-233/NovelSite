import { useState } from 'react'
import { toast } from 'sonner'

import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { levelOf } from '@/services/level.service'
import { ROLE_LABEL, useUserService } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'

const DEMO_ACCOUNTS = ['u_me', 'u_a1', 'u_e2']

/** 登录 / 注册弹窗（演示：本地切换账号） */
export function AuthDialog() {
  const open = useUIStore((s) => s.authOpen)
  const setOpen = useUIStore((s) => s.setAuthOpen)
  const users = useUserService((s) => s.users)
  const login = useUserService((s) => s.login)
  const loginByName = useUserService((s) => s.loginByName)
  const register = useUserService((s) => s.register)
  const [name, setName] = useState('')

  const quickLogin = (id: string) => {
    login(id)
    setOpen(false)
    toast.success(`欢迎回来，${users[id]?.name ?? ''}`)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="text-xl">欢迎来到据点</DialogTitle>
          <DialogDescription>一个用爱发电的小说站。登录后可以发段评、写书评、攒经验升级。</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="login" className="mt-2">
          <TabsList className="w-full">
            <TabsTrigger value="login">登录</TabsTrigger>
            <TabsTrigger value="register">注册</TabsTrigger>
          </TabsList>
          <TabsContent value="login" className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="login-name">昵称</Label>
              <div className="flex gap-2">
                <Input
                  id="login-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="输入已有账号的昵称"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && name.trim()) {
                      if (loginByName(name)) {
                        setOpen(false)
                        toast.success('登录成功')
                      } else {
                        toast.error('没有这个账号，试试下面的演示账号')
                      }
                    }
                  }}
                />
                <Button
                  onClick={() => {
                    if (loginByName(name)) {
                      setOpen(false)
                      toast.success('登录成功')
                    } else {
                      toast.error('没有这个账号，试试下面的演示账号')
                    }
                  }}
                >
                  登录
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">演示账号（一键登录）</p>
              <div className="space-y-1.5">
                {DEMO_ACCOUNTS.map((id) => {
                  const u = users[id]
                  if (!u) return null
                  return (
                    <button
                      key={id}
                      onClick={() => quickLogin(id)}
                      className="flex w-full items-center gap-3 rounded-lg border border-border/70 px-3 py-2 text-left transition-colors hover:bg-muted"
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
            <Button
              className="w-full"
              onClick={() => {
                if (!name.trim()) {
                  toast.error('先起个名字吧')
                  return
                }
                const u = register(name)
                setOpen(false)
                setName('')
                toast.success(`欢迎你，${u.name}`, { description: '从 LV0 开始，慢慢升级' })
              }}
            >
              注册并登录
            </Button>
            <p className="text-center text-[11px] text-muted-foreground">演示环境：账号只保存在你的浏览器里</p>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
