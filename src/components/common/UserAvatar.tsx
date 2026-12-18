import { useState } from 'react'
import { RouteLink as Link } from '@/lib/RouteLink'
import { assetUrl } from '@/lib/api'
import { ProgressiveImage } from './ProgressiveImage'
import { cn } from '@/lib/utils'
import type { User } from '@/types'

const SIZES = { xs: 'size-6', sm: 'size-8', md: 'size-10', lg: 'size-14', xl: 'size-24' } as const

interface UserAvatarProps {
  user?: Pick<User, 'id' | 'name'> & { avatarUrl?: string | null } | null
  size?: keyof typeof SIZES
  className?: string
  link?: boolean
}

function DefaultAvatar() {
  return <svg aria-hidden="true" viewBox="0 0 40 40" fill="currentColor" className="size-full! text-[#72727a] dark:text-[#b8b8c0]">
    <circle cx="20" cy="14" r="6.5" />
    <path d="M7.5 30c0-4.7 7.5-7.25 12.5-7.25S32.5 25.3 32.5 30a2.5 2.5 0 0 1-2.5 2.5H10A2.5 2.5 0 0 1 7.5 30Z" />
  </svg>
}

function AvatarImage({ src }: { src: string }) {
  const [failed, setFailed] = useState<string>()
  if (failed === src) return <DefaultAvatar />
  return <ProgressiveImage src={src} alt="" draggable={false} loading="lazy" decoding="async" className="size-full object-cover"
    ref={image => { if (image?.complete && image.getAttribute('src') === src && image.currentSrc && !image.naturalWidth) setFailed(src) }}
    onUnavailable={() => setFailed(src)} onError={event => { if (event.currentTarget.getAttribute('src') === src) setFailed(src) }} />
}

export function UserAvatar({ user, size = 'md', className, link = false }: UserAvatarProps) {
  const linked = link && !!user?.id
  const avatar = (
    <span data-user-avatar="" role={linked ? undefined : 'img'} aria-hidden={linked || undefined}
      aria-label={linked ? undefined : user ? `${user.name} 的头像` : '默认头像'}
      className={cn('relative inline-flex shrink-0 overflow-hidden rounded-full bg-[#e4e4e9] align-middle select-none dark:bg-[#39393f]', SIZES[size], className)}>
      {user?.avatarUrl ? <AvatarImage key={user.id} src={assetUrl(user.avatarUrl)} /> : <DefaultAvatar />}
    </span>
  )
  if (!linked) return avatar
  return <Link to={`/u/${user.id}`} className="inline-flex shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-primary" aria-label={user.name}>
    {avatar}
  </Link>
}
