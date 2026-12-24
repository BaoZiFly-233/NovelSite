import { createServer } from 'node:http'

import { config } from './config.ts'
import { closeDatabase, count, db, get, run } from './db/client.ts'
import { startJobs, stopJobs } from './lib/jobs.ts'
import { createRequestHandler, serveStatic, stopHttpMaintenance, type Context } from './lib/http.ts'
import { closeAllStreams } from './lib/sse.ts'
import { flushChapterViews } from './lib/chapter-views.ts'
import { logger } from './lib/logger.ts'
import { recordRequest } from './lib/metrics.ts'
import { setDocsRouter } from './routes/misc.routes.ts'
import { createRouter } from './routes/index.ts'

let accessCounter = 0
const router = createRouter()
setDocsRouter(router)

const handler = createRequestHandler({
  router,
  onStatic: (ctx: Context) => {
    if (ctx.url.pathname.startsWith('/uploads/')) {
      let relative: string
      try {
        relative = decodeURIComponent(ctx.url.pathname.slice('/uploads/'.length))
      } catch {
        return false
      }
      const normalized = relative.replaceAll('\\', '/').replace(/^\/+/, '')
      if (normalized.split('/').includes('..') || /^private(?:\/|$)/i.test(normalized)) return false
      return serveStatic(ctx.req, ctx.res, config.uploadDir, normalized)
    }
    return false
  },
  onRequest: (ctx, status, ms, route) => {
    recordRequest(ctx.method, route, status, ms)
    // 错误始终记录；生产环境普通访问默认由 warn 阈值过滤，显式开启 info 时抽样 5%。
    if (status < 400 && config.env === 'production' && ++accessCounter % 20 !== 0) return
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info'
    logger[level]('http.request', {
      requestId: ctx.requestId,
      method: ctx.method,
      path: ctx.url.pathname,
      status,
      ms,
      ip: ctx.ip,
    })
  },
})

const server = createServer((req, res) => {
  handler(req, res).catch((err) => {
    logger.error('http.unhandled', { err: String(err) })
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } }))
    } else {
      res.end()
    }
  })
})

server.keepAliveTimeout = 65_000
server.headersTimeout = 66_000
server.requestTimeout = 30_000

async function bootstrap(): Promise<void> {
  const books = count('SELECT COUNT(*) AS n FROM books')
  if (config.autoSeed && books === 0) {
    logger.info('seed.start', { reason: 'empty database' })
    try {
      const { seed } = await import('./seed/seed.ts')
      await seed(false)
    } catch (err) {
      logger.error('seed.failed', {
        err: String(err),
        hint: '请使用 pnpm server:seed，并确保通过 --import ./server/seed-loader.mjs 启动',
      })
    }
  }

  // 记录 schema 版本，便于后续迁移判断
  const schemaVersion = get<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'")
  if (!schemaVersion) run("INSERT INTO meta(key, value) VALUES('schema_version', '1')")

  startJobs()

  server.listen(config.port, config.host, () => {
    logger.info('server.listen', {
      url: `http://localhost:${config.port}`,
      env: config.env,
      docs: `http://localhost:${config.port}/api/docs`,
      openapi: `http://localhost:${config.port}/api/openapi.json`,
      health: `http://localhost:${config.port}/api/health`,
      db: config.dbFile,
    })
  })
}

let shuttingDown = false
function shutdown(signal: string): void {
  if (shuttingDown) return
  shuttingDown = true
  logger.info('server.shutdown', { signal })
  let failed = false
  const flush = () => {
    try { flushChapterViews() } catch (error) {
      failed = true
      logger.error('server.shutdown.flush-failed', { err: String(error) })
    }
  }
  const closeDb = () => {
    try { closeDatabase() } catch (error) {
      failed = true
      logger.error('server.shutdown.db-close-failed', { err: String(error) })
    }
  }
  setTimeout(() => {
    logger.warn('server.force-exit')
    server.closeAllConnections()
    flush()
    closeDb()
    process.exit(1)
  }, 10_000).unref()
  const drained = new Promise<void>(resolve => server.close(() => resolve()))
  void Promise.all([drained, stopJobs()]).then(() => {
    flush()
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)') } catch (error) {
      logger.warn('server.shutdown.checkpoint-failed', { err: String(error) })
    }
    closeDb()
    logger.info('server.closed')
    process.exit(failed ? 1 : 0)
  })
  closeAllStreams()
  stopHttpMaintenance()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('unhandledRejection', (reason) => logger.error('process.unhandledRejection', { reason: String(reason) }))
process.on('uncaughtException', (err) => logger.error('process.uncaughtException', { err: String(err) }))

bootstrap().catch((err) => {
  logger.error('bootstrap.failed', { err: String(err) })
  process.exit(1)
})
