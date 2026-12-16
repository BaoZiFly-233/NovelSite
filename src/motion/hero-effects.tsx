import { useCallback, useLayoutEffect, type RefObject } from 'react'
import { useMotionValueEvent, useScroll } from 'motion/react'

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function piecewise(value: number, inputs: number[], outputs: number[]) {
  if (value <= inputs[0]!) return outputs[0]!
  for (let index = 1; index < inputs.length; index++) {
    const start = inputs[index - 1]!
    const end = inputs[index]!
    if (value <= end) {
      const progress = (value - start) / (end - start || 1)
      return outputs[index - 1]! + (outputs[index]! - outputs[index - 1]!) * progress
    }
  }
  return outputs.at(-1)!
}

/**
 * Scroll-linked parallax for the hero. Loaded lazily after the native carousel
 * is interactive so Motion stays out of the initial route bundle.
 */
export default function HeroEffects({ track, count }: { track: RefObject<HTMLDivElement | null>; count: number }) {
  const { scrollXProgress } = useScroll({ container: track, axis: 'x' })
  const apply = useCallback((latest: number) => {
    const element = track.current
    if (!element) return
    const slides = Array.from(element.querySelectorAll<HTMLElement>('[data-slot=carousel-item]'))
    const last = Math.max(1, count - 1)
    slides.forEach((slide, index) => {
      const offset = clamp(latest * last - index, -1, 1)
      const fold = Math.abs(offset)
      const opacity = piecewise(fold, [0, 1 / 2.8, 1], [1, 0, 0])
      const scene = slide.querySelector<HTMLElement>('.hero-scene')
      const jacket = slide.querySelector<HTMLElement>('.hero-jacket')
      const copy = slide.querySelector<HTMLElement>('.hero-copy')
      if (scene) scene.style.transform = `translate3d(${offset * -8}%, 0, 0) scale(${1 + fold * 0.18})`
      if (jacket) jacket.style.transform = `translate3d(${offset * -35}%, 0, 0) scale(${1 - fold * 0.28})`
      if (copy) {
        copy.style.opacity = String(opacity)
        copy.style.transform = `translate3d(${offset * -30}%, ${fold * 22}px, 0)`
      }
    })
  }, [count, track])
  const reset = useCallback(() => {
    const element = track.current
    if (!element) return
    element.querySelectorAll<HTMLElement>('.hero-scene, .hero-jacket, .hero-copy').forEach(node => {
      node.style.transform = ''
      node.style.opacity = ''
    })
  }, [track])
  useMotionValueEvent(scrollXProgress, 'change', apply)
  useLayoutEffect(() => {
    apply(scrollXProgress.get())
    return reset
  }, [apply, reset, scrollXProgress])
  return null
}
