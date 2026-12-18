type Load = () => Promise<unknown>

const pending = new Set<Load>()
const prepared = new WeakSet<Load>()

export function canPrefetch() {
  if (typeof document === 'undefined' || document.hidden || navigator.onLine === false) return false
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')
}

export function preloadOnIntent(load: Load) {
  const prepare = () => {
    if (prepared.has(load) || pending.has(load) || pending.size >= 2 || !canPrefetch()) return
    pending.add(load)
    void load().then(() => prepared.add(load), () => undefined).finally(() => pending.delete(load))
  }
  return { onPointerEnter: prepare, onFocus: prepare, onPointerDown: prepare }
}
