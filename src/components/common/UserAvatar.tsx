import { Link } from 'react-router-dom'

import { cn } from '@/lib/utils'
import type { User } from '@/types'

const SIZES = { xs: 24, sm: 32, md: 40, lg: 56, xl: 96 } as const

interface UserAvatarProps {
  user?: Pick<User, 'id' | 'name' | 'hue'> | null
  size?: keyof typeof SIZES
  className?: string
  link?: boolean
}

/** 程序化头像：按 hue 生成渐变底 + 名字首字 */
export function UserAvatar({ user, size = 'md', className, link = false }: UserAvatarProps) {
  const px = SIZES[size]
  const hue = user?.hue ?? 30
  const avatar = (
    <span
      style={{
        width: px,
        height: px,
        fontSize: Math.round(px * 0.42),
        background: `linear-gradient(135deg, hsl(${hue} 56% 56%), hsl(${(hue + 40) % 360} 48% 36%))`,
      }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white select-none',
        'ring-1 ring-black/10 after:absolute after:inset-0 after:rounded-full after:ring-1 after:ring-inset after:ring-white/25',
        className,
      )}
      aria-hidden="true"
    >
      {user?.name?.slice(0, 1) ?? '？'}
    </span>
  )
  if (!link || !user) return avatar
  return (
    <Link to={`/u/${user.id}`} className="inline-flex shrink-0" aria-label={user.name}>
      {avatar}
    </Link>
  )
}
