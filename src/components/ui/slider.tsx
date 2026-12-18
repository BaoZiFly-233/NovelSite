import { Slider as MaterialSlider } from '@language-lit/material3-expressive'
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
  const intervals = Math.max(1, Math.round((max - min) / step))
  const steps = intervals > 1 && intervals <= 40 ? intervals - 1 : 0
  const finish = (cancel = false) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    setPosition(null)
    onPreview?.(null)
    if (!cancel && current.value !== value) onValueChange(current.value)
  }
  const snap = (raw: number) => Math.min(max, Math.max(min, Number((min + Math.round((raw - min) / step) * step).toFixed(6))))
  const change = (raw: number) => {
    const next = snap(raw)
    if (!drag.current) {
      if (next !== value) onValueChange(next)
      return
    }
    setPosition(raw)
    if (drag.current.value !== next) {
      drag.current.value = next
      onPreview?.(next)
    }
  }
  return <div className={cn('breeze-m3 hf-slider', className)} data-slot="slider" data-vaul-no-drag=""
    data-dragging={position !== null || undefined}
    onPointerDownCapture={event => {
      if (event.isPrimary && event.button === 0 && !drag.current) drag.current = { pointer: event.pointerId, value }
    }}
    onMouseDown={event => { if (event.button === 0) event.preventDefault() }}
    onPointerCancelCapture={event => { if (drag.current?.pointer === event.pointerId) finish(true) }}
    onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) finish() }}
    onPointerUp={event => { if (drag.current?.pointer === event.pointerId) finish() }}
    onKeyDownCapture={event => {
      if (steps || drag.current || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      event.stopPropagation()
      change(value + (event.key === 'ArrowRight' || event.key === 'ArrowUp' ? step : -step))
    }}>
    <MaterialSlider aria-label={label} aria-valuetext={String(snap(position ?? value))} value={position ?? value}
      min={min} max={max} steps={steps} onValueChange={change} onValueChangeFinished={() => finish()} />
  </div>
}
