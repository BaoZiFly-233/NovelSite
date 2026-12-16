const sessions = new WeakMap<Element, Map<string, Animation>>()

/**
 * A small owner registry, not a global animation loop. Starting work in the
 * same channel invalidates the previous playback; cancellation never calls
 * its completion handler. Newer operations therefore cannot be overwritten
 * by an older animation finishing later.
 */
export function animateOwned(
  element: HTMLElement,
  channel: string,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  options: KeyframeAnimationOptions,
) {
  stopMotion(element, channel)
  const animation = element.animate(keyframes, options)
  let channels = sessions.get(element)
  if (!channels) {
    channels = new Map()
    sessions.set(element, channels)
  }
  channels.set(channel, animation)
  return animation
}

export function stopMotion(element: HTMLElement, channel: string) {
  const channels = sessions.get(element)
  const active = channels?.get(channel)
  if (!active) return
  active.cancel()
  channels!.delete(channel)
  if (channels!.size === 0) sessions.delete(element)
}
