import { useRef, type ComponentProps, type PointerEvent } from 'react'

type Props = ComponentProps<'div'> & { onSettle: (left: number, start: number) => void }

export function ExpressiveCarousel({ children, onSettle, ...props }: Props) {
  const drag = useRef<{ pointer: number; origin: number; left: number } | null>(null)
  const dragged = useRef(false)
  function release(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return
    const element = event.currentTarget
    const start = drag.current.left
    drag.current = null
    if (dragged.current) {
      onSettle(element.scrollLeft, start)
      element.removeAttribute('data-dragging')
    }
  }
  return <div role="group" tabIndex={0} data-draggable="" {...props}
    onPointerDownCapture={event => {
      dragged.current = false
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      drag.current = { pointer: event.pointerId, origin: event.clientX, left: event.currentTarget.scrollLeft }
    }}
    onPointerMove={event => {
      const press = drag.current
      if (!press || press.pointer !== event.pointerId || !(event.buttons & 1)) return
      const delta = press.origin - event.clientX
      if (!dragged.current && Math.abs(delta) < 8) return
      const element = event.currentTarget
      if (!dragged.current) {
        dragged.current = true
        element.setPointerCapture(event.pointerId)
        element.setAttribute('data-dragging', '')
      }
      element.scrollLeft = press.left + delta
    }}
    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onClickCapture={event => {
      if (dragged.current && event.detail > 0) { event.preventDefault(); event.stopPropagation() }
    }}>
    {children}
  </div>
}
