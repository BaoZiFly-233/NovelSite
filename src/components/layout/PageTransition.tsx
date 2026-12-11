import { motion, useReducedMotion } from 'motion/react'
import { useLocation, useOutlet } from 'react-router-dom'

/**
 * 路由级转场。
 *
 * 只对 pathname 变化生效：筛选参数、锚点、阅读页翻章不触发。
 * 采用「入场」动画而不是同时保留旧页面，避免旧路由组件在退出阶段
 * 读到新的 router context 而闪一下新内容。淡入 + 轻微上移足够轻。
 *
 * 后续如果要「封面放大衔接到详情页」的共享元素转场，建议用
 * View Transitions API + view-transition-name，而不是在这里做双页叠加。
 */
export function PageTransition() {
  const location = useLocation()
  const outlet = useOutlet()
  const reduceMotion = useReducedMotion()

  if (reduceMotion) return <>{outlet}</>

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
