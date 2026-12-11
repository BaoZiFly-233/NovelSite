import type { ServerResponse } from 'node:http'

/** 极简 SSE 广播器：每个用户可保持多条连接（多标签页）。 */
const clients = new Map<string, Set<ServerResponse>>()

export function subscribe(userId: string, res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    'access-control-allow-origin': '*',
  })
  res.write(`event: connected\ndata: ${JSON.stringify({ userId, at: new Date().toISOString() })}\n\n`)

  let set = clients.get(userId)
  if (!set) {
    set = new Set()
    clients.set(userId, set)
  }
  set.add(res)

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n')
    } catch {
      cleanup()
    }
  }, 25_000)
  heartbeat.unref()

  function cleanup() {
    clearInterval(heartbeat)
    const current = clients.get(userId)
    current?.delete(res)
    if (current && current.size === 0) clients.delete(userId)
  }

  res.on('close', cleanup)
  res.on('error', cleanup)
}

export function emit(userId: string, event: string, data: unknown): void {
  const set = clients.get(userId)
  if (!set?.size) return
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const res of [...set]) {
    try {
      res.write(payload)
    } catch {
      set.delete(res)
    }
  }
}

export function connectedUsers(): number {
  return clients.size
}
