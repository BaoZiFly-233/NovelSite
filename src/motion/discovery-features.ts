import { animate } from 'motion/mini'
import { motionTokens } from './tokens'

export function moveCards(list: HTMLElement, previous: Map<HTMLElement, { left: number; top: number }>) {
  const positions = Array.from(list.children, element => {
    const card = element as HTMLElement
    return { card, left: card.offsetLeft, top: card.offsetTop, before: previous.get(card) }
  })
  previous.clear()
  const animations = positions.flatMap(({ card, left, top, before }) => {
    previous.set(card, { left, top })
    if (!before || (before.left === left && before.top === top)) return []
    return animate(card, { transform: [`translate(${before.left - left}px, ${before.top - top}px)`, 'none'] },
      { duration: motionTokens.duration.layout, ease: [...motionTokens.ease.standard] })
  })
  return () => { for (const animation of animations) animation.cancel() }
}
