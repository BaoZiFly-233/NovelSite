import type { ComponentProps } from 'react'

import { Input as CossInput } from '@/components/coss/input'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <CossInput nativeInput className={cn('min-w-0 items-center [&>input]:min-w-0 [&>input]:disabled:cursor-not-allowed', className)} {...props} />
}
