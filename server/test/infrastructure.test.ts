import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { RateLimiter } from '../src/lib/rate-limit.ts'

test('限流容量耗尽时拒绝新键，不重置现有限额，过期后回收容量', () => {
  const limiter = new RateLimiter(5000, 2)
  assert.equal(limiter.limited('first', 1, 1000), false)
  assert.equal(limiter.limited('second', 1, 1000), false)
  assert.equal(limiter.limited('third', 1, 1000), true)
  assert.equal(limiter.limited('first', 1, 1001), true)
  assert.equal(limiter.limited('third', 1, 6001), false)
  assert.equal(limiter.limited('third', 1, 6002), true)
})

test('SQLite 配置、事务回滚、浏览量刷盘与 ticket 过期及注销', async (context) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-db-'))
  process.env.DB_FILE = path.join(directory, 'test.db')
  const { db, get, run, transaction, closeDatabase } = await import('../src/db/client.ts')
  try {
    for (const [pragma, value] of Object.entries({ journal_mode: 'wal', foreign_keys: 1, busy_timeout: 5000, synchronous: 1, cache_size: -64000, temp_store: 2, mmap_size: 268435456 })) {
      assert.equal(Object.values(get(`PRAGMA ${pragma}`)!)[0], value, pragma)
    }
    for (let index = 0; index < 550; index++) assert.equal(get<{ value: number }>(`SELECT ${index} AS value`)?.value, index)
    assert.equal(get<{ value: number }>('SELECT ? AS value', 123)?.value, 123)
    assert.equal(get<{ value: number }>('SELECT ? AS value', 456)?.value, 456)
    assert.throws(() => transaction(() => {
      run('INSERT INTO meta(key, value) VALUES(?, ?)', 'rollback', 'test')
      throw new Error('rollback')
    }), /rollback/)
    assert.equal(get("SELECT value FROM meta WHERE key = 'rollback'"), undefined)
    const { recordChapterView, flushChapterViews, flushViewInvalidation, chapterViewsDirty } = await import('../src/lib/chapter-views.ts')
    const { cache } = await import('../src/lib/cache.ts')
    run(`INSERT INTO users(id, name, handle, joined_at, created_at, updated_at) VALUES('view-user', '读者', 'view-user', '', '', '')`)
    run(`INSERT INTO books(id, title, author, author_id, category, updated_at, created_at) VALUES('view-book', '测试', '读者', 'view-user', '科幻', '', '')`)
    run(`INSERT INTO chapters(id, book_id, chapter_index, title, published_at, updated_at) VALUES('view-chapter', 'view-book', 0, '第一章', '', '')`)
    for (let index = 0; index < 100; index++) recordChapterView('view-chapter', 'view-book')
    assert.equal(get<{ views: number }>("SELECT views FROM books WHERE id = 'view-book'")?.views, 0)
    flushChapterViews()
    assert.equal(get<{ views: number }>("SELECT views FROM books WHERE id = 'view-book'")?.views, 100)
    assert.equal(chapterViewsDirty(), true)
    cache.set('home:views-test', 'keep')
    cache.set('rankings:views-test', 'keep')
    cache.set('book:view-book:views-test', 'keep')
    flushChapterViews()
    assert.equal(cache.get('home:views-test'), 'keep')
    assert.equal(flushViewInvalidation(), true)
    assert.equal(chapterViewsDirty(), false)
    assert.equal(flushViewInvalidation(), false)
    assert.equal(cache.get('home:views-test'), undefined)
    assert.equal(cache.get('rankings:views-test'), undefined)
    assert.equal(cache.get('book:view-book:views-test'), undefined)
    assert.ok((cache.stats().groups.home.invalidationReasons['chapter-views'] ?? 0) >= 1)
    cache.set('home:write-test', 'keep')
    run("UPDATE books SET title = '测试2' WHERE id = 'view-book'")
    assert.equal(cache.get('home:write-test'), undefined)
    assert.ok((cache.stats().groups.home.invalidationReasons['write:books'] ?? 0) >= 1)
    run("UPDATE books SET title = '测试' WHERE id = 'view-book'")
    const { createSession, revokeSession } = await import('../src/lib/auth.ts')
    const { issueStreamTicket, consumeStreamTicket } = await import('../src/lib/stream-tickets.ts')
    const session = createSession('view-user')
    const expiring = issueStreamTicket(session.token)
    const realNow = Date.now()
    context.mock.method(Date, 'now', () => realNow + 31_000)
    assert.throws(() => consumeStreamTicket(expiring.ticket), { code: 'INVALID_STREAM_TICKET' })
    context.mock.restoreAll()
    const revoked = issueStreamTicket(session.token)
    revokeSession(session.id)
    assert.throws(() => consumeStreamTicket(revoked.ticket), { code: 'UNAUTHORIZED' })
    assert.equal(get<{ views: number }>("SELECT views FROM chapters WHERE id = 'view-chapter'")?.views, 100)
    flushChapterViews()
    assert.equal(get<{ views: number }>("SELECT views FROM books WHERE id = 'view-book'")?.views, 100)
    const { processImage, cleanupUploads } = await import('../src/services/upload.service.ts')
    const { refreshHotScores } = await import('../src/lib/jobs.ts')
    db.exec(`WITH RECURSIVE seq(num) AS (VALUES(1) UNION ALL SELECT num + 1 FROM seq WHERE num < 501)
      INSERT INTO books(id, title, author, author_id, category, updated_at, created_at, visibility, hot)
      SELECT 'scores-' || num, '测试', '读者', 'view-user', '科幻', '', '', 'public', -1 FROM seq`)
    assert.ok(await refreshHotScores() >= 501)
    cache.set('home:steady', 'keep')
    assert.equal(await refreshHotScores(), 0)
    assert.equal(cache.get('home:steady'), 'keep')
    run("DELETE FROM books WHERE id LIKE 'scores-%'")
    const { authenticate } = await import('../src/lib/auth.ts')
    const { listComments, listChapterComments, listReviews, listBooklists } = await import('../src/services/social.service.ts')
    const { metricsSnapshot } = await import('../src/lib/metrics.ts')
    const viewer = authenticate(createSession('view-user').token)!.user
    transaction(() => {
      for (let index = 0; index < 200; index++) run(`INSERT INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at, chapter_id) VALUES(?, 'chapter', 'view-chapter', 'view-user', '批量评论', '', '', 'view-chapter')`, `batch-comment-${index}`)
      run("INSERT INTO comment_likes(comment_id, user_id, created_at) VALUES('batch-comment-0', 'view-user', '')")
      for (let index = 0; index < 30; index++) {
        run("INSERT INTO reviews(id, book_id, author_id, title, content, rating, created_at, updated_at) VALUES(?, 'view-book', 'view-user', '书评', '批量书评正文', 5, '', '')", `batch-review-${index}`)
        run("INSERT INTO booklists(id, title, creator_id, created_at, updated_at) VALUES(?, '书单', 'view-user', '', '')", `batch-list-${index}`)
        run("INSERT INTO booklist_items(list_id, book_id) VALUES(?, 'view-book')", `batch-list-${index}`)
      }
      run("INSERT INTO review_likes(review_id, user_id, created_at) VALUES('batch-review-0', 'view-user', '')")
      run("INSERT INTO booklist_saves(list_id, user_id, created_at) VALUES('batch-list-0', 'view-user', '')")
    })
    const measured = <T>(factory: () => T, maximum: number) => {
      const before = metricsSnapshot().business.dbQueries ?? 0
      const result = factory()
      assert.ok((metricsSnapshot().business.dbQueries ?? 0) - before <= maximum)
      return result
    }
    const comments = measured(() => listComments('chapter', 'view-chapter', viewer, { sort: 'new', limit: 200, offset: 0 }), 4)
    assert.equal(comments.items.length, 200)
    assert.equal(comments.items.find((item) => item.id === 'batch-comment-0')?.liked, true)
    assert.equal(measured(() => listChapterComments('view-chapter', 200), 2).length, 200)
    const reviews = measured(() => listReviews({ sort: 'new', limit: 30, offset: 0, viewer }), 4)
    assert.equal(reviews.items.length, 30)
    assert.equal(reviews.items.find((item) => item.id === 'batch-review-0')?.liked, true)
    assert.equal(reviews.items[0]!.book?.title, '测试')
    const lists = measured(() => listBooklists({ sort: 'new', limit: 30, offset: 0, viewer }), 3)
    assert.equal(lists.items.length, 30)
    assert.equal(lists.items.find((item) => item.id === 'batch-list-0')?.saved, true)
    assert.deepEqual(lists.items[0]!.bookIds, ['view-book'])
    const { config } = await import('../src/config.ts')
    const previousUploadDir = config.uploadDir
    config.uploadDir = path.join(directory, 'uploads')
    try {
      const { default: sharp } = await import('sharp')
      const image = await sharp({ create: { width: 24, height: 36, channels: 3, background: '#556677' } }).png().toBuffer()
      const uploaded = await processImage(image, 'view-user', 'cover')
      run('UPDATE books SET cover_url = ? WHERE id = ?', uploaded.url, 'view-book')
      assert.equal(await cleanupUploads(new Date(Date.now() + 8 * 86_400_000)), 0)
      assert.equal(get<{ unreferenced_since: string | null }>('SELECT unreferenced_since FROM upload_assets WHERE url = ?', uploaded.url)?.unreferenced_since, null)
      run('UPDATE books SET cover_url = NULL WHERE id = ?', 'view-book')
      await cleanupUploads()
      assert.equal(await cleanupUploads(new Date(Date.now() + 8 * 86_400_000)), 1)
      assert.equal(get('SELECT 1 FROM upload_assets WHERE url = ?', uploaded.url), undefined)
      const { storage } = await import('../src/lib/storage.ts')
      await assert.rejects(storage.get('../outside.webp'), /Invalid storage key/)
    } finally { config.uploadDir = previousUploadDir }
    closeDatabase()
    closeDatabase()
    assert.equal(db.isOpen, false)
  } finally {
    closeDatabase()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('SSE 连接限额、断开后回收、全局限额与关闭全部连接', async () => {
  const { subscribe, closeAllStreams, connectedUsers } = await import('../src/lib/sse.ts')
  const { config } = await import('../src/config.ts')
  const { stopHttpMaintenance } = await import('../src/lib/http.ts')
  const originalLimit = config.sseMaxConnections
  config.sseMaxConnections = 6
  const streams: ServerResponse[] = []
  const server = createServer((req, res) => {
    try {
      subscribe(req.url?.slice(1) ?? 'reader', res)
      streams.push(res)
    } catch (error) {
      res.writeHead((error as { status: number }).status)
      res.end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const controllers: AbortController[] = []
  const open = async (userId: string) => {
    const controller = new AbortController()
    controllers.push(controller)
    return fetch(`${base}/${userId}`, { signal: controller.signal })
  }
  try {
    for (let index = 0; index < 5; index++) assert.equal((await open('reader')).status, 200)
    assert.equal((await open('reader')).status, 429)
    const disconnected = once(streams[0]!, 'close')
    controllers[0]!.abort()
    await disconnected
    assert.equal((await open('reader')).status, 200)
    assert.equal((await open('other')).status, 200)
    assert.equal((await open('overflow')).status, 429)
    const closed = new Promise<void>((resolve) => server.close(() => resolve()))
    closeAllStreams()
    await closed
    assert.equal(connectedUsers(), 0)
  } finally {
    for (const controller of controllers) controller.abort()
    closeAllStreams()
    server.closeAllConnections()
    server.close()
    stopHttpMaintenance()
    config.sseMaxConnections = originalLimit
  }
})
