import { createServer } from 'node:http'
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { HfError, toHfError } from './errors.mjs'
import { CONTROL_APP_ID } from './constants.mjs'

const HTML_FILE = path.join(import.meta.dirname, 'control.html')

function hash(value) {
  return createHash('sha256').update(String(value ?? '')).digest()
}

function safeEqual(a, b) {
  return timingSafeEqual(hash(a), hash(b))
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...extraHeaders,
  })
  res.end(body)
}

function sendText(res, status, body, contentType, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...extraHeaders,
  })
  res.end(body)
}

function readJsonBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(new HfError('INVALID_REQUEST', '请求体过大', { exitCode: 2, httpStatus: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) return resolve({})
      try {
        const value = JSON.parse(text)
        if (!value || typeof value !== 'object' || Array.isArray(value)) return reject(new HfError('INVALID_REQUEST', '请求 JSON 必须为对象', { exitCode: 2, httpStatus: 400 }))
        resolve(value)
      } catch {
        reject(new HfError('INVALID_REQUEST', 'JSON 格式错误', { exitCode: 2, httpStatus: 400 }))
      }
    })
    req.on('error', reject)
  })
}

const ROUTE_ACTIONS = {
  '/_control/up': ['up'],
  '/_control/stop': ['stop', 'down'],
  '/_control/refresh': ['refresh', 'sync'],
  '/_control/restart': ['restart'],
  '/_control/service': ['start', 'stop', 'restart'],
  '/_control/verify': ['verify'],
  '/_control/switch': ['switch', 'switch-snapshot'],
  '/_control/rollback': ['rollback'],
  '/_control/delete-run': ['delete-run', 'cleanup'],
  '/_control/build': ['build', 'force-build'],
  '/_control/diagnose': ['diagnose', 'doctor'],
  '/_control/config': ['save', 'create', 'import', 'reset', 'setActive', 'export'],
}

function validateAction(pathname, body) {
  const allowed = ROUTE_ACTIONS[pathname]
  if (!allowed) return
  const action = body.action
  if (action === undefined) {
    if (pathname === '/_control/service') throw new HfError('INVALID_ACTION', '缺少服务操作类型', { exitCode: 2, httpStatus: 400 })
    if (pathname === '/_control/config') body.action = 'save'
    return
  }
  if (typeof action !== 'string' || !allowed.includes(action)) {
    throw new HfError('INVALID_ACTION', `操作类型不匹配：${String(action)}`, { exitCode: 2, httpStatus: 400, recovery: { command: 'hf ui', message: `允许的操作：${allowed.join(', ')}` } })
  }
}

function requireServiceName(body) {
  const service = String(body.service ?? '')
  if (!['api', 'ssr', 'gateway'].includes(service)) throw new HfError('INVALID_ACTION', `未知服务：${service}`, { exitCode: 2, httpStatus: 400 })
  return service
}

export async function startControlServer(core, options = {}) {
  const active = core.configStore.active()
  const profile = active.profile
  const port = Number(options.port ?? profile.controlPort ?? 6009)
  const lan = profile.advanced?.lanEnabled === true
  const host = lan ? profile.advanced.lanBind : '127.0.0.1'
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    if (!lan || !profile.advanced?.lanPassword) {
      throw new HfError('CONFIG_INVALID', '控制中心默认只允许监听 127.0.0.1；LAN 访问必须单独启用并设置独立访问密码', { exitCode: 2, httpStatus: 400 })
    }
  }
  const token = core.store.getOrCreateToken()
  const formattedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  const boundOrigin = `http://${formattedHost}:${port}`
  const localOrigin = `http://127.0.0.1:${port}`
  const localOriginAlt = `http://localhost:${port}`
  const allowedOrigins = new Set([localOrigin, localOriginAlt, boundOrigin])
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `${formattedHost}:${port}`])
  const subscribers = new Set()
  let lastJobSignature = ''
  let jobPoll = null

  function appendControlLog(entry) {
    try { core.store.appendLog('control', entry) } catch {}
  }

  async function tryExisting() {
    try {
      const response = await fetch(`${boundOrigin}/_control/ping`, { signal: AbortSignal.timeout(1200) })
      if (!response.ok) return null
      const payload = await response.json()
      if (payload?.app !== CONTROL_APP_ID) return null
      return payload
    } catch { return null }
  }

  function clientAllowed(req) {
    if (!lan) return true
    const password = String(req.headers['x-hf-password'] ?? '')
    if (password && safeEqual(password, profile.advanced.lanPassword)) return true
    const authorization = req.headers.authorization
    if (typeof authorization === 'string' && authorization.startsWith('Basic ')) {
      try {
        const decoded = Buffer.from(authorization.slice(6), 'base64').toString('utf8')
        const supplied = decoded.slice(decoded.indexOf(':') + 1)
        if (supplied && safeEqual(supplied, profile.advanced.lanPassword)) return true
      } catch {}
    }
    return false
  }

  function validatePost(req, pathname, body) {
    const origin = req.headers.origin
    const secFetchSite = req.headers['sec-fetch-site']
    if (secFetchSite && !['same-origin', 'none'].includes(String(secFetchSite))) {
      throw new HfError('FORBIDDEN', '拒绝跨站控制中心请求', { exitCode: 4, httpStatus: 403 })
    }
    if (origin && !allowedOrigins.has(origin)) {
      throw new HfError('FORBIDDEN', '控制中心仅允许同源修改请求', { exitCode: 4, httpStatus: 403 })
    }
    const contentType = String(req.headers['content-type'] ?? '').toLowerCase()
    if (!contentType.startsWith('application/json')) {
      throw new HfError('UNSUPPORTED_MEDIA', 'POST 请求必须使用 application/json', { exitCode: 2, httpStatus: 415 })
    }
    const suppliedToken = String(req.headers['x-hf-token'] ?? '')
    if (!suppliedToken || !safeEqual(suppliedToken, token)) {
      throw new HfError('UNAUTHORIZED', '缺少或错误的本机控制令牌', { exitCode: 2, httpStatus: 401, recovery: 'hf ui' })
    }
    if (!clientAllowed(req)) {
      throw new HfError('UNAUTHORIZED', 'LAN 访问缺少独立访问密码', { exitCode: 2, httpStatus: 401 })
    }
    validateAction(pathname, body)
  }

  function broadcast(event, payload) {
    if (!subscribers.size) return
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
    for (const res of [...subscribers]) {
      try { res.write(frame) } catch { subscribers.delete(res) }
    }
  }

  const server = createServer(async (req, res) => {
    const started = performance.now()
    const method = (req.method ?? 'GET').toUpperCase()
    let pathname = '/'
    let status = 500
    let logged = false
    const finishLog = () => {
      if (logged) return
      logged = true
      const ms = Math.round((performance.now() - started) * 100) / 100
      if (method !== 'GET' || status >= 400) appendControlLog({ level: status >= 400 ? 'warn' : 'info', message: `control ${method} ${pathname} ${status} ${ms}ms` })
    }
    try {
      res.setHeader('x-content-type-options', 'nosniff')
      res.setHeader('referrer-policy', 'no-referrer')
      const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim() : ''
      if (rawHost && !allowedHosts.has(rawHost.toLowerCase())) {
        throw new HfError('FORBIDDEN', '拒绝非本机或未授权 Host 访问控制中心', { exitCode: 4, httpStatus: 403 })
      }
      let url
      try {
        url = new URL(req.url ?? '/', boundOrigin)
      } catch {
        throw new HfError('INVALID_REQUEST', '请求地址不合法', { exitCode: 2, httpStatus: 400 })
      }
      pathname = url.pathname
      if (method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); res.end(); status = 204; return }
      if (method === 'GET' && pathname === '/_control/ping') {
        sendJson(res, 200, { app: CONTROL_APP_ID, schemaVersion: 1, pid: process.pid })
        status = 200
        return
      }
      if (!clientAllowed(req)) {
        if (method === 'GET' && pathname === '/') {
          sendText(res, 401, '需要 LAN 访问密码', 'text/plain; charset=utf-8', { 'www-authenticate': 'Basic realm="Haifeng Control"' })
          status = 401
          return
        }
        throw new HfError('UNAUTHORIZED', 'LAN 访问缺少独立访问密码', { exitCode: 2, httpStatus: 401 })
      }
      if ((method === 'GET' || method === 'HEAD') && pathname === '/') {
        const html = readFileSync(HTML_FILE, 'utf8')
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-length': Buffer.byteLength(html),
          'cache-control': 'no-store',
          'x-frame-options': 'DENY',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data: http://127.0.0.1:* http://localhost:*; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        })
        res.end(method === 'HEAD' ? undefined : html)
        status = 200
        return
      }
      if (method === 'GET' && pathname === '/_control/status') {
        const payload = await core.getStatusDetailed()
        sendJson(res, 200, payload)
        status = 200
        return
      }
      if (method === 'GET' && pathname === '/_control/config') {
        sendJson(res, 200, core.configSnapshot())
        status = 200
        return
      }
      if (method === 'GET' && pathname === '/_control/logs') {
        const service = url.searchParams.get('service') || undefined
        if (service && !/^[a-z0-9_-]+$/i.test(service)) throw new HfError('INVALID_REQUEST', '日志服务名不合法', { exitCode: 2, httpStatus: 400 })
        const level = url.searchParams.get('level') || undefined
        if (level && !['debug', 'info', 'warn', 'error'].includes(level)) throw new HfError('INVALID_REQUEST', '日志级别不合法', { exitCode: 2, httpStatus: 400 })
        const requestId = url.searchParams.get('requestId') || undefined
        const limit = Math.max(1, Math.min(5000, Number(url.searchParams.get('limit')) || 200))
        const logs = core.logs({ service: service || undefined, level, requestId, limit })
        if (url.searchParams.get('download') === '1') {
          const allLogs = core.logs({ service: service || undefined, level, requestId, limit: 100000 })
          const body = allLogs.map(entry => JSON.stringify(entry)).join('\n') + (allLogs.length ? '\n' : '')
          sendText(res, 200, body, 'application/x-ndjson; charset=utf-8', { 'content-disposition': `attachment; filename="hf-logs-${Date.now()}.jsonl"` })
        } else {
          sendJson(res, 200, { logs })
        }
        status = 200
        return
      }
      if (method === 'GET' && pathname === '/_control/snapshot-detail') {
        const id = url.searchParams.get('id') || undefined
        const detail = await core.snapshotDetail({ id })
        sendJson(res, 200, detail)
        status = 200
        return
      }
      if (method === 'GET' && pathname === '/_control/events') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-store, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        })
        res.write(`retry: 2000\n\n`)
        subscribers.add(res)
        const send = async () => {
          if (res.writableEnded) { subscribers.delete(res); return }
          try {
            const statusPayload = await core.getStatusDetailed()
            res.write(`event: status\ndata: ${JSON.stringify(statusPayload)}\n\n`)
          } catch {}
        }
        void send()
        const heartbeat = setInterval(() => {
          if (res.writableEnded) { clearInterval(heartbeat); subscribers.delete(res); return }
          try { res.write(`: keep-alive ${Date.now()}\n\n`) } catch { clearInterval(heartbeat); subscribers.delete(res) }
        }, 15000)
        heartbeat.unref?.()
        req.on('close', () => { clearInterval(heartbeat); subscribers.delete(res) })
        status = 200
        return
      }
      if (method === 'POST') {
        if (!ROUTE_ACTIONS[pathname]) throw new HfError('NOT_FOUND', `控制接口不存在：${pathname}`, { exitCode: 2, httpStatus: 404 })
        const body = await readJsonBody(req)
        validatePost(req, pathname, body)
        let result
        if (pathname === '/_control/up') {
          const up = await core.runUp({ autoPorts: body.autoPorts === true, refresh: body.refresh === true, forceBuild: body.forceBuild === true })
          result = core.agentUpPayload(up)
        } else if (pathname === '/_control/stop') {
          result = await core.runDown()
        } else if (pathname === '/_control/refresh') {
          result = await core.startBackgroundSync()
          sendJson(res, 202, result)
          status = 202
          return
        } else if (pathname === '/_control/restart') {
          result = await core.restartAll({ autoPorts: body.autoPorts === true, forceBuild: body.forceBuild === true })
          result = { status: 'ready', ...core.agentUpPayload({ ...result, profileName: result.profileName ?? core.configStore.active().activeProfile, snapshot: result.snapshot, state: result }) }
        } else if (pathname === '/_control/service') {
          const service = requireServiceName(body)
          if (body.action === 'restart') result = await core.restartService(service)
          else if (body.action === 'stop') result = await core.stopService(service)
          else result = await core.startService(service)
          result = { status: 'ok', service, action: body.action, state: result }
        } else if (pathname === '/_control/verify') {
          result = await core.verifySnapshot(body.id, { force: true })
        } else if (pathname === '/_control/switch') {
          if (!body.id) throw new HfError('INVALID_REQUEST', '缺少快照 id', { exitCode: 2, httpStatus: 400 })
          result = await core.switchSnapshot(String(body.id))
        } else if (pathname === '/_control/rollback') {
          result = await core.rollbackSnapshot()
        } else if (pathname === '/_control/delete-run') {
          result = await core.deleteTemporaryRuns()
        } else if (pathname === '/_control/build') {
          result = await core.forceBuild({ restart: body.restart !== false })
        } else if (pathname === '/_control/diagnose') {
          result = await core.doctor()
        } else if (pathname === '/_control/config') {
          result = await core.updateConfig(body)
        }
        sendJson(res, 200, result)
        status = 200
        return
      }
      throw new HfError('NOT_FOUND', `控制接口不存在：${method} ${pathname}`, { exitCode: 2, httpStatus: 404 })
    } catch (error) {
      const hf = toHfError(error)
      status = hf.httpStatus
      if (!res.headersSent) sendJson(res, status, hf.toJSON())
      else try { res.end() } catch {}
      if (status >= 500) appendControlLog({ level: 'error', message: `control ${method} ${pathname} 失败：${hf.message}` })
    } finally {
      finishLog()
    }
  })

  // EventBus 订阅：将核心动作事件广播给 SSE 客户端。
  const unsubscribeBus = core.events.subscribe(event => {
    const { type, time: _time, ...payload } = event
    broadcast(type, payload)
  })

  return await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve())
  }).catch(async (error) => {
    if (error?.code === 'EADDRINUSE') {
      const existing = await tryExisting()
      if (existing) return { alreadyRunning: true }
      throw new HfError('PORT_IN_USE', `控制中心端口 ${port} 已被其它进程占用`, { exitCode: 2, httpStatus: 409, recovery: { command: 'hf ui', message: '修改控制中心端口或关闭占用进程' } })
    }
    throw error
  }).then(async (maybe) => {
    if (maybe && maybe.alreadyRunning) {
      unsubscribeBus()
      if (jobPoll) clearInterval(jobPoll)
      return { alreadyRunning: true, port, url: `${boundOrigin}/#token=${encodeURIComponent(token)}`, token }
    }
    jobPoll = setInterval(() => {
      if (!subscribers.size) return
      const job = core.store.readSyncJob()
      const signature = job ? JSON.stringify(job) : ''
      if (signature && signature !== lastJobSignature) {
        lastJobSignature = signature
        broadcast('job', { job })
      }
    }, 600)
    jobPoll.unref?.()
    appendControlLog({ level: 'info', message: `control server listening on ${host}:${port}` })
    return {
      alreadyRunning: false,
      server,
      port,
      host,
      url: `${boundOrigin}/#token=${encodeURIComponent(token)}`,
      token,
      close: () => new Promise(resolve => {
        unsubscribeBus()
        if (jobPoll) clearInterval(jobPoll)
        for (const res of subscribers) try { res.end() } catch {}
        subscribers.clear()
        server.close(() => resolve())
        server.closeAllConnections?.()
      }),
    }
  })
}
