import { ChevronRight, Library, LogOut, PenLine, Settings, Shield, User } from 'lucide-react'
import { useRef } from 'react'
import { useRouteNavigate } from '@/lib/route-motion'
import { RouteLink } from '@/lib/RouteLink'
import { toast } from 'sonner'

import { UserAvatar } from '@/components/common/UserAvatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { apiLogout } from '@/lib/api'
import { useUIStore } from '@/services/ui.service'
import { ROLE_LABEL, useCurrentUser } from '@/services/user.service'

export function UserMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useRouteNavigate()
  const openingSettings = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const user = useCurrentUser()
  if (!user) return null

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button ref={trigger} type="button" className="breeze-tool breeze-account" aria-label="账号菜单" title="账号菜单">
          <UserAvatar user={user} size="sm" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label="账号操作" align="end" sideOffset={10} collisionPadding={12} className="account-menu w-[min(310px,calc(100vw-24px))]" onCloseAutoFocus={event => {
        event.preventDefault()
        if (!openingSettings.current && (document.activeElement === document.body || document.activeElement?.closest('.account-menu'))) {
          trigger.current?.focus({ preventScroll: true })
        }
        openingSettings.current = false
      }}>
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="account-heading flex items-center gap-3 p-4">
            <UserAvatar user={user} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-base font-semibold">{user.name}</p>
              <p className="mt-1 truncate text-xs font-medium text-primary">{ROLE_LABEL[user.role]}</p>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <RouteLink to={`/u/${user.id}`}><User className="size-4" />个人主页</RouteLink>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <RouteLink to="/shelf"><Library className="size-4" />我的书架</RouteLink>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <RouteLink to="/creator"><PenLine className="size-4" />创作中心</RouteLink>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => {
          openingSettings.current = true
          useUIStore.getState().setSettingsTab('profile')
        }}><Settings className="size-4" />设置<ChevronRight className="ml-auto size-4" /></DropdownMenuItem>
        {user.role === 'admin' && <DropdownMenuItem asChild><RouteLink to="/admin"><Shield className="size-4" />管理工作台</RouteLink></DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            void apiLogout().then(() => toast('已退出登录')).catch(() => toast.error('已清除本机身份，联网后将完成退出'))
            navigate('/')
          }}
        >
          <LogOut className="size-4" />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
