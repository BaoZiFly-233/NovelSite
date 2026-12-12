import { useEffect, useState } from 'react'

import { timeAgo } from '@/lib/utils'

/**
 * 相对时间。
 * SSR / 首帧输出绝对日期，挂载后再切换成「几分钟前」，避免服务端与客户端
 * 因 Date.now() 跨分钟产生 hydration mismatch。
 */
export function TimeAgo({ date, className }: { date?: string; className?: string }) {
  // 首帧用 ISO 里的日期，避免服务端/客户端跨午夜时绝对日期也不一致
  const [label, setLabel] = useState(() => (date ? date.slice(0, 10) : ''))

  useEffect(() => {
    if (!date) return
    const update = () => setLabel(timeAgo(date))
    update()
    const timer = window.setInterval(update, 60_000)
    return () => window.clearInterval(timer)
  }, [date])

  return (
    <span className={className} suppressHydrationWarning>
      {label}
    </span>
  )
}
