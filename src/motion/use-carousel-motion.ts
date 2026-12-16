import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { animateOwned, stopMotion } from './session'
import { motionTokens } from './tokens'

interface CarouselOptions {
  count: number
  initialIndex?: number
  initialPaused?: boolean
  autoplay: boolean
  motionEnabled: boolean
  suspended: boolean
  onSelected?: (index: number) => void
}

function clampIndex(value: number, last: number) {
  return Math.max(0, Math.min(last, value))
}

/**
 * The browser owns scrolling. Motion owns visual progress. React receives only
 * business changes (a selected slide), never a continuously animated frame.
 */
export function useCarouselMotion({
  count, initialIndex = 0, initialPaused = false, autoplay, motionEnabled, suspended, onSelected,
}: CarouselOptions) {
  const track = useRef<HTMLDivElement>(null)
  const targets = useRef<number[]>([])
  const waitForTravel = useRef<(() => void) | null>(null)
  const travelling = useRef(false)
  const [isTravelling, setIsTravelling] = useState(false)
  const [selected, setSelected] = useState(() => clampIndex(initialIndex, Math.max(0, count - 1)))
  const [revision, setRevision] = useState(0)
  const [paused, setPaused] = useState(initialPaused)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [visible, setVisible] = useState(true)
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden)
  const selectedRef = useRef(selected)
  const serial = useRef(0)

  const auto = motionEnabled && autoplay && count > 1
  const playing = auto && !paused && !suspended && !hovered && !focused && !dragging && !isTravelling && visible && !hidden
  const playingRef = useRef(playing)
  const decorPaused = paused || suspended || !visible || hidden
  const notify = useRef(onSelected)
  useLayoutEffect(() => { notify.current = onSelected }, [onSelected])

  const select = useCallback((index: number) => {
    selectedRef.current = index
    setSelected(previous => previous === index ? previous : index)
    notify.current?.(index)
  }, [])

  const timerElement = useCallback(() => track.current?.parentElement?.querySelector<HTMLElement>(`.hero-progress [data-hero-index="${selectedRef.current}"] i`), [])
  const clock = useRef<Animation | null>(null)
  const cancelClock = useCallback(() => {
    const indicator = track.current?.parentElement?.querySelector<HTMLElement>('.hero-progress [aria-current=true] i, .hero-progress [aria-current] i')
    if (indicator) stopMotion(indicator, 'autoplay')
    if (clock.current) clock.current.onfinish = null
    clock.current = null
  }, [])

  const onAdvance = useCallback((index: number) => {
    goRef.current?.(index + 1)
  }, [])
  const goRef = useRef<((index: number) => void) | undefined>(undefined)

  useLayoutEffect(() => {
    const indicator = timerElement()
    if (!indicator || !auto) return
    const animation = animateOwned(indicator, 'autoplay', [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: motionTokens.carousel.intervalMs,
      easing: 'linear',
      fill: 'both',
    })
    animation.onfinish = () => {
      if (playingRef.current) onAdvance(selectedRef.current)
    }
    clock.current = animation
    if (playingRef.current) animation.play()
    else animation.pause()
    return () => {
      animation.onfinish = null
      animation.cancel()
      if (clock.current === animation) clock.current = null
    }
  }, [auto, selected, revision, timerElement, onAdvance])

  useLayoutEffect(() => {
    playingRef.current = playing
    if (playing) clock.current?.play()
    else clock.current?.pause()
  }, [playing])

  const align = useCallback(() => {
    const element = track.current
    if (!element) return
    targets.current = Array.from(element.querySelectorAll<HTMLElement>('[data-slot=carousel-item]'), slide => slide.offsetLeft)
    const index = clampIndex(selectedRef.current, Math.max(0, targets.current.length - 1))
    element.scrollTo({ left: targets.current[index] ?? 0, behavior: 'instant' })
    select(index)
  }, [select])

  useLayoutEffect(() => {
    serial.current += 1
    waitForTravel.current?.()
    waitForTravel.current = null
    if (travelling.current) {
      travelling.current = false
      setIsTravelling(false)
    }
    align()
    const observer = new ResizeObserver(align)
    if (track.current) observer.observe(track.current)
    return () => observer.disconnect()
  }, [align, count])

  useEffect(() => {
    const element = track.current
    if (!element) return
    let frame = 0
    const update = () => {
      frame = 0
      if (travelling.current) return
      const positions = targets.current
      if (!positions.length) return
      let nearest = 0
      let distance = Infinity
      for (let index = 0; index < positions.length; index++) {
        const next = Math.abs(positions[index]! - element.scrollLeft)
        if (next < distance) {
          distance = next
          nearest = index
        }
      }
      nearest = clampIndex(nearest, Math.max(0, count - 1))
      if (nearest !== selectedRef.current) select(nearest)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      element.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [count, select])

  const go = useCallback((requested: number) => {
    const element = track.current
    const positions = targets.current
    if (!element || !positions.length) return
    serial.current += 1
    const token = serial.current
    waitForTravel.current?.()
    waitForTravel.current = null
    // Always clear both the ref and React state before starting or cancelling
    // a travel; otherwise a finished/interrupted transition leaves the track
    // permanently marked as travelling and pauses autoplay forever.
    travelling.current = false
    setIsTravelling(false)
    // Invalidate autoplay before choosing the new destination. An older clock
    // must never be allowed to override a user's selection after travel ends.
    cancelClock()
    setRevision(value => value + 1)
    const target = requested < 0 ? positions.length - 1 : requested % positions.length
    const left = positions[target]!
    if (!motionEnabled || Math.abs(element.scrollLeft - left) < 1) {
      element.scrollTo({ left, behavior: 'instant' })
      select(target)
      return
    }
    travelling.current = true
    setIsTravelling(true)
    select(target)
    element.scrollTo({ left, behavior: 'smooth' })
    let finished = false
    const settle = () => {
      if (finished) return
      finished = true
      element.removeEventListener('scrollend', settle)
      clearTimeout(timeout)
      if (token !== serial.current) return
      travelling.current = false
      waitForTravel.current = null
      setIsTravelling(false)
      select(target)
    }
    const timeout = window.setTimeout(settle, motionTokens.carousel.scrollTimeoutMs)
    element.addEventListener('scrollend', settle, { once: true })
    waitForTravel.current = () => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      element.removeEventListener('scrollend', settle)
      travelling.current = false
    }
  }, [cancelClock, motionEnabled, select])

  useEffect(() => { goRef.current = go }, [go])

  const interrupt = useCallback(() => {
    serial.current += 1
    waitForTravel.current?.()
    waitForTravel.current = null
    travelling.current = false
    setIsTravelling(false)
    cancelClock()
    setRevision(value => value + 1)
  }, [cancelClock])

  const settleDrag = useCallback((left: number, origin: number) => {
    const span = targets.current[1]
    if (span == null || span <= 0) return
    const start = Math.round(origin / span)
    const distance = left - origin
    go(Math.abs(distance) > span * 0.24 ? start + Math.sign(distance) : start)
  }, [go])

  useEffect(() => {
    if (!track.current?.parentElement || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.15 })
    observer.observe(track.current.parentElement)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  useEffect(() => {
    if (!dragging) return
    const stop = () => { if (!track.current?.hasAttribute('data-dragging')) setDragging(false) }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [dragging])

  useEffect(() => () => {
    serial.current += 1
    waitForTravel.current?.()
    waitForTravel.current = null
    travelling.current = false
    if (clock.current) clock.current.onfinish = null
    clock.current?.cancel()
    clock.current = null
  }, [])

  return {
    track,
    selected,
    paused: paused || suspended,
    playing: auto,
    isPaused: paused,
    setPaused,
    travelling: isTravelling,
    decorPaused,
    go,
    settleDrag,
    cancelTravel: interrupt,
    onPointerDown: () => { interrupt(); setDragging(true) },
    onPointerEnter: (event: React.PointerEvent<HTMLElement>) => setHovered(event.pointerType === 'mouse'),
    onPointerLeave: () => setHovered(false),
    onFocus: (event: React.FocusEvent<HTMLElement>) => setFocused(event.target.matches(':focus-visible')),
    onBlur: () => setFocused(false),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      go(selectedRef.current + (event.key === 'ArrowLeft' ? -1 : 1))
    },
  }
}
