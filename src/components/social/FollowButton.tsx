import { UserCheck, UserPlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useIsFollowing, useSocialService } from '@/services/social.service'
import { useCurrentUser } from '@/services/user.service'

interface FollowButtonProps {
  userId: string
  size?: 'xs' | 'sm' | 'default'
  className?: string
}

export function FollowButton({ userId, size = 'sm', className }: FollowButtonProps) {
  const me = useCurrentUser()
  const following = useIsFollowing(userId)
  const toggleFollow = useSocialService((s) => s.toggleFollow)
  if (me?.id === userId) return null

  return (
    <Button
      variant={following ? 'outline' : 'default'}
      size={size}
      className={cn(following && 'text-muted-foreground', className)}
      onClick={() => toggleFollow(userId)}
    >
      {following ? <UserCheck className="size-3.5" /> : <UserPlus className="size-3.5" />}
      {following ? '已关注' : '关注'}
    </Button>
  )
}
