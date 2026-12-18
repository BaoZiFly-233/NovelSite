import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, copyFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-preview-'))
const library = process.env.HAIFENG_LIBRARY
const previewDatabase = path.join(directory, 'preview.db')
const previewPassword = 'demo1234'
if (library) {
  copyFileSync(path.join(library, 'library.db'), previewDatabase)
  cpSync(path.join(library, 'uploads'), path.join(directory, 'uploads'), { recursive: true })
  process.env.DB_FILE = previewDatabase
  process.env.NODE_ENV = 'test'
  const { run, closeDatabase, transaction } = await import('../server/src/db/client.ts')
  const { hashPassword } = await import('../server/src/lib/auth.ts')
  const now = new Date().toISOString()
  try {
    transaction(() => {
      for (const [id, handle, role, name] of [
        ['u_me', 'banzhan', 'reader', '预览读者'],
        ['u_a1', 'qingya', 'author', '预览作者'],
        ['u_admin', 'admin', 'admin', '预览管理员'],
      ]) {
        const { hash, salt } = hashPassword(previewPassword)
        run(`INSERT INTO users(id,handle,role,name,password_hash,password_salt,joined_at,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?)`, id, handle, role, name, hash, salt, now, now, now)
      }
    })
  } finally {
    closeDatabase()
  }
  console.log('本地预览账号：读者 banzhan，作者 qingya，管理员 admin。')
}
const host = process.env.PREVIEW_HOST ?? '127.0.0.1'
if (!['127.0.0.1', '127.0.0.2'].includes(host)) throw new Error('隔离预览只允许本机回环地址')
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
    outgoing.end(JSON.stringify({ isolated: true, library: library ? 'migrated' : 'fixtures', api, web }))
    return
  }
  const target = /^\/(api|uploads|og|seo)\//.test(incoming.url) || /^\/(sitemap(?:-index|-[0-9]+)?\.xml|robots\.txt|rss\.xml|feed\.json)(?:\?|$)/.test(incoming.url) ? api : web
  const upstream = request({ hostname: host, port: target, path: incoming.url, method: incoming.method, headers: incoming.headers }, (response) => {
    // 保留阅读页原有缓存头，供 Service Worker 离线缓存验证；其它 SSR 页面仍强制 no-store 避免测试间串数据。
    if (target === web && !incoming.url.startsWith('/assets/') && !/^\/read\/[^/]+\/[^/]+(?:\?|$)/.test(incoming.url)) response.headers['cache-control'] = 'no-store'
    outgoing.writeHead(response.statusCode, response.headers)
    response.pipe(outgoing)
  })
  upstream.on('error', () => { outgoing.writeHead(502); outgoing.end() })
  outgoing.on('close', () => upstream.destroy())
  incoming.on('aborted', () => upstream.destroy())
  incoming.pipe(upstream)
})

start(['--import', './server/seed-loader.mjs', './server/src/index.ts'], api, {
  NODE_ENV: 'test', AUTO_SEED: library ? 'false' : 'true', DB_FILE: previewDatabase,
  RESEND_API_KEY: '', MAIL_FROM: '', EMAIL_VERIFICATION_REQUIRED: '',
  UPLOAD_DIR: path.join(directory, 'uploads'), CORS_ORIGINS: base, PUBLIC_SITE_URL: base,
  PUBLIC_API_URL: base,
  DEMO_PASSWORD: previewPassword, RATE_LIMIT_MAX: '2000',
})
start(['node_modules/@react-router/serve/bin.js', './build/server/index.js'], web, {
  NODE_ENV: 'production', API_URL: `http://${host}:${api}`, PUBLIC_SITE_URL: base, PUBLIC_API_URL: base,
})
for (let attempt = 0; attempt < 100; attempt++) {
  const healthy = await fetch(`http://${host}:${api}/api/health`).then((response) => response.ok).catch(() => false)
  if (healthy && await fetch(`http://${host}:${web}/`).then((response) => response.ok).catch(() => false)) {
    await new Promise((resolve, reject) => {
      proxy.once('error', reject)
      proxy.listen(port, host, resolve)
    })
    console.log(base, directory)
    break
  }
  if (attempt === 99) throw new Error('预览启动超时')
  await new Promise((resolve) => setTimeout(resolve, 200))
}
