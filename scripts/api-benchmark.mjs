import { performance } from 'node:perf_hooks'

const base = process.env.BENCHMARK_URL
if (!base) throw new Error('请用 BENCHMARK_URL 指定隔离测试 API 地址')
const total = Math.max(20, Math.min(5000, Number(process.env.BENCHMARK_REQUESTS) || 200))
const concurrency = Math.max(1, Math.min(100, Number(process.env.BENCHMARK_CONCURRENCY) || 8))

for (const pathname of ['/api/v1/home', '/api/v1/books?pageSize=24', '/api/v1/chapters/b1-c1?track=false']) {
  for (let index = 0; index < 5; index++) await (await fetch(base + pathname)).arrayBuffer()
  const timings = []
  let failures = 0
  let busy = 0
  let cursor = 0
  const started = performance.now()
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor++ < total) {
      const requestStarted = performance.now()
      try {
        const response = await fetch(base + pathname, { signal: AbortSignal.timeout(10_000) })
        const body = await response.text()
        if (!response.ok) failures += 1
        if (body.includes('SQLITE_BUSY')) busy += 1
      } catch { failures += 1 }
      timings.push(performance.now() - requestStarted)
    }
  }))
  timings.sort((first, second) => first - second)
  const percentile = (value) => Math.round(timings[Math.min(timings.length - 1, Math.ceil(timings.length * value) - 1)] * 100) / 100
  console.log(JSON.stringify({ path: pathname, requests: total, concurrency, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99), requestsPerSecond: Math.round(total * 1000 / (performance.now() - started)), failures, sqliteBusy: busy }))
  if (failures || busy) process.exitCode = 1
  if (process.env.BENCHMARK_ENFORCE === 'true' && (percentile(0.95) >= Number(process.env.BENCHMARK_P95_MS || 30) || percentile(0.99) >= Number(process.env.BENCHMARK_P99_MS || 80))) process.exitCode = 1
}
