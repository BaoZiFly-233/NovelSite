import { useEffect } from 'react'

import { apiRequest, apiUrl, getApiToken } from '@/lib/api'
import { useNotificationService } from '@/services/notification.service'
import { useUserService } from '@/services/user.service'

export function useNotificationStream(): void {
  const userId = useUserService((state) => state.currentUserId)
  useEffect(() => {
    if (!userId) return
    const token = getApiToken()
    let disposed = false
    let generation = 0
    let failures = 0
    let stream: EventSource | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const active = () => !disposed && token === getApiToken() && !document.hidden && navigator.onLine
    const close = () => {
      generation += 1
      clearTimeout(timer)
      stream?.close()
      stream = undefined
    }
    const retry = () => {
      close()
      if (!active()) return
      useNotificationService.setState({ failed: true })
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5))
      timer = setTimeout(() => { void connect() }, delay)
    }
    const connect = async () => {
      close()
      if (!active()) return
      const attempt = generation
      try {
        const { ticket } = await apiRequest<{ ticket: string }>('notifications/stream-ticket', 'POST')
        if (!active() || attempt !== generation) return
        stream = new EventSource(apiUrl(`/api/v1/notifications/stream?ticket=${encodeURIComponent(ticket)}`))
        stream.addEventListener('connected', () => {
          failures = 0
          void useNotificationService.getState().refresh()
        })
        stream.addEventListener('notification', () => { void useNotificationService.getState().refresh() })
        stream.onerror = retry
      } catch {
        if (attempt === generation) retry()
      }
    }
    const resume = () => { failures = 0; void connect() }
    const visibility = () => { if (document.hidden) close(); else resume() }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', resume)
    window.addEventListener('offline', close)
    void connect()
    return () => {
      disposed = true
      close()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', close)
    }
  }, [userId])
}
