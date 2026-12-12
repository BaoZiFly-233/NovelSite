import { RouteLink as Link } from '@/lib/RouteLink'

import { LevelBadge } from '@/components/common/LevelBadge'
import { UserAvatar } from '@/components/common/UserAvatar'
import { levelOf } from '@/services/level.service'
import { ROLE_LABEL, useUser } from '@/services/user.service'
import { FollowButton } from './FollowButton'

interface UserCardProps {
  userId: string
  showFollow?: boolean
  /** 显示身份标签（作者 / 志愿者） */
  showRole?: boolean
  className?: string
}

export function UserCard({ userId, showFollow = true, showRole = true, className }: UserCardProps) {
  const user = useUser(userId)
  if (!user) return null

  return (
    <div className={className ?? 'flex items-center gap-3'}>
      <UserAvatar user={user} size="md" link />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <Link to={`/u/${user.id}`} className="truncate text-sm font-medium hover:text-primary">
            {user.name}
          </Link>
          <LevelBadge level={levelOf(user.exp)} size="xs" />
          {showRole && user.role !== 'reader' && (
            <span className="shrink-0 rounded bg-primary/10 px-1 py-px text-[10px] leading-none text-primary">
              {ROLE_LABEL[user.role]}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{user.bio || '这个人很安静'}</p>
      </div>
      {showFollow && <FollowButton userId={userId} size="xs" />}
    </div>
  )
}
