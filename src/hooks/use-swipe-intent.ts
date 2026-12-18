import { useRef, type MouseEvent, type PointerEvent } from 'react'

export function useSwipeIntent(accept: (target: Element) => boolean, turn: (direction: number) => void) {
  const gesture = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      dragged.current = false
      gesture.current = event.isPrimary && event.button === 0 && accept(event.target as Element)
        ? { x: event.clientX, y: event.clientY } : null
    },
    onPointerCancel() { gesture.current = null },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const start = gesture.current
      gesture.current = null
      if (!start) return
      const delta = event.clientX - start.x
      if (Math.abs(delta) < 44 || Math.abs(delta) < 2 * Math.abs(event.clientY - start.y)) return
      dragged.current = true
      turn(delta < 0 ? 1 : -1)
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (dragged.current && event.detail) {
        dragged.current = false
        event.preventDefault()
        event.stopPropagation()
      }
    },
  }
}
