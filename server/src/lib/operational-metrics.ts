import { statSync } from 'node:fs'
import { config } from '../config.ts'
import { cache } from './cache.ts'
import { pendingChapterViews } from './chapter-views.ts'
import { metricsSnapshot, routeMetrics } from './metrics.ts'
import { connectedUsers } from './sse.ts'

export function operationalMetrics() {
  let walBytes = 0
  try { walBytes = statSync(config.dbFile + '-wal').size } catch {}
  return { ...metricsSnapshot(), sqlite: { walBytes }, cache: cache.stats(), chapterViewsPending: pendingChapterViews(), sseConnections: connectedUsers() }
}

export function prometheusMetrics(): string {
  const snapshot = operationalMetrics()
  const values: Array<[string, 'counter' | 'gauge', number]> = [
    ['requests_total', 'counter', snapshot.requests.total],
    ['event_loop_delay_ms_p95', 'gauge', snapshot.eventLoopDelayMs.p95],
    ['event_loop_delay_ms_p99', 'gauge', snapshot.eventLoopDelayMs.p99],
    ['errors_5xx_total', 'counter', snapshot.requests.errors5xx],
    ['sqlite_busy_total', 'counter', snapshot.business.sqliteBusy ?? 0],
    ['slow_sql_total', 'counter', snapshot.business.slowSql ?? 0],
    ['sqlite_wal_bytes', 'gauge', snapshot.sqlite.walBytes],
    ['chapter_views_pending', 'gauge', snapshot.chapterViewsPending],
    ['cache_hits_total', 'counter', snapshot.cache.hits],
    ['cache_misses_total', 'counter', snapshot.cache.misses],
    ['cache_hit_ratio', 'gauge', snapshot.cache.hitRate / 100],
    ['sse_connections', 'gauge', snapshot.sseConnections],
    ['process_resident_memory_bytes', 'gauge', snapshot.memory.rss],
  ]
  return values.map(([name, type, value]) => `# TYPE novelsite_${name} ${type}\nnovelsite_${name} ${value}\n`).join('') + routeMetrics()
}
