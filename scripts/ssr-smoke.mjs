/**
 * SSR 冒烟测试：启动构建产物，检查真实 HTML 是否包含正文与 meta。
 * 用法：pnpm build && pnpm test:ssr
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const root = path.resolve(import.meta.dirname, '..')
const port = 4100 + Math.floor(Math.random() * 500)
const base = `http://127.0.0.1:${port}`
const apiPort = port + 1000
const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-ssr-'))
let failure = ''
const requestIds = []
const requestPaths = []
const proxy = createServer((incoming, outgoing) => {
  requestIds.push(incoming.headers['x-request-id'])
  requestPaths.push(incoming.url)
  if (failure === 'timeout') return
  if (failure === 'invalid-json') {
    outgoing.writeHead(200, { 'content-type': 'application/json' })
    outgoing.end('{')
    return
  }
  if (failure === 'all' || (failure === 'reviews' && incoming.url.includes('/reviews'))) {
    outgoing.writeHead(500, { 'content-type': 'application/json' })
    outgoing.end(JSON.stringify({ error: { message: 'test outage' } }))
    return
  }
  const upstream = request({ hostname: '127.0.0.1', port: apiPort, path: incoming.url, headers: incoming.headers }, (response) => {
    outgoing.writeHead(response.statusCode, response.headers)
    response.pipe(outgoing)
  })
  upstream.on('error', () => { outgoing.writeHead(502); outgoing.end() })
  incoming.pipe(upstream)
})
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
const apiUrl = `http://127.0.0.1:${proxy.address().port}`
const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1', API_URL: apiUrl }
const log = []
const api = spawn(process.execPath, ['--import', './server/seed-loader.mjs', './server/src/index.ts'], {
  cwd: root,
  env: { ...process.env, NODE_ENV: 'test', PORT: String(apiPort), HOST: '127.0.0.1', DB_FILE: path.join(directory, 'test.db'), UPLOAD_DIR: path.join(directory, 'uploads'), AUTO_SEED: 'true', DISABLE_JOBS: 'true', SEED_COMMENT_SCOPE: 'first', RATE_LIMIT_MAX: '10000' },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
api.stdout.on('data', (data) => log.push(data.toString()))
api.stderr.on('data', (data) => log.push(data.toString()))

const child = spawn(process.execPath, ['node_modules/@react-router/serve/bin.js', './build/server/index.js'], {
  cwd: root,
  env,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout.on('data', (d) => log.push(d.toString()))
child.stderr.on('data', (d) => log.push(d.toString()))

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${apiPort}/api/health`)
      if (res.ok && (await fetch(`${base}/settings`)).ok) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`SSR server timeout\n${log.join('').slice(-3000)}`)
}

async function checkError(pathname, status, dataRequest = false) {
  const res = await fetch(`${base}${pathname}`, { headers: { 'x-request-id': 'ssr-error-test' } })
  const html = await res.text()
  assert.equal(res.status, status, pathname)
  assert.ok(res.headers.get('cache-control')?.includes('no-store'), pathname)
  assert.ok(!html.includes('s-maxage=300'))
  if (!dataRequest) assert.ok(html.includes(status === 404 ? '内容不存在' : '服务暂时不可用'))
  console.log(`✓ ${pathname} ${status} no-store`)
}

async function stop(childProcess) {
  if (childProcess.exitCode !== null) return
  await new Promise((resolve) => {
    const timer = setTimeout(() => childProcess.kill('SIGKILL'), 1500)
    childProcess.once('exit', () => { clearTimeout(timer); resolve() })
    childProcess.kill('SIGTERM')
  })
}

async function check(pathname, mustContain, forbidden = []) {
  const res = await fetch(`${base}${pathname}`)
  const html = await res.text()
  if (res.status !== 200) throw new Error(`${pathname} -> ${res.status}`)
  const csp = res.headers.get('content-security-policy')
  assert.ok(csp?.includes("frame-ancestors 'none'") && csp.includes("'sha256-") && csp.includes("'nonce-"), pathname + ' CSP')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  assert.ok(!/<script(?![^>]*nonce=)[^>]*>window\.__reactRouterContext\.streamController/.test(html), pathname + ' stream nonce')
  for (const text of forbidden) {
    if (html.includes(text)) throw new Error(`${pathname} unexpected: ${text}`)
  }
  for (const text of mustContain) {
    if (!html.includes(text)) throw new Error(`${pathname} missing: ${text}`)
  }
  if (html.includes('ReferenceError')) throw new Error(`${pathname} contains ReferenceError`)
  console.log(`✓ ${pathname} ${html.length} bytes`)
}

try {
  await waitForServer()
  requestIds.length = 0
  const traced = await fetch(base, { headers: { 'x-request-id': 'ssr-trace-test' } })
  assert.equal(traced.status, 200)
  await traced.text()
  assert.equal(requestIds.length, 1)
  assert.ok(requestIds.every((id) => id === 'ssr-trace-test'))
  assert.deepEqual(requestPaths, ['/api/v1/home'])
  await check('/', ['<title>', '有男不玩ML', '热门连载'])
  await check('/browse', ['<title>', '分类书库'])
  requestPaths.length = 0
  await check('/browse?page=2', ['分类书库'])
  assert.equal(requestPaths.length, 1)
  assert.equal(new URL(requestPaths[0], apiUrl).searchParams.get('page'), '2')
  assert.equal(new URL(requestPaths[0], apiUrl).searchParams.get('pageSize'), '24')
  requestPaths.length = 0
  await check('/book/b1', ['青崖白鹿', '书评', '段评精选'], ['相关动态'])
  assert.equal(requestPaths.filter((pathname) => pathname.includes('/chapters')).length, 1)
  assert.ok(!requestPaths.some((pathname) => pathname.startsWith('/api/v1/users')))
  await check('/read/b1/b1-c1', ['第一章 山中一日'])
  await check('/community', ['主题书单', '创建书单'], ['热门话题', '发布动态'])
  await check('/community?tab=feed', ['主题书单'], ['热门话题', '发布动态'])
  await check('/u/u_me', ['书评', '书单'], ['还没有发布动态'])
  await check('/search?q=b1', ['作品', '书单'], ['没有找到相关动态', '用户 / 动态'])
  await checkError('/book/missing-book', 404)
  await checkError('/read/wrong-book/b1-c1', 404)
  await checkError('/u/missing-user', 404)
  failure = 'reviews'
  const degraded = await fetch(`${base}/book/b1`)
  assert.equal(degraded.status, 200)
  assert.ok(degraded.headers.get('cache-control')?.includes('no-store'))
  assert.ok((await degraded.text()).includes('青崖白鹿'))
  failure = 'all'
  for (const pathname of ['/', '/browse', '/ranking', '/book/b1', '/read/b1/b1-c1', '/u/u_me']) await checkError(pathname, 503)
  await checkError('/browse.data', 503, true)
  failure = 'invalid-json'
  await checkError('/', 503)
  failure = 'timeout'
  await checkError('/', 503)
  console.log('SSR smoke passed')
} finally {
  await stop(child)
  await stop(api)
  proxy.closeAllConnections()
  await new Promise((resolve) => proxy.close(resolve))
  rmSync(directory, { recursive: true, force: true })
}
