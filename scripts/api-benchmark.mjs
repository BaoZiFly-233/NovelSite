import { performance } from 'node:perf_hooks'

const base = process.env.BENCHMARK_URL
if (!base) throw new Error('请用 BENCHMARK_URL 指定隔离测试 API 地址')
const total = Math.max(20, Math.min(5000, Number(process.env.BENCHMARK_REQUESTS) || 200))
const concurrency = Math.max(1, Math.min(100, Number(process.env.BENCHMARK_CONCURRENCY) || 8))
const percentiles = (timings) => {
  timings.sort((first, second) => first - second)
  const at = (value) => Math.round(timings[Math.min(timings.length - 1, Math.ceil(timings.length * value) - 1)] * 100) / 100
  return { p50Ms: at(0.5), p95Ms: at(0.95), p99Ms: at(0.99) }
}

async function businessMetrics() {
  const response = await fetch(base + '/api/metrics', { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`metrics ${response.status}`)
  return (await response.json()).data?.business ?? {}
}
const delta = (after, before, key) => Number(after[key] ?? 0) - Number(before[key] ?? 0)

async function sample(pathname, headers) {
  const started = performance.now()
  try {
    const response = await fetch(base + pathname, { headers, signal: AbortSignal.timeout(10_000) })
    const body = await response.text()
    return { ms: performance.now() - started, ok: response.ok, busy: body.includes('SQLITE_BUSY'), body }
  } catch {
    return { ms: performance.now() - started, ok: false, busy: false, body: '' }
  }
}

/* 冷缓存：隔离服务刚启动，首页 / 归一化首页 / 榜单缓存均为空。 */
const coldTargets = [
  { label: 'home', pathname: '/api/v1/home' },
  { label: 'home:normalized', pathname: '/api/v1/home', headers: { 'x-home-format': 'normalized' } },
  { label: 'rankings', pathname: '/api/v1/rankings?type=hot&limit=20' },
  { label: 'chapter', pathname: '/api/v1/chapters/b1-c1?track=false' },
]
for (const target of coldTargets) {
  const before = await businessMetrics()
  const result = await sample(target.pathname, target.headers)
  const after = await businessMetrics()
  const ok = result.ok && !result.busy && (target.label !== 'home:normalized' || (result.body.includes('"entities"') && result.body.includes('"sections"')))
  console.log(JSON.stringify({
    kind: 'cold',
    label: target.label,
    path: target.pathname,
    ms: Math.round(result.ms * 100) / 100,
    dbQueries: delta(after, before, 'dbQueries'),
    dbBatchUsers: delta(after, before, 'dbBatchUsers'),
    dbBatchTags: delta(after, before, 'dbBatchTags'),
    slowSql: delta(after, before, 'slowSql'),
    ok,
  }))
  if (!ok) process.exitCode = 1
}

/* 热缓存：与旧基准保持同样统计口径，并加入 SSR 实际使用的归一化接口。 */
const hotTargets = [
  { label: 'home', pathname: '/api/v1/home' },
  { label: 'home:normalized', pathname: '/api/v1/home', headers: { 'x-home-format': 'normalized' }, normalized: true },
  { label: 'rankings', pathname: '/api/v1/rankings?type=hot&limit=20' },
  { label: 'books', pathname: '/api/v1/books?pageSize=24' },
  { label: 'chapter', pathname: '/api/v1/chapters/b1-c1?track=false' },
]
for (const target of hotTargets) {
  for (let index = 0; index < 5; index++) await sample(target.pathname, target.headers)
  const before = await businessMetrics()
  const timings = []
  let failures = 0
  let busy = 0
  let cursor = 0
  const started = performance.now()
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor++ < total) {
      const result = await sample(target.pathname, target.headers)
      if (!result.ok || (target.normalized && (!result.body.includes('"entities"') || !result.body.includes('"sections"')))) failures += 1
      if (result.busy) busy += 1
      timings.push(result.ms)
    }
  }))
  const after = await businessMetrics()
  const elapsed = performance.now() - started
  const stats = percentiles(timings)
  const dbQueries = delta(after, before, 'dbQueries')
  console.log(JSON.stringify({
    kind: 'hot',
    label: target.label,
    path: target.pathname,
    headers: target.headers,
    requests: total,
    concurrency,
    ...stats,
    requestsPerSecond: Math.round(total * 1000 / elapsed),
    failures,
    sqliteBusy: busy,
    dbQueries,
    dbQueriesPerRequest: Math.round((dbQueries / total) * 100) / 100,
    dbBatchUsers: delta(after, before, 'dbBatchUsers'),
    dbBatchTags: delta(after, before, 'dbBatchTags'),
    slowSql: delta(after, before, 'slowSql'),
  }))
  if (failures || busy) process.exitCode = 1
  if (process.env.BENCHMARK_ENFORCE === 'true' && (stats.p95Ms >= Number(process.env.BENCHMARK_P95_MS || 30) || stats.p99Ms >= Number(process.env.BENCHMARK_P99_MS || 80))) process.exitCode = 1
}

/* 书页聚合流程：对应 SSR loadBook 的详情 + 目录 + 书评 + 段评 + 书单并行加载。 */
const pagePaths = [
  '/api/v1/books/b1',
  '/api/v1/books/b1/chapters?pageSize=100',
  '/api/v1/books/b1/reviews?pageSize=20&sort=hot',
  '/api/v1/books/b1/hot-comments?limit=10',
  '/api/v1/books/b1/booklists?pageSize=3',
]
for (let index = 0; index < 3; index++) await Promise.all(pagePaths.map(pathname => sample(pathname)))
const pageBefore = await businessMetrics()
const pageTimings = []
let pageFailures = 0
let pageBusy = 0
let pageCursor = 0
const pageStarted = performance.now()
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (pageCursor++ < total) {
    const started = performance.now()
    const results = await Promise.all(pagePaths.map(pathname => sample(pathname)))
    if (results.some(result => !result.ok)) pageFailures += 1
    if (results.some(result => result.busy)) pageBusy += 1
    pageTimings.push(performance.now() - started)
  }
}))
const pageAfter = await businessMetrics()
const pageElapsed = performance.now() - pageStarted
const pageStats = percentiles(pageTimings)
const pageDbQueries = delta(pageAfter, pageBefore, 'dbQueries')
console.log(JSON.stringify({
  kind: 'page-flow',
  page: '/book/b1',
  pages: total,
  internalRequestsPerPage: pagePaths.length,
  internalRequests: total * pagePaths.length,
  concurrency,
  ...pageStats,
  pagesPerSecond: Math.round(total * 1000 / pageElapsed),
  failures: pageFailures,
  sqliteBusy: pageBusy,
  dbQueries: pageDbQueries,
  dbQueriesPerPage: Math.round((pageDbQueries / total) * 100) / 100,
  slowSql: delta(pageAfter, pageBefore, 'slowSql'),
}))
if (pageFailures || pageBusy) process.exitCode = 1
if (process.env.BENCHMARK_ENFORCE === 'true' && (pageStats.p95Ms >= Number(process.env.BENCHMARK_PAGE_P95_MS || 150) || pageStats.p99Ms >= Number(process.env.BENCHMARK_PAGE_P99_MS || 300))) process.exitCode = 1

const finalMetrics = await fetch(base + '/api/metrics', { signal: AbortSignal.timeout(10_000) }).then(response => response.json()).catch(() => null)
if (finalMetrics?.data?.cache?.groups) {
  console.log(JSON.stringify({ kind: 'cache-groups', groups: finalMetrics.data.cache.groups }))
}
