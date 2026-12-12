import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-preview-'))
const host = '127.0.0.1'
const port = Number(process.env.PREVIEW_PORT ?? 5724)
const api = port + 1
const web = port + 2
const base = `http://${host}:${port}`
const children = []

function start(args, target, env) {
  const child = spawn(process.execPath, args, {
    cwd: path.resolve(import.meta.dirname, '..'),
    windowsHide: true,
    env: { ...process.env, HOST: host, PORT: String(target), ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  children.push(child)
  child.once('exit', (code) => process.exit(code ?? 1))
}

process.on('exit', () => { for (const child of children) child.kill() })
process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))

const proxy = createServer((incoming, outgoing) => {
  if (incoming.url === '/__isolated_preview') {
    outgoing.setHeader('content-type', 'application/json')
    outgoing.end(JSON.stringify({ isolated: true, api, web }))
    return
  }
  const target = /^\/(api|uploads|og|seo)\//.test(incoming.url) || /^\/(sitemap(?:-index|-[0-9]+)?\.xml|robots\.txt|rss\.xml|feed\.json)(?:\?|$)/.test(incoming.url) ? api : web
  const upstream = request({ hostname: host, port: target, path: incoming.url, method: incoming.method, headers: incoming.headers }, (response) => {
    outgoing.writeHead(response.statusCode, response.headers)
    response.pipe(outgoing)
  })
  upstream.on('error', () => { outgoing.writeHead(502); outgoing.end() })
  outgoing.on('close', () => upstream.destroy())
  incoming.on('aborted', () => upstream.destroy())
  incoming.pipe(upstream)
})

start(['--import', './server/seed-loader.mjs', './server/src/index.ts'], api, {
  NODE_ENV: 'test', AUTO_SEED: 'true', DB_FILE: path.join(directory, 'preview.db'),
  UPLOAD_DIR: path.join(directory, 'uploads'), CORS_ORIGINS: base, PUBLIC_SITE_URL: base,
  PUBLIC_API_URL: base,
  DEMO_PASSWORD: 'demo1234', RATE_LIMIT_MAX: '2000',
})
start(['node_modules/@react-router/serve/bin.js', './build/server/index.js'], web, {
  NODE_ENV: 'production', API_URL: `http://${host}:${api}`, PUBLIC_SITE_URL: base, PUBLIC_API_URL: base,
})
for (let attempt = 0; attempt < 100; attempt++) {
  const healthy = await fetch(`http://${host}:${api}/api/health`).then((response) => response.ok).catch(() => false)
  if (healthy && await fetch(`http://${host}:${web}/`).then((response) => response.ok).catch(() => false)) {
    proxy.listen(port, host, () => console.log(base, directory))
    break
  }
  if (attempt === 99) throw new Error('预览启动超时')
  await new Promise((resolve) => setTimeout(resolve, 200))
}
