/**
 * SSR 冒烟测试：启动构建产物，检查真实 HTML 是否包含正文与 meta。
 * 用法：pnpm build && pnpm test:ssr
 */
import { spawn } from 'node:child_process'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const port = 4100 + Math.floor(Math.random() * 500)
const base = `http://127.0.0.1:${port}`
const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1' }
const log = []

const child = spawn(process.execPath, ['node_modules/@react-router/serve/bin.js', './build/server/index.js'], {
  cwd: root,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout.on('data', (d) => log.push(d.toString()))
child.stderr.on('data', (d) => log.push(d.toString()))

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(base)
      if (res.ok) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`SSR server timeout\n${log.join('').slice(-3000)}`)
}

async function check(pathname, mustContain) {
  const res = await fetch(`${base}${pathname}`)
  const html = await res.text()
  if (res.status !== 200) throw new Error(`${pathname} -> ${res.status}`)
  for (const text of mustContain) {
    if (!html.includes(text)) throw new Error(`${pathname} missing: ${text}`)
  }
  if (html.includes('ReferenceError')) throw new Error(`${pathname} contains ReferenceError`)
  console.log(`✓ ${pathname} ${html.length} bytes`)
}

try {
  await waitForServer()
  await check('/', ['<title>', '有男不玩ML', '热门连载'])
  await check('/browse', ['<title>', '分类书库'])
  await check('/book/b1', ['青崖白鹿'])
  await check('/read/b1/b1-c1', ['第一章 山中一日'])
  await check('/community', ['社区'])
  console.log('SSR smoke passed')
} finally {
  child.kill('SIGTERM')
  setTimeout(() => child.kill('SIGKILL'), 500).unref()
}
