import { createServer, request } from 'node:http'

const host = '127.0.0.1'
const port = Number(process.env.HF_GATEWAY_PORT ?? 6034)
const apiPort = Number(process.env.HF_API_PORT ?? port + 1)
const ssrPort = Number(process.env.HF_SSR_PORT ?? port + 2)
const runId = process.env.HF_RUN_ID ?? ''

function log(level, message, extra = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, service: 'gateway', message, ...extra }))
}

function apiRoute(pathname) {
  return /^\/(api|uploads|og|seo)\//.test(pathname) || /^\/(sitemap(?:-index|-[0-9]+)?\.xml|robots\.txt|rss\.xml|feed\.json)(?:\?|$)/.test(pathname)
}

const server = createServer((incoming, outgoing) => {
  let url
  try {
    url = new URL(incoming.url ?? '/', `http://${incoming.headers.host ?? `${host}:${port}`}`)
  } catch {
    const body = JSON.stringify({ error: { code: 'INVALID_REQUEST', message: '请求地址或 Host 头无效' } })
    outgoing.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' })
    outgoing.end(body)
    return
  }
  if (url.pathname === '/__hf/health') {
    const body = JSON.stringify({ ok: true, service: 'gateway', runId, port, apiPort, ssrPort, now: new Date().toISOString() })
    outgoing.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' })
    outgoing.end(body)
    return
  }
  const targetPort = apiRoute(url.pathname) ? apiPort : ssrPort
  const upstream = request({
    hostname: host,
    port: targetPort,
    path: incoming.url,
    method: incoming.method,
    headers: incoming.headers,
  }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers)
    response.pipe(outgoing)
  })
  upstream.on('error', (error) => {
    log('error', 'gateway upstream failed', { targetPort, path: url.pathname, code: error.code ?? 'UPSTREAM_ERROR' })
    if (outgoing.headersSent) { outgoing.destroy(); return }
    const body = JSON.stringify({ error: { code: 'BAD_GATEWAY', message: '预览服务暂时不可用' } })
    outgoing.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' })
    outgoing.end(body)
  })
  outgoing.on('close', () => upstream.destroy())
  incoming.on('aborted', () => upstream.destroy())
  incoming.pipe(upstream)
})

server.keepAliveTimeout = 65_000
server.headersTimeout = 66_000
server.listen(port, host, () => {
  log('info', 'gateway listening', { host, port, apiPort, ssrPort, runId })
})

function shutdown() {
  log('info', 'gateway stopping')
  server.close(() => process.exit(0))
  server.closeAllConnections?.()
  setTimeout(() => process.exit(0), 1500).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
