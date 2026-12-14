import { Slider as MaterialSlider } from 'm3-expressive-react/Slider'
import { useRef, useState } from 'react'
import { cn } from '@/lib/utils'

interface SliderProps {
  label: string
  value: number
  onValueChange: (value: number) => void
  onPreview?: (value: number | null) => void
  min?: number
  max?: number
  step?: number
  className?: string
}

export function Slider({ label, className, onValueChange, onPreview, value, min = 0, max = 100, step = 1 }: SliderProps) {
  const [position, setPosition] = useState<number | null>(null)
  const drag = useRef<{ pointer: number; value: number } | null>(null)
  const finish = (cancel: boolean) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    setPosition(null)
    onPreview?.(null)
    if (!cancel && current.value !== value) onValueChange(current.value)
  }
  return <MaterialSlider className={cn('breeze-m3', className)} data-slot="slider" data-dragging={position !== null || undefined}
    aria-label={label} min={min} max={max} step={position === null ? step : step / 100} value={position ?? value}
    data-vaul-no-drag="" onPointerDownCapture={event => {
      if (!event.isPrimary || event.button !== 0) return
      drag.current = { pointer: event.pointerId, value }
      setPosition(value)
    }}
    onPointerCancel={event => { if (drag.current?.pointer === event.pointerId) finish(true) }}
    onBlur={() => finish(false)}
    onChangeCommitted={() => finish(false)}
    onChange={(_, next) => {
      const raw = Array.isArray(next) ? next[0] : next
      const snapped = Math.min(max, Number((min + Math.round((raw - min) / step) * step).toFixed(6)))
      if (!drag.current) return onValueChange(snapped)
      setPosition(raw)
      if (drag.current.value !== snapped) {
        drag.current.value = snapped
        onPreview?.(snapped)
      }
    }} />
}
