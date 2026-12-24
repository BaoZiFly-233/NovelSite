import { AtSign, Award, Bell, BookOpen, CheckCheck, Heart, LifeBuoy, Megaphone, MessageCircle, PenLine, ShieldCheck, UserPlus } from 'lucide-react'
import type { MouseEvent } from 'react'
import { TimeAgo } from '@/components/common/TimeAgo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { useRouteNavigate } from '@/lib/route-motion'
import { safeInternalHref } from '@/lib/utils'
import { NOTIFICATION_META } from '@/services/notification.service'
import { useUser } from '@/services/user.service'
import type { Notification, NotificationType } from '@/types'
import './notice-row.css'

const icons: Record<NotificationType, typeof Bell> = {
  review: CheckCheck, creation: PenLine, management: ShieldCheck, support: LifeBuoy,
  system: Megaphone, like: Heart, comment: MessageCircle, follow: UserPlus,
  update: BookOpen, level: Award, mention: AtSign,
}

interface NotificationItemProps {
  n: Notification
  onRead: (id: string) => void
  onClose?: () => void
  compact?: boolean
  disabled?: boolean
  selected?: boolean
  onSelect?: () => void
}

export function NotificationItem({ n, onRead, onClose, compact = false, disabled, selected, onSelect }: NotificationItemProps) {
  const navigate = useRouteNavigate()
  const actor = useUser(n.actorId)
  const Icon = icons[n.type]
  const label = NOTIFICATION_META[n.type].label
  function open(event: MouseEvent<HTMLButtonElement>) {
    const selection = window.getSelection()
    if (event.detail && selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return
    if (onSelect) return onSelect()
    if (!n.read) onRead(n.id)
    onClose?.()
    if (n.link) {
      const target = safeInternalHref(n.link, '')
      if (target) void navigate(target)
    }
  }
  return <div className="notice-row" data-notice-id={n.id} data-compact={compact || undefined} data-unread={!n.read || undefined} data-selected={selected || undefined}>
    {onSelect && <input type="checkbox" aria-label={'选择通知 ' + n.title} checked={selected} onChange={onSelect} disabled={disabled} />}
    <button type="button" className="notice-open" onClick={open} disabled={disabled} aria-pressed={selected}>
      <span className="notice-icon" aria-hidden="true">
        {actor ? <UserAvatar user={actor} size={compact ? 'sm' : 'md'} /> : <Icon strokeWidth={1.8} />}
      </span>
      <span className="notice-text">
        <span className="notice-meta"><span>{label}</span><TimeAgo date={n.createdAt} /></span>
        <span className="notice-title">{n.title}</span>
        {n.content && <span className="notice-summary">{n.content}</span>}
      </span>
      {!n.read && <span className="sr-only">未读</span>}
    </button>
  </div>
}
