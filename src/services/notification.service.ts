import { toast } from 'sonner'
import { create } from 'zustand'
import { apiRequest, getApiToken } from '@/lib/api'
import type { Notification, NotificationPrefs, NotificationType } from '@/types'

export const NOTIFICATION_META = {
  system: { label: '系统', tone: 'text-foreground', icon: 'Megaphone' },
  like: { label: '点赞', tone: 'text-primary', icon: 'Heart' },
  comment: { label: '评论', tone: 'text-foreground', icon: 'MessageCircle' },
  follow: { label: '关注', tone: 'text-foreground', icon: 'UserPlus' },
  update: { label: '更新', tone: 'text-foreground', icon: 'BookOpen' },
  level: { label: '等级', tone: 'text-foreground', icon: 'Award' },
  mention: { label: '提及', tone: 'text-foreground', icon: 'AtSign' },
}

export const NOTIFICATION_TABS: { id: 'all' | NotificationType; label: string }[] = [
  { id: 'all', label: '全部' },
  ...Object.entries(NOTIFICATION_META).map(([id, meta]) => ({ id: id as NotificationType, label: meta.label })),
]

const defaults: NotificationPrefs = {
  like: true, comment: true, follow: true, update: true, system: true, level: true, mention: true,
  quiet: false, quietStart: '23:00', quietEnd: '08:00', demoRealtime: false,
}

interface NotificationState {
  items: Notification[]
  prefs: NotificationPrefs
  ping: number
  failed: boolean
  refresh: () => Promise<void>
  markRead: (id: string) => void
  markAllRead: (type?: NotificationType | 'all') => void
  remove: (id: string) => void
  clearRead: () => void
  setPref: <Key extends keyof NotificationPrefs>(key: Key, value: NotificationPrefs[Key]) => void
  simulate: () => void
}

let revision = 0

async function change(path: string, method = 'POST') {
  try {
    await apiRequest('notifications/' + path, method)
    await useNotificationService.getState().refresh()
  } catch { toast.error('通知更新失败，请重试') }
}

export const useNotificationService = create<NotificationState>((set, get) => ({
  items: [], prefs: defaults, ping: 0, failed: false,
  async refresh() {
    const request = ++revision
    const token = getApiToken()
    if (!token) return
    try {
      const items = await apiRequest<Notification[]>('notifications?pageSize=100')
      if (revision !== request) return
      const previous = get().items[0]
      const ring = previous && items[0] && !items[0].read && items[0].createdAt > previous.createdAt
      set({ items, failed: false, ping: get().ping + (ring ? 1 : 0) })
    } catch {
      if (revision === request && token === getApiToken()) set({ failed: true })
    }
  },
  markRead(id) { void change(encodeURIComponent(id) + '/read') },
  markAllRead(type = 'all') { void change('read-all' + (type === 'all' ? '' : '?type=' + type)) },
  remove(id) { void change(encodeURIComponent(id), 'DELETE') },
  clearRead() { void change('read', 'DELETE') },
  async setPref(key, value) {
    if (key === 'demoRealtime' && import.meta.env.DEV) return set({ prefs: { ...get().prefs, demoRealtime: Boolean(value) } })
    try {
      const result = await apiRequest<NotificationPrefs>('notifications/prefs', 'PUT', { [key]: value })
      set({ prefs: { ...get().prefs, [key]: result[key] } })
    } catch { toast.error('通知偏好未保存') }
  },
  simulate() { if (import.meta.env.DEV) void change('simulate') },
}))

export function unreadCount(items: Notification[]) {
  return items.filter((item) => !item.read).length
}
