import { Library, LogOut, PenLine, Settings, Shield, User } from 'lucide-react'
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
import { ROLE_LABEL, useCurrentUser } from '@/services/user.service'

export function UserMenu() {
  const navigate = useRouteNavigate()
  const user = useCurrentUser()
  if (!user) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="rounded-full outline-none ring-offset-background transition focus-visible:ring-2 focus-visible:ring-ring" aria-label="账号菜单">
          <UserAvatar user={user} size="sm" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-3 p-3">
            <UserAvatar user={user} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="truncate text-[11px] text-muted-foreground">{ROLE_LABEL[user.role]}</p>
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
        <DropdownMenuItem asChild>
          <RouteLink to="/settings"><Settings className="size-4" />设置</RouteLink>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {user.role === 'admin' && <DropdownMenuItem asChild><RouteLink to="/admin"><Shield className="size-4" />管理工作台</RouteLink></DropdownMenuItem>}
        <DropdownMenuItem
          onSelect={() => {
            void apiLogout()
            toast('已退出登录')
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
