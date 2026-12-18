import { setImmediate as yieldLoop } from 'node:timers/promises'
import { get, run } from '../db/client.ts'
import { logger } from '../lib/logger.ts'
import { db } from '../db/client.ts'
import { startChapterViewFlush, stopChapterViewFlush } from './chapter-views.ts'
import { cleanupUploads } from '../services/upload.service.ts'
import { processScheduledManuscripts } from '../services/manuscript.service.ts'
import { processApprovedSubmissions } from '../services/submission.service.ts'
import { pruneNotifications } from '../services/notification.service.ts'

/** 轻量后台任务：清理过期会话、刷新热度、维护搜索日志。 */
const timers: NodeJS.Timeout[] = []

const running = new Map<string, Promise<void>>()
let stopping = false

async function batched(table: 'sessions' | 'search_logs' | 'books', statement: string, ...params: string[]) {
  const limit = get<{ last: number | null }>(`SELECT MAX(rowid) AS last FROM ${table}`)?.last ?? 0
  let cursor = 0
  let changed = 0
  while (!stopping && cursor < limit) {
    const boundary = get<{ last: number | null }>(`SELECT MAX(rowid) AS last FROM (SELECT rowid FROM ${table} WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT 500)`, cursor, limit)
    if (!boundary?.last) break
    changed += Number(run(`${statement} AND rowid > ? AND rowid <= ?`, ...params, cursor, boundary.last).changes)
    cursor = boundary.last
    if (cursor < limit) await yieldLoop()
  }
  if (changed) logger.info('job.updated', { table, changed })
  return changed
}

export function refreshHotScores() {
  const score = `ROUND(
      MIN(100.0,
        (views / 120000.0) + (likes / 2000.0) + (votes / 1500.0) +
        (followers / 800.0) + (rating * 3.2) + (trend * 0.4)
      ), 2)`
  return batched('books', `UPDATE books SET hot = ${score} WHERE visibility = 'public' AND hot IS NOT ${score}`)
}

function schedule(name: string, interval: number, job: () => unknown, immediate = false) {
  const trigger = () => {
    if (stopping || running.has(name)) return
    const pending = Promise.resolve().then(job).then(() => {}, error => {
      logger.error(`job.${name}.failed`, { err: String(error) })
    }).finally(() => { running.delete(name) })
    running.set(name, pending)
  }
  timers.push(setInterval(trigger, interval).unref())
  if (immediate) trigger()
}

export function startJobs(): void {
  if (timers.length) return
  stopping = false
  startChapterViewFlush((error) => logger.error('job.flushViews.failed', { err: String(error) }))
  if (process.env.DISABLE_JOBS === 'true') {
    logger.info('jobs.disabled')
    return
  }
  schedule('cleanupSessions', 600_000, () => batched('sessions', 'DELETE FROM sessions WHERE (expires_at < ? OR revoked_at < ?)',
    new Date().toISOString(), new Date(Date.now() - 7 * 86_400_000).toISOString()))
  schedule('cleanupSearchLogs', 6 * 3600_000, () => batched('search_logs', 'DELETE FROM search_logs WHERE created_at < ?', new Date(Date.now() - 120 * 86_400_000).toISOString()))
  schedule('refreshHotScores', 300_000, refreshHotScores, true)
  schedule('scheduledManuscripts', 30_000, processScheduledManuscripts, true)
  schedule('approvedSubmissions', 30_000, processApprovedSubmissions, true)
  schedule('notificationCleanup', 3600_000, async () => {
    while (!stopping && pruneNotifications() === 500) await yieldLoop()
  })
  const checkpointTimer = setInterval(() => {
    try { db.exec('PRAGMA wal_checkpoint(PASSIVE)') } catch (error) { logger.error('job.checkpoint.failed', { err: String(error) }) }
  }, 3600_000)
  let optimizedDay = ''
  const optimizeTimer = setInterval(() => {
    const now = new Date()
    const day = now.toDateString()
    if (now.getHours() !== 3 || optimizedDay === day) return
    try {
      db.exec('PRAGMA optimize')
      optimizedDay = day
    } catch (error) { logger.error('job.optimize.failed', { err: String(error) }) }
  }, 30 * 60_000)
  checkpointTimer.unref()
  optimizeTimer.unref()
  timers.push(checkpointTimer, optimizeTimer)
  schedule('cleanupUploads', 3600_000, () => cleanupUploads())
  logger.info('jobs.started', { intervals: ['10m sessions', '6h search logs', '5m hot scores'] })
}

export async function stopJobs(): Promise<void> {
  stopping = true
  stopChapterViewFlush()
  for (const timer of timers) clearInterval(timer)
  timers.length = 0
  await Promise.all(running.values())
}
