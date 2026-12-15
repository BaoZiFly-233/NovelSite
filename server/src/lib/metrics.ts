import { monitorEventLoopDelay } from 'node:perf_hooks'

const delay = monitorEventLoopDelay({ resolution: 20 })
delay.enable()
const bounds = [1, 5, 10, 25, 50, 100, 200, 500, 1000, 2500, 5000, Infinity]
const routes = new Map<string, { counts: number[]; sum: number }>()

export function routeMetrics() {
  const name = 'novelsite_http_request_duration_ms'
  const lines = [`# TYPE ${name} histogram`]
  for (const [labels, histogram] of routes) {
    let count = 0
    bounds.forEach((bound, index) => {
      count += histogram.counts[index]!
      lines.push(`${name}_bucket{${labels},le="${bound === Infinity ? '+Inf' : bound}"} ${count}`)
    })
    lines.push(`${name}_sum{${labels}} ${histogram.sum}`, `${name}_count{${labels}} ${count}`)
  }
  return lines.join('\n') + '\n'
}
const counters = new Map<string, number>()
const statuses = new Map<number, number>()
const LATENCY_CAPACITY = 2000
const latencyRing = new Float64Array(LATENCY_CAPACITY)
let latencyCount = 0
let latencyCursor = 0
let latencyVersion = 0
let latencyCache: { version: number; sorted: number[]; total: number } | null = null
let startedAt = Date.now()

export function incr(key: string, by = 1): void {
  counters.set(key, (counters.get(key) ?? 0) + by)
}

export function recordRequest(method: string, path: string, status: number, ms: number): void {
  incr('requests')
  incr(`method:${method}`)
  statuses.set(status, (statuses.get(status) ?? 0) + 1)
  latencyRing[latencyCursor] = ms
  latencyCursor = (latencyCursor + 1) % LATENCY_CAPACITY
  if (latencyCount < LATENCY_CAPACITY) latencyCount += 1
  latencyVersion += 1
  if (status >= 500) incr('errors.5xx')
  else if (status >= 400) incr('errors.4xx')
  if (path.startsWith('/api/v1/')) {
    const key = `method="${method}",route="${path}"`
    const histogram = routes.get(key) ?? { counts: bounds.map(() => 0), sum: 0 }
    const index = bounds.findIndex(bound => ms <= bound)
    histogram.counts[index] = (histogram.counts[index] ?? 0) + 1
    histogram.sum += ms
    routes.set(key, histogram)
  }
}

function latencyValues() {
  if (latencyCache?.version === latencyVersion) return latencyCache
  const sorted = Array.from(latencyCount === LATENCY_CAPACITY ? latencyRing : latencyRing.subarray(0, latencyCount))
  sorted.sort((a, b) => a - b)
  const total = sorted.reduce((sum, value) => sum + value, 0)
  latencyCache = { version: latencyVersion, sorted, total }
  return latencyCache
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0
}

export function metricsSnapshot() {
  const { sorted, total } = latencyValues()
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    pid: process.pid,
    memory: process.memoryUsage(),
    eventLoopDelayMs: { p95: delay.percentile(95) / 1e6, p99: delay.percentile(99) / 1e6 },
    requests: {
      total: counters.get('requests') ?? 0,
      errors4xx: counters.get('errors.4xx') ?? 0,
      errors5xx: counters.get('errors.5xx') ?? 0,
      byMethod: Object.fromEntries(
        [...counters.entries()].filter(([k]) => k.startsWith('method:')).map(([k, v]) => [k.slice(7), v]),
      ),
      statuses: Object.fromEntries([...statuses.entries()].sort((a, b) => a[0] - b[0])),
      latencyMs: {
        p50: percentile(sorted, 50),
        p90: percentile(sorted, 90),
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99),
        avg: sorted.length ? Math.round((total / sorted.length) * 10) / 10 : 0,
      },
    },
    business: Object.fromEntries([...counters.entries()].filter(([k]) => !k.startsWith('method:') && !k.startsWith('route:'))),
  }
}

export function resetMetrics(): void {
  counters.clear()
  routes.clear()
  delay.reset()
  statuses.clear()
  latencyCount = 0
  latencyCursor = 0
  latencyVersion += 1
  latencyCache = null
  startedAt = Date.now()
}
