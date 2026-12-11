import { count, run } from '../db/client.ts'
import { logger } from '../lib/logger.ts'

/** 轻量后台任务：清理过期会话、刷新热度、维护搜索日志。 */
const timers: NodeJS.Timeout[] = []

async function cleanupSessions() {
  const res = run(
    'DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)',
    new Date().toISOString(),
    new Date(Date.now() - 7 * 86_400_000).toISOString(),
  )
  if (Number(res.changes) > 0) logger.info('job.cleanupSessions', { deleted: Number(res.changes) })
}

async function cleanupSearchLogs() {
  const res = run(
    'DELETE FROM search_logs WHERE created_at < ?',
    new Date(Date.now() - 120 * 86_400_000).toISOString(),
  )
  if (Number(res.changes) > 0) logger.info('job.cleanupSearchLogs', { deleted: Number(res.changes) })
}

async function refreshHotScores() {
  // 热度是展示值，按浏览 / 推荐票 / 收藏 / 评分做一个平滑加权
  run(`
    UPDATE books SET hot = ROUND(
      MIN(100.0,
        (views / 120000.0) + (likes / 2000.0) + (votes / 1500.0) +
        (followers / 800.0) + (rating * 3.2) + (trend * 0.4)
      ), 2)
    WHERE visibility = 'public'
  `)
  const total = count("SELECT COUNT(*) AS n FROM books WHERE visibility = 'public'")
  logger.debug('job.refreshHotScores', { books: total })
}

export function startJobs(): void {
  if (process.env.DISABLE_JOBS === 'true') {
    logger.info('jobs.disabled')
    return
  }
  const sessionTimer = setInterval(() => {
    cleanupSessions().catch((err) => logger.error('job.cleanupSessions.failed', { err: String(err) }))
  }, 10 * 60_000)
  sessionTimer.unref()

  const logsTimer = setInterval(() => {
    cleanupSearchLogs().catch((err) => logger.error('job.cleanupSearchLogs.failed', { err: String(err) }))
  }, 6 * 3600_000)
  logsTimer.unref()

  const hotTimer = setInterval(() => {
    refreshHotScores().catch((err) => logger.error('job.refreshHotScores.failed', { err: String(err) }))
  }, 5 * 60_000)
  hotTimer.unref()

  timers.push(sessionTimer, logsTimer, hotTimer)
  refreshHotScores().catch((err) => logger.error('job.refreshHotScores.failed', { err: String(err) }))
  logger.info('jobs.started', { intervals: ['10m sessions', '6h search logs', '5m hot scores'] })
}

export function stopJobs(): void {
  for (const timer of timers) clearInterval(timer)
  timers.length = 0
}
