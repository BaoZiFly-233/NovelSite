import type { ComponentProps } from 'react'
import { Slider as CossSlider } from '@/components/coss/slider'

export function Slider({ onValueChange, onValueCommit, ...props }: Omit<ComponentProps<typeof CossSlider>, 'onValueChange' | 'onValueCommitted'> & { onValueChange?: (value: number[]) => void; onValueCommit?: (value: number[]) => void }) {
  return <CossSlider data-slot="slider" {...props} onValueChange={(value) => onValueChange?.(Array.isArray(value) ? value : [value])} onValueCommitted={(value) => onValueCommit?.(Array.isArray(value) ? value : [value])} />
}
