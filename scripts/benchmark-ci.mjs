import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'

const directory = await mkdtemp(path.join(tmpdir(), 'novelsite-benchmark-'))
const socket = createServer()
await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve))
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const child = spawn(process.execPath, ['--import', './server/seed-loader.mjs', './server/src/index.ts'], {
  cwd: path.resolve(import.meta.dirname, '..'), windowsHide: true,
  env: { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), DB_FILE: path.join(directory, 'test.db'), UPLOAD_DIR: path.join(directory, 'uploads'), AUTO_SEED: 'true', DISABLE_JOBS: 'true', SEED_COMMENT_SCOPE: 'first', RATE_LIMIT_MAX: '100000', LOG_LEVEL: 'error', RESEND_API_KEY: '', MAIL_FROM: '', EMAIL_VERIFICATION_REQUIRED: 'false' },
  stdio: ['ignore', 'ignore', 'pipe'],
})
let output = ''
async function mixedReaders() {
  const times = []
  const failures = []
  const concurrency = 4
  await Promise.all(Array.from({ length: concurrency }, async () => {
    const name = 'bench_' + randomUUID().slice(0, 8)
    const account = await fetch(base + '/api/v1/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle: name, name, password: randomUUID() }),
    })
    if (!account.ok) throw new Error('Benchmark registration failed: ' + account.status)
    const { token } = (await account.json()).data
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' }
    const sample = async (endpoint, method = 'GET', body) => {
      const start = performance.now()
      const response = await fetch(base + '/api/v1/' + endpoint, {
        method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
      })
      const result = await response.json()
      times.push(performance.now() - start)
      if (!response.ok) failures.push([endpoint, response.status, result.error?.code])
      return result.data
    }
    await sample('me/shelf/b1', 'POST')
    for (let index = 0; index < 12; index++) {
      const chapterId = 'b1-c' + (index + 1)
      await sample('chapters/' + chapterId + '/view', 'POST')
      await sample('me/progress/b1', 'PUT', { chapterId, percent: 40 })
      await sample('me/library')
      const data = await sample('me/discovery')
      if (data && data.resume?.chapterId !== chapterId) throw new Error('Inconsistent resume position')
      await sample('notifications/inbox')
      await sample('rankings?type=hot&limit=20')
    }
  }))
  times.sort((left,right) => left - right)
  const p95Ms = Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(2))
  const p99Ms = Number(times[Math.ceil(times.length * 0.99) - 1].toFixed(2))
  console.log(JSON.stringify({ kind: 'mixed-readers', concurrency, requests: times.length, p95Ms, p99Ms, failures: failures.length }))
  if (failures.length || p95Ms >= 200) throw new Error('Mixed reader benchmark failed: ' + JSON.stringify(failures.slice(0, 3)))
}
child.stderr.on('data', (data) => { output = (output + data).slice(-4000) })
try {
  let ready = false
  for (let attempt = 0; attempt < 160; attempt++) {
    ready = await fetch(base + '/api/ready').then((response) => response.json()).then((payload) => payload.data?.ready).catch(() => false)
    if (ready) break
    if (child.exitCode !== null) throw new Error(output)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!ready) throw new Error('Benchmark API did not start: ' + output)
  const benchmark = spawn(process.execPath, ['scripts/api-benchmark.mjs'], {
    cwd: path.resolve(import.meta.dirname, '..'), windowsHide: true,
    env: { ...process.env, BENCHMARK_URL: base, BENCHMARK_CONCURRENCY: '4', BENCHMARK_ENFORCE: 'true' }, stdio: 'inherit',
  })
  const code = await new Promise((resolve) => benchmark.once('exit', resolve))
  if (code !== 0) throw new Error('Performance baseline failed')
  await mixedReaders()
  const metrics = await fetch(base + '/api/metrics').then((response) => response.json())
  if (metrics.data.business.sqliteBusy || metrics.data.requests.errors5xx) throw new Error('SQLite contention or server errors during benchmark')
} finally {
  if (child.exitCode === null) await new Promise((resolve) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
    child.once('exit', () => { clearTimeout(timer); resolve() })
    child.kill('SIGTERM')
  })
  await rm(directory, { recursive: true, force: true })
}
