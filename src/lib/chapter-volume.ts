import type { MouseEvent } from 'react'

const transitions = new WeakMap<HTMLDetailsElement, Animation>()

export function toggleVolume(event: MouseEvent<HTMLElement>) {
  const volume = event.currentTarget.closest('details')
  const body = event.currentTarget.nextElementSibling
  if (!volume || !body || !body.animate || document.documentElement.dataset.motion !== 'full') return
  event.preventDefault()
  const running = transitions.get(volume)
  if (running) {
    running.reverse()
    volume.toggleAttribute('data-closing')
    return
  }

  const closing = volume.open
  volume.open = true
  volume.toggleAttribute('data-closing', closing)
  const animation = body.animate([
    { height: '0px', opacity: 0 },
    { height: `${body.scrollHeight}px`, opacity: 1 },
  ], { duration: 280, easing: 'cubic-bezier(.4, 0, .2, 1)' })
  if (closing) {
    animation.currentTime = 280
    animation.reverse()
  }
  transitions.set(volume, animation)
  animation.onfinish = () => {
    volume.open = !volume.hasAttribute('data-closing')
    volume.removeAttribute('data-closing')
    transitions.delete(volume)
  }
}

export function revealChapter(element: HTMLAnchorElement, scrollRoot?: HTMLElement | null) {
  const volume = element.closest('details')
  if (volume) {
    const animation = transitions.get(volume)
    if (animation) {
      animation.onfinish = null
      animation.cancel()
      transitions.delete(volume)
    }
    volume.removeAttribute('data-closing')
    volume.open = true
  }
  if (scrollRoot) {
    const rootRect = scrollRoot.getBoundingClientRect()
    const rect = element.getBoundingClientRect()
    const top = scrollRoot.scrollTop + rect.top - rootRect.top - (scrollRoot.clientHeight - rect.height) / 2
    scrollRoot.scrollTo({ top: Math.max(0, top), behavior: 'instant' })
    return
  }
  element.scrollIntoView({ block: 'center' })
}
