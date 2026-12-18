import { useLayoutEffect, useRef } from 'react'
import { animateOwned, stopMotion } from './session'
import { motionTokens, standardEase } from './tokens'

export function SelectionLine() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const line = ref.current!
    const list = line.closest<HTMLElement>('[role="tablist"], nav')!
    let current: HTMLElement | null = null
    let left = 0
    let width = 0
    const update = () => {
      const item = list.querySelector<HTMLElement>(':scope > [aria-selected="true"], :scope > a[aria-current="page"]')
      if (!item || !item.offsetWidth) {
        stopMotion(line, 'selection')
        line.hidden = true
        current = null
        return
      }
      const label = item.querySelector<HTMLElement>('[data-line-label]')
      const nextWidth = Math.min(item.offsetWidth, Math.max(24, label?.offsetWidth ?? item.offsetWidth - 24))
      const nextLeft = item.offsetLeft + (item.offsetWidth - nextWidth) / 2
      if (item === current && left === nextLeft && width === nextWidth) return
      const moving = document.documentElement.dataset.motion === 'full'
      const slide = moving && current && current !== item && typeof line.animate === 'function'
      const start = slide ? new DOMMatrixReadOnly(getComputedStyle(line).transform) : null
      const from = start?.m41 ?? left
      const previousWidth = (start?.a ?? 1) * width
      const edge = item.offsetLeft - list.scrollLeft
      const delta = edge < 0 ? edge : Math.max(0, edge + item.offsetWidth - list.clientWidth)
      stopMotion(line, 'selection')
      line.hidden = false
      line.style.width = nextWidth + 'px'
      line.style.transform = `translateX(${nextLeft}px)`
      if (start) {
        const stretch = Math.min(42, Math.abs(nextLeft - from) * .3)
        const middle = (from + nextLeft) / 2 - stretch / 2
        const frame = (position: number, length: number) => ({ transform: `translateX(${position}px) scaleX(${length / nextWidth})` })
        animateOwned(line, 'selection', [
          frame(from, previousWidth),
          { ...frame(middle, (previousWidth + nextWidth) / 2 + stretch), offset: .52 },
          frame(nextLeft, nextWidth),
        ], { duration: motionTokens.duration.layout * 1000, easing: standardEase })
      }
      if (delta) list.scrollTo({ left: list.scrollLeft + delta, behavior: moving && current ? 'smooth' : 'instant' })
      left = nextLeft
      width = nextWidth
      current = item
    }
    const sizes = new ResizeObserver(update)
    const observe = () => {
      sizes.disconnect()
      sizes.observe(list)
      for (const item of list.querySelectorAll(':scope > a, :scope > [role="tab"], [data-line-label]')) sizes.observe(item)
      update()
    }
    observe()
    const changes = new MutationObserver(records => {
      if (records.some(record => record.type === 'childList')) observe()
      else update()
    })
    changes.observe(list, { subtree: true, childList: true, attributeFilter: ['aria-selected', 'aria-current'] })
    const mode = new MutationObserver(() => {
      if (document.documentElement.dataset.motion !== 'full') stopMotion(line, 'selection')
    })
    mode.observe(document.documentElement, { attributeFilter: ['data-motion'] })
    return () => { changes.disconnect(); sizes.disconnect(); mode.disconnect(); stopMotion(line, 'selection') }
  }, [])
  return <span ref={ref} aria-hidden="true" className="selection-line" hidden />
}
