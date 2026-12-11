import { useEffect, useRef, useState } from 'react'
import { useInView } from 'motion/react'

import { cn } from '@/lib/utils'

interface NumberTickerProps {
  value: number
  /** 小数位 */
  decimals?: number
  /** 动画时长（秒） */
  duration?: number
  prefix?: string
  suffix?: string
  className?: string
}

/** Magic UI 风格数字滚动：进入视口时从 0 滚到目标值 */
export function NumberTicker({ value, decimals = 0, duration = 1.2, prefix = '', suffix = '', className }: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: '-40px' })
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    if (!inView) return
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / (duration * 1000))
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(value * eased)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [inView, value, duration])

  return (
    <span ref={ref} className={cn('tabular-nums', className)}>
      {prefix}
      {display.toFixed(decimals)}
      {suffix}
    </span>
  )
}
