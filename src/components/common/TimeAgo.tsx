import { useEffect, useState } from 'react'

import { timeAgo } from '@/lib/utils'

const listeners = new Set<() => void>()
let timer: number | undefined

function notify() {
  for (const listener of listeners) listener()
}
function restart() {
  window.clearInterval(timer)
  timer = window.setInterval(notify, 60_000)
}
function onVisibility() {
  if (document.hidden) {
    window.clearInterval(timer)
    timer = undefined
  } else {
    notify()
    if (listeners.size) restart()
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    restart()
    document.addEventListener('visibilitychange', onVisibility)
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      window.clearInterval(timer)
      timer = undefined
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }
}

/**
 * 相对时间。全站共用一个分钟级定时器，页面隐藏时暂停、恢复时立即对齐。
 * SSR / 首帧输出绝对日期，挂载后再切换成「几分钟前」，避免 hydration mismatch。
 */
export function TimeAgo({ date, className }: { date?: string; className?: string }) {
  // 首帧用 ISO 里的日期，避免服务端/客户端跨午夜时绝对日期也不一致
  const [label, setLabel] = useState(() => (date ? date.slice(0, 10) : ''))

  useEffect(() => {
    if (!date) return
    const update = () => setLabel(timeAgo(date))
    update()
    return subscribe(update)
  }, [date])

  return (
    <span className={className} suppressHydrationWarning>
      {label}
    </span>
  )
}
