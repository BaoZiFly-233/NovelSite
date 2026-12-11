/** 进程内运行指标：请求量、状态码、耗时、错误、业务计数。 */
const counters = new Map<string, number>()
const statuses = new Map<number, number>()
const latencies: number[] = []
let startedAt = Date.now()

export function incr(key: string, by = 1): void {
  counters.set(key, (counters.get(key) ?? 0) + by)
}

export function recordRequest(method: string, path: string, status: number, ms: number): void {
  incr('requests')
  incr(`method:${method}`)
  statuses.set(status, (statuses.get(status) ?? 0) + 1)
  latencies.push(ms)
  if (latencies.length > 2000) latencies.splice(0, latencies.length - 2000)
  if (status >= 500) incr('errors.5xx')
  else if (status >= 400) incr('errors.4xx')
  if (path.startsWith('/api/v1/')) incr(`route:${path.split('/').slice(0, 5).join('/')}`)
}

function percentile(p: number): number {
  if (!latencies.length) return 0
  const sorted = [...latencies].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0
}

export function metricsSnapshot() {
  const total = latencies.reduce((a, b) => a + b, 0)
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    pid: process.pid,
    memory: process.memoryUsage(),
    requests: {
      total: counters.get('requests') ?? 0,
      errors4xx: counters.get('errors.4xx') ?? 0,
      errors5xx: counters.get('errors.5xx') ?? 0,
      byMethod: Object.fromEntries(
        [...counters.entries()].filter(([k]) => k.startsWith('method:')).map(([k, v]) => [k.slice(7), v]),
      ),
      statuses: Object.fromEntries([...statuses.entries()].sort((a, b) => a[0] - b[0])),
      latencyMs: {
        p50: percentile(50),
        p90: percentile(90),
        p99: percentile(99),
        avg: latencies.length ? Math.round((total / latencies.length) * 10) / 10 : 0,
      },
    },
    business: Object.fromEntries([...counters.entries()].filter(([k]) => !k.startsWith('method:') && !k.startsWith('route:'))),
  }
}

export function resetMetrics(): void {
  counters.clear()
  statuses.clear()
  latencies.length = 0
  startedAt = Date.now()
}
