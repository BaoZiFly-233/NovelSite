import type * as React from 'react'

import { Separator as CossSeparator } from '@/components/coss/separator'

type SeparatorProps = React.ComponentProps<typeof CossSeparator> & {
  /** Radix 遗留参数：Base UI 的分隔线默认就是装饰性的，这里忽略 */
  decorative?: boolean
}

export function Separator({ decorative: _decorative, ...props }: SeparatorProps) {
  return <CossSeparator {...props} />
}
