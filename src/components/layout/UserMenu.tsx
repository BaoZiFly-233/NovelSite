import { Award, Library, LogOut, PenLine, Settings, User } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { LevelBadge } from '@/components/common/LevelBadge'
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
import { levelProgress } from '@/services/level.service'
import { ROLE_LABEL, useCurrentUser, useUserService } from '@/services/user.service'

export function UserMenu() {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const logout = useUserService((s) => s.logout)
  if (!user) return null

  const prog = levelProgress(user.exp)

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
              <div className="mt-1 flex items-center gap-1.5">
                <LevelBadge level={prog.level.level} size="xs" />
                <span className="text-[11px] text-muted-foreground">{prog.level.title}</span>
              </div>
            </div>
          </div>
          <div className="px-3 pb-3">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full transition-all" style={{ width: `${prog.percent}%`, background: prog.level.color }} />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {prog.next ? `经验 ${user.exp} / ${prog.next.need} · 还差 ${prog.remain}` : `经验 ${user.exp} · 已满级`}
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate(`/u/${user.id}`)}>
          <User className="size-4" />
          个人主页
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate('/shelf')}>
          <Library className="size-4" />
          我的书架
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate('/level')}>
          <Award className="size-4" />
          等级中心
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate('/creator')}>
          <PenLine className="size-4" />
          创作中心
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate('/settings')}>
          <Settings className="size-4" />
          设置
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            void apiLogout().finally(() => {
              logout()
              toast('已退出登录')
              navigate('/')
            })
          }}
        >
          <LogOut className="size-4" />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
