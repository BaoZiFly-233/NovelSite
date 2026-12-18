import { useState } from 'react'

/** 记录某面板是否曾经打开过；首次打开后保持挂载，保留关闭动画与内部状态。 */
export function useOpened(open: boolean): boolean {
  const [opened, setOpened] = useState(open)
  if (open && !opened) setOpened(true)
  return open || opened
}
