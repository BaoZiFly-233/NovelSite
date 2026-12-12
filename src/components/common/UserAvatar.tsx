import { useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { cn } from '@/lib/utils'
import type { User } from '@/types'

const SIZES = { xs: 24, sm: 32, md: 40, lg: 56, xl: 96 } as const

interface UserAvatarProps {
  user?: Pick<User, 'id' | 'name' | 'hue'> & { avatarUrl?: string } | null
  size?: keyof typeof SIZES
  className?: string
  link?: boolean
}

/** 头像：有 avatarUrl 时用真实图片，加载失败或未设置时回退到 hue 渐变 + 首字 */
export function UserAvatar({ user, size = 'md', className, link = false }: UserAvatarProps) {
  const px = SIZES[size]
  const hue = user?.hue ?? 30
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const imageFailed = !!user?.avatarUrl && failedUrl === user.avatarUrl

  if (user?.avatarUrl && !imageFailed) {
    const image = (
      <img
        src={user.avatarUrl}
        alt={`${user.name} 的头像`}
        width={px}
        height={px}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailedUrl(user.avatarUrl ?? null)}
        style={{ width: px, height: px }}
        className={cn(
          'shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15',
          className,
        )}
      />
    )
    if (!link) return image
    return (
      <Link to={`/u/${user.id}`} className="inline-flex shrink-0" aria-label={user.name}>
        {image}
      </Link>
    )
  }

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
