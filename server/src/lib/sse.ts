import type { ServerResponse } from 'node:http'

import { config } from '../config.ts'
import { HttpError } from './http.ts'

/** 极简 SSE 广播器：每个用户可保持多条连接（多标签页）。 */
const clients = new Map<string, Set<ServerResponse>>()
let connectionCount = 0
let closing = false

export function subscribe(userId: string, res: ServerResponse): void {
  if (closing) throw new HttpError(503, '服务正在重启，请稍后重连', 'SERVER_SHUTTING_DOWN')
  let set = clients.get(userId)
  if ((set?.size ?? 0) >= 5 || connectionCount >= config.sseMaxConnections) {
    throw new HttpError(429, '实时通知连接数已达上限', 'SSE_CONNECTION_LIMIT')
  }
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })
  res.write(`event: connected\ndata: ${JSON.stringify({ userId, at: new Date().toISOString() })}\n\n`)

  if (!set) {
    set = new Set()
    clients.set(userId, set)
  }
  set.add(res)
  connectionCount += 1

  const heartbeat = setInterval(() => {
    try {
      if (!res.write(': ping\n\n')) res.destroy()
    } catch {
      cleanup()
      res.destroy()
    }
  }, 25_000)
  heartbeat.unref()

  function cleanup() {
    clearInterval(heartbeat)
    const current = clients.get(userId)
    if (current?.delete(res)) connectionCount -= 1
    if (current && current.size === 0) clients.delete(userId)
  }

  res.on('close', cleanup)
  res.on('error', () => {
    cleanup()
    res.destroy()
  })
}

export function closeAllStreams(): void {
  closing = true
  for (const connections of [...clients.values()]) {
    for (const res of [...connections]) res.end()
  }
}

export function emit(userId: string, event: string, data: unknown): void {
  const set = clients.get(userId)
  if (!set?.size) return
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const res of [...set]) {
    try {
      if (!res.write(payload)) res.destroy()
    } catch {
      res.destroy()
    }
  }
}

export function connectedUsers(): number {
  return clients.size
}
