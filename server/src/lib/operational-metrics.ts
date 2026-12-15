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
  const cacheGroupLines = (() => {
    const groups = Object.entries(snapshot.cache.groups ?? {})
    const lines: string[] = []
    if (groups.length) {
      lines.push('# TYPE novelsite_cache_group_hits_total counter')
      for (const [group, stats] of groups) lines.push(`novelsite_cache_group_hits_total{group="${group}"} ${stats.hits}`)
      lines.push('# TYPE novelsite_cache_group_misses_total counter')
      for (const [group, stats] of groups) lines.push(`novelsite_cache_group_misses_total{group="${group}"} ${stats.misses}`)
      lines.push('# TYPE novelsite_cache_group_hit_ratio gauge')
      for (const [group, stats] of groups) lines.push(`novelsite_cache_group_hit_ratio{group="${group}"} ${stats.hitRate / 100}`)
      lines.push('# TYPE novelsite_cache_invalidations_total counter')
      for (const [group, stats] of groups) {
        for (const [reason, count] of Object.entries(stats.invalidationReasons)) {
          const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '_')
          lines.push(`novelsite_cache_invalidations_total{group="${group}",reason="${safeReason}"} ${count}`)
        }
      }
    }
    return lines.length ? lines.join('\n') + '\n' : ''
  })()
  return values.map(([name, type, value]) => `# TYPE novelsite_${name} ${type}\nnovelsite_${name} ${value}\n`).join('') + cacheGroupLines + routeMetrics()
}
