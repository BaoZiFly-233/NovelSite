import { AtSign, Award, Bell, BookOpen, Heart, Megaphone, MessageCircle, Trash2, UserPlus } from 'lucide-react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { useRouteNavigate } from '@/lib/route-motion'

import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { NOTIFICATION_META } from '@/services/notification.service'
import { useUser } from '@/services/user.service'
import type { Notification, NotificationType } from '@/types'

export const NOTIFICATION_ICONS: Record<NotificationType, typeof Bell> = {
  system: Megaphone,
  like: Heart,
  comment: MessageCircle,
  follow: UserPlus,
  update: BookOpen,
  level: Award,
  mention: AtSign,
}

interface NotificationItemProps {
  n: Notification
  onRead: (id: string) => void
  onRemove?: (id: string) => void
  /** 弹层内点击后关闭弹层 */
  onClose?: () => void
  compact?: boolean
}

export function NotificationItem({ n, onRead, onRemove, onClose, compact = false }: NotificationItemProps) {
  const navigate = useRouteNavigate()
  const actor = useUser(n.actorId)
  const Icon = NOTIFICATION_ICONS[n.type]
  const meta = NOTIFICATION_META[n.type]
  const openNotification = () => {
    onRead(n.id)
    onClose?.()
    if (n.link) navigate(n.link)
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={openNotification}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          openNotification()
        }
      }}
      className={cn(
        'group relative flex w-full cursor-pointer gap-3 rounded-lg p-3 text-left transition-colors hover:bg-muted/70',
        !n.read && 'bg-primary/[0.04]',
      )}
    >
      {actor ? (
        <UserAvatar user={actor} size="sm" />
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
          <Icon className={cn('size-4', meta.tone)} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <Icon className={cn('size-3.5 shrink-0', meta.tone)} />
          <span className={cn('text-[11px]', meta.tone)}>{meta.label}</span>
          <span className="text-[11px] text-muted-foreground">· <TimeAgo date={n.createdAt} /></span>
        </div>
        <p className={cn('mt-0.5 text-sm leading-snug', !n.read ? 'font-medium' : 'text-foreground/80')}>{n.title}</p>
        <p className={cn('mt-0.5 text-xs leading-relaxed text-muted-foreground', compact && 'line-clamp-1')}>{n.content}</p>
      </div>
      {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
      {onRemove && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-destructive"
          onClick={(e) => {
            e.stopPropagation()
            onRemove(n.id)
          }}
          aria-label="删除通知"
        >
          <Trash2 className="size-3.5" />
        </Button>
      )}
    </div>
  )
}
