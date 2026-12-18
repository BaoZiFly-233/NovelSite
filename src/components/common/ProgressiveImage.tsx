import { useEffectEvent, useLayoutEffect, useRef, useState, type ComponentPropsWithRef } from 'react'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens, standardEase } from '@/motion/tokens'

type Props = ComponentPropsWithRef<'img'> & { src: string; alt: string; onUnavailable: () => void }

export function ProgressiveImage({ src, alt, onUnavailable, ...props }: Props) {
  const [displayed, setDisplayed] = useState(src)
  const pending = useRef<HTMLImageElement>(null)
  const unavailable = useEffectEvent(onUnavailable)
  useLayoutEffect(() => {
    const image = pending.current
    if (!image || displayed === src) return
    let cancelled = false
    function commit() { if (!cancelled) setDisplayed(src) }
    void image.decode().then(() => {
      if (cancelled) return
      if (document.documentElement.dataset.motion !== 'full' || document.hidden) { commit(); return }
      const fade = animateOwned(image, 'replace', [{ opacity: 0 }, { opacity: 1 }], {
        duration: motionTokens.loading.replaceMs, easing: standardEase, fill: 'both',
      })
      fade.onfinish = commit
    }, () => { if (!cancelled) unavailable() })
    return () => {
      cancelled = true
      stopMotion(image, 'replace')
    }
  }, [src, displayed])

  return <>
    <img key={displayed} {...props} src={displayed} alt={alt} />
    {displayed !== src && <img key={src} ref={pending} data-no-reveal="" aria-hidden="true" src={src} alt=""
      className={props.className} draggable={false} decoding="async"
      style={{ position: 'absolute', inset: 0, opacity: 0, pointerEvents: 'none' }} />}
  </>
}
