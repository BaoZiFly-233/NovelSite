import type { ServerResponse } from 'node:http'

import { config } from '../config.ts'
import { HttpError } from './http.ts'

interface StreamClient {
  res: ServerResponse
  sessionId: string | null
  cleanup: () => void
}

/** 极简 SSE 广播器：每个用户可保持多条连接（多标签页），并关联会话以便注销时立即断开。 */
const clients = new Map<string, Set<StreamClient>>()
let connectionCount = 0
let closing = false

export function subscribe(userId: string, res: ServerResponse, sessionId: string | null = null): void {
  if (closing) throw new HttpError(503, '服务正在重启，请稍后重连', 'SERVER_SHUTTING_DOWN')
  if (res.destroyed || res.writableEnded) return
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
  if (res.destroyed || res.writableEnded) return

  if (!set) {
    set = new Set()
    clients.set(userId, set)
  }

  let cleaned = false
  const client: StreamClient = { res, sessionId, cleanup }
  set.add(client)
  connectionCount += 1

  const heartbeat = setInterval(() => {
    try {
      if (res.destroyed || res.writableEnded || !res.write(': ping\n\n')) {
        cleanup()
        res.destroy()
      }
    } catch {
      cleanup()
      res.destroy()
    }
  }, 25_000)
  heartbeat.unref()

  function cleanup() {
    if (cleaned) return
    cleaned = true
    clearInterval(heartbeat)
    const current = clients.get(userId)
    if (current?.delete(client)) connectionCount -= 1
    if (current && current.size === 0) clients.delete(userId)
  }

  res.on('close', cleanup)
  res.on('error', () => {
    cleanup()
    res.destroy()
  })
}

export function closeSessionStreams(sessionId: string): void {
  if (!sessionId) return
  for (const connections of [...clients.values()]) {
    for (const client of [...connections]) {
      if (client.sessionId === sessionId) {
        client.cleanup()
        client.res.end()
      }
    }
  }
}

export function closeUserStreams(userId: string, exceptSessionId?: string | null): void {
  const connections = clients.get(userId)
  if (!connections?.size) return
  for (const client of [...connections]) {
    if (exceptSessionId && client.sessionId === exceptSessionId) continue
    client.cleanup()
    client.res.end()
  }
}

export function closeAllStreams(): void {
  closing = true
  for (const connections of [...clients.values()]) {
    for (const client of [...connections]) {
      client.cleanup()
      client.res.end()
    }
  }
}

export function emit(userId: string, event: string, data: unknown): void {
  const set = clients.get(userId)
  if (!set?.size) return
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const client of [...set]) {
    try {
      if (client.res.destroyed || client.res.writableEnded || !client.res.write(payload)) {
        client.cleanup()
        client.res.destroy()
      }
    } catch {
      client.cleanup()
      client.res.destroy()
    }
  }
}

export function connectedUsers(): number {
  return clients.size
}
