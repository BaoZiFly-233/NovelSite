import { motion, useReducedMotion } from 'motion/react'
import { useSyncExternalStore } from 'react'
import { useLocation, useOutlet } from 'react-router-dom'

/**
 * 转场兜底。
 *
 * 现代浏览器由 ViewTransitions（document.startViewTransition）处理，
 * 这里只在不支持 View Transitions 的浏览器上启用 motion 入场动画。
 * 首帧统一渲染 fragment，避免 SSR / hydration 结构不一致。
 */
export function PageTransition() {
  const location = useLocation()
  const outlet = useOutlet()
  const reduceMotion = useReducedMotion()
  const needsFallback = useSyncExternalStore(
    () => () => {},
    () => typeof document === 'undefined' || typeof document.startViewTransition !== 'function',
    () => false,
  )

  if (!needsFallback || reduceMotion) return <>{outlet}</>

  return (
    <motion.div
      key={location.pathname}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="min-h-full"
    >
      {outlet}
    </motion.div>
  )
}
