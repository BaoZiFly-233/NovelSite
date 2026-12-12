import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:net'

const directory = await mkdtemp(path.join(tmpdir(), 'novelsite-benchmark-'))
const socket = createServer()
await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve))
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const child = spawn(process.execPath, ['--import', './server/seed-loader.mjs', './server/src/index.ts'], {
  cwd: path.resolve(import.meta.dirname, '..'), windowsHide: true,
  env: { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), DB_FILE: path.join(directory, 'test.db'), UPLOAD_DIR: path.join(directory, 'uploads'), AUTO_SEED: 'true', DISABLE_JOBS: 'true', SEED_COMMENT_SCOPE: 'first', RATE_LIMIT_MAX: '100000', LOG_LEVEL: 'error' },
  stdio: ['ignore', 'ignore', 'pipe'],
})
let output = ''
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
