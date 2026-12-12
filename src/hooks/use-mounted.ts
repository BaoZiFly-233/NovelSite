import { useEffect, useState } from 'react'

/**
 * 是否已在客户端挂载。
 * 依赖「当前时间」或本地演示数据的界面用它避开 SSR 与客户端首帧不一致：
 * 服务端与 hydration 首帧都渲染占位值，挂载后再换成真实值。
 */
export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted
}
