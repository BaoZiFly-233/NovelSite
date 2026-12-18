export function observeRequest<T>(request: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return request
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    request.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export function createReadPool() {
  const pending = new Map<string, { request: Promise<unknown>; controller: AbortController; readers: number }>()
  return async function read<T>(key: string, start: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    let entry = pending.get(key)
    if (!entry) {
      const controller = new AbortController()
      const request = start(controller.signal).finally(() => {
        if (pending.get(key)?.controller === controller) pending.delete(key)
      })
      entry = { request, controller, readers: 0 }
      pending.set(key, entry)
    }
    entry.readers++
    try {
      return await observeRequest(entry.request as Promise<T>, signal)
    } finally {
      if (--entry.readers === 0 && pending.get(key) === entry) {
        pending.delete(key)
        entry.controller.abort()
      }
    }
  }
}
