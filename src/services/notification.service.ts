import { toast } from 'sonner'
import { create } from 'zustand'
import { apiRequest, getApiToken } from '@/lib/api'
import { optimisticMutate } from '@/lib/optimistic-mutate'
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
  unread: number
  prefs: NotificationPrefs
  ping: number
  failed: boolean
  refresh: () => Promise<void>
  receive: (notification: Notification) => void
  markRead: (id: string) => void
  markAllRead: (type?: NotificationType | 'all') => void
  remove: (id: string) => void
  clearRead: () => void
  setPref: <Key extends keyof NotificationPrefs>(key: Key, value: NotificationPrefs[Key]) => void
  simulate: () => void
}

export type NotificationSyncOp =
  | { type: 'receive'; notification: Notification }
  | { type: 'read'; id: string }
  | { type: 'read-all'; target: NotificationType | 'all' }
  | { type: 'remove'; id: string }
  | { type: 'clear-read' }

const syncListeners = new Set<(op: NotificationSyncOp) => void>()
export function onNotificationSync(listener: (op: NotificationSyncOp) => void) {
  syncListeners.add(listener)
  return () => { syncListeners.delete(listener) }
}
function broadcastSync(op: NotificationSyncOp) {
  for (const listener of syncListeners) listener(op)
}

function sortedInsert(items: Notification[], notification: Notification) {
  if (items.some(item => item.id === notification.id)) return items
  return [...items, notification]
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt) || second.id.localeCompare(first.id))
    .slice(0, 100)
}

export function applyNotificationSync(notificationState: Pick<NotificationState, 'items' | 'unread'>, op: NotificationSyncOp): Partial<NotificationState> | null {
  if (op.type === 'receive') {
    const items = sortedInsert(notificationState.items, op.notification)
    if (items === notificationState.items) return null
    return { items, unread: notificationState.unread + (op.notification.read ? 0 : 1) }
  }
  if (op.type === 'read') {
    const item = notificationState.items.find(entry => entry.id === op.id)
    if (!item || item.read) return null
    return {
      items: notificationState.items.map(entry => entry.id === op.id ? { ...entry, read: true } : entry),
      unread: Math.max(0, notificationState.unread - 1),
    }
  }
  if (op.type === 'read-all') {
    const affected = notificationState.items.filter(item => !item.read && (op.target === 'all' || item.type === op.target)).length
    if (!affected) return null
    return {
      items: notificationState.items.map(item => op.target === 'all' || item.type === op.target ? { ...item, read: true } : item),
      unread: Math.max(0, notificationState.unread - affected),
    }
  }
  if (op.type === 'remove') {
    const item = notificationState.items.find(entry => entry.id === op.id)
    if (!item) return null
    return {
      items: notificationState.items.filter(entry => entry.id !== op.id),
      unread: Math.max(0, notificationState.unread - (item.read ? 0 : 1)),
    }
  }
  return { items: notificationState.items.filter(item => !item.read) }
}

let refreshState: { token: string; promise: Promise<void> } | null = null

export const useNotificationService = create<NotificationState>((set, get) => ({
  items: [], unread: 0, prefs: defaults, ping: 0, failed: false,
  refresh() {
    const token = getApiToken()
    if (!token) return Promise.resolve()
    if (refreshState?.token === token) return refreshState.promise
    const promise: Promise<void> = apiRequest<Notification[]>('notifications?pageSize=100').then((items) => {
      if (token !== getApiToken()) return
      const previous = get().items[0]
      const ring = previous && items[0] && !items[0].read && items[0].createdAt > previous.createdAt
      set({ items, unread: items.filter(item => !item.read).length, failed: false, ping: get().ping + (ring ? 1 : 0) })
    }).catch(() => {
      if (token === getApiToken()) set({ failed: true })
    }).finally(() => {
      if (refreshState?.promise === promise) refreshState = null
    })
    refreshState = { token, promise }
    return promise
  },
  receive(notification) {
    const previous = get().items[0]
    const existed = get().items.some(item => item.id === notification.id)
    if (existed) return
    const ring = !notification.read && (!previous || notification.createdAt.localeCompare(previous.createdAt) > 0)
    set({ items: sortedInsert(get().items, notification), unread: get().unread + (notification.read ? 0 : 1), failed: false, ping: get().ping + (ring ? 1 : 0) })
    broadcastSync({ type: 'receive', notification })
  },
  markRead(id) {
    const current = get().items
    const item = current.find(entry => entry.id === id)
    if (!item || item.read) return
    const previousUnread = get().unread
    void optimisticMutate({
      key: `notification:read:${id}`,
      apply: () => {
        set({ items: get().items.map(entry => entry.id === id ? { ...entry, read: true } : entry), unread: Math.max(0, previousUnread - 1) })
        return () => set({ items: get().items.map(entry => entry.id === id ? { ...entry, read: item.read } : entry), unread: previousUnread })
      },
      request: () => apiRequest(`notifications/${encodeURIComponent(id)}/read`, 'POST'),
      commit: () => {},
    })
    broadcastSync({ type: 'read', id })
  },
  markAllRead(type = 'all') {
    const target = type === 'all' ? 'all' : type
    const previous = new Map(get().items.map(entry => [entry.id, entry]))
    const affected = [...previous.values()].filter(entry => !entry.read && (target === 'all' || entry.type === target)).length
    if (!affected) return
    const previousUnread = get().unread
    void optimisticMutate({
      key: `notification:read-all:${target}`,
      apply: () => {
        set({ items: get().items.map(entry => target === 'all' || entry.type === target ? { ...entry, read: true } : entry), unread: Math.max(0, previousUnread - affected) })
        return () => set({ items: get().items.map(entry => previous.has(entry.id) ? previous.get(entry.id)! : entry), unread: previousUnread })
      },
      request: () => apiRequest('notifications/read-all' + (target === 'all' ? '' : '?type=' + target), 'POST'),
      commit: () => {},
    })
    broadcastSync({ type: 'read-all', target })
  },
  remove(id) {
    const index = get().items.findIndex(entry => entry.id === id)
    if (index < 0) return
    const item = get().items[index]!
    const previousUnread = get().unread
    void optimisticMutate({
      key: `notification:remove:${id}`,
      apply: () => {
        set({ items: get().items.filter(entry => entry.id !== id), unread: Math.max(0, previousUnread - (item.read ? 0 : 1)) })
        return () => {
          set({ unread: previousUnread })
          if (get().items.some(entry => entry.id === id)) return
          const next = [...get().items]
          next.splice(Math.min(index, next.length), 0, item)
          set({ items: next })
        }
      },
      request: () => apiRequest(`notifications/${encodeURIComponent(id)}`, 'DELETE'),
      commit: () => {},
    })
    broadcastSync({ type: 'remove', id })
  },
  clearRead() {
    const removed = get().items.filter(entry => entry.read)
    if (!removed.length) return
    void optimisticMutate({
      key: 'notification:clear-read',
      apply: () => {
        set({ items: get().items.filter(entry => !entry.read) })
        return () => set({ items: [...get().items, ...removed].filter((entry, index, list) => list.findIndex(item => item.id === entry.id) === index).sort((first, second) => second.createdAt.localeCompare(first.createdAt)) })
      },
      request: () => apiRequest('notifications/read', 'DELETE'),
      commit: () => {},
    })
    broadcastSync({ type: 'clear-read' })
  },
  async setPref(key, value) {
    if (key === 'demoRealtime' && import.meta.env.DEV) return set({ prefs: { ...get().prefs, demoRealtime: Boolean(value) } })
    try {
      const result = await apiRequest<NotificationPrefs>('notifications/prefs', 'PUT', { [key]: value })
      set({ prefs: { ...get().prefs, [key]: result[key] } })
    } catch { toast.error('通知偏好未保存') }
  },
  simulate() { if (import.meta.env.DEV) void apiRequest('notifications/simulate', 'POST').catch(() => toast.error('通知更新失败，请重试')) },
}))

export function unreadCount(items: Notification[]) {
  return items.filter((item) => !item.read).length
}
