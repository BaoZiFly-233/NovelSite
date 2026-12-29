import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

test('安全边界、私密内容隔离、路由与数据一致性回归测试', async (context) => {
  const root = mkdtempSync(path.join(tmpdir(), 'novel-audit-'))
  const dbFile = path.join(root, 'test.db')
  const uploadDir = path.join(root, 'uploads')
  Object.assign(process.env, {
    DB_FILE: dbFile,
    UPLOAD_DIR: uploadDir,
    AUTO_SEED: 'false',
    NODE_ENV: 'test',
    MAIL_FROM: '',
    RESEND_API_KEY: '',
    EMAIL_VERIFICATION_REQUIRED: '',
  })

  const { closeDatabase, get, run } = await import('../src/db/client.ts')
  const { createRouter } = await import('../src/routes/index.ts')
  const { createRequestHandler, stopHttpMaintenance } = await import('../src/lib/http.ts')
  const { createSession, findUserById, publicUser, revokeSession } = await import('../src/lib/auth.ts')
  const { escapeXml } = await import('../src/lib/utils.ts')
  const { subscribe, closeAllStreams, connectedUsers } = await import('../src/lib/sse.ts')
  const { processImage } = await import('../src/services/upload.service.ts')
  const { publishChapter, createReview, updateReview, deleteReview, listBooklists, createBooklist } = await import('../src/services/social.service.ts')
  const { pushNotification, markAllRead } = await import('../src/services/notification.service.ts')
  const { libraryBooks } = await import('../src/services/me.service.ts')
  const { searchAll } = await import('../src/services/catalog.service.ts')

  const handler = createRequestHandler({ router: createRouter() })
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`

  context.after(() => {
    closeAllStreams()
    server.closeAllConnections()
    server.close()
    stopHttpMaintenance()
    closeDatabase()
    rmSync(root, { recursive: true, force: true })
  })

  const api = async (pathname: string, opts: { method?: string; token?: string; body?: unknown } = {}) => {
    const res = await fetch(`${base}${pathname}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    })
    const text = await res.text()
    let json: unknown = text
    try { json = JSON.parse(text) } catch {}
    return { status: res.status, headers: res.headers, body: json as Record<string, any> }
  }

  // 基础账号与公私作品/章节
  run(`INSERT INTO users(id, name, handle, role, exp, joined_at, created_at, updated_at)
       VALUES('u_author', '作者甲', 'author_a', 'author', 500, '', '', ''),
             ('u_reader', '读者乙', 'reader_b', 'reader', 500, '', '', ''),
             ('u_closed', '已停用', 'closed_u', 'reader', 0, '', '', '')`)
  run("UPDATE users SET status = 'banned' WHERE id = 'u_closed'")
  run(`INSERT INTO books(id, title, author, author_id, category, word_count, visibility, updated_at, created_at)
       VALUES('b_pub', '公开作品', '作者甲', 'u_author', '科幻', 12.5, 'public', '', ''),
             ('b_priv', '私密草稿书', '作者甲', 'u_author', '科幻', 3.2, 'private', '', '')`)
  run(`INSERT INTO chapters(id, book_id, chapter_index, title, word_count, status, published_at, updated_at)
       VALUES('c_pub', 'b_pub', 0, '公开第一章', 100, 'published', '', ''),
             ('c_priv', 'b_priv', 0, '私密章节标题', 100, 'published', '', '')`)
  run(`INSERT INTO paragraphs(chapter_id, para_index, content)
       VALUES('c_pub', 0, '公开正文第一段'),
             ('c_priv', 0, '绝密未公开剧情内容')`)
  run("INSERT INTO follows(follower_id, following_id, created_at) VALUES('u_reader', 'u_author', '')")
  run("INSERT INTO shelf_items(user_id, book_id, added_at) VALUES('u_reader', 'b_pub', '')")

  const authorSession = createSession('u_author')
  const readerSession = createSession('u_reader')
  const authorUser = publicUser(findUserById('u_author')!)
  const readerUser = publicUser(findUserById('u_reader')!)

  // 1. 遗留 POST /api/v1/me/delete 返回 410，不删除账号
  const legacyDel = await api('/api/v1/me/delete', { method: 'POST', token: readerSession.token, body: { password: 'any' } })
  assert.equal(legacyDel.status, 410)
  assert.equal(legacyDel.body.error.code, 'LEGACY_ENDPOINT_REMOVED')
  assert.equal(findUserById('u_reader')?.status, 'active')

  // 2. 动态 quote 拒绝引用私密章节；且书签/笔记拒绝私密章节与 NaN paraIndex
  const badQuote = await api('/api/v1/posts', {
    method: 'POST',
    token: readerSession.token,
    body: { content: '尝试引用私密段落', quote: { chapterId: 'c_priv', paraIndex: 0 } },
  })
  assert.equal(badQuote.status, 404)

  const badBookmark = await api('/api/v1/me/bookmarks', {
    method: 'POST',
    token: readerSession.token,
    body: { bookId: 'b_priv', chapterId: 'c_priv', excerpt: 'x' },
  })
  assert.equal(badBookmark.status, 404)

  const badNote = await api('/api/v1/me/notes', {
    method: 'POST',
    token: readerSession.token,
    body: { bookId: 'b_priv', chapterId: 'c_priv', paraIndex: 0, startOffset: 0, endOffset: 2, text: '绝密', thought: 'x' },
  })
  assert.equal(badNote.status, 404)

  const nanNote = await api('/api/v1/me/notes', {
    method: 'POST',
    token: readerSession.token,
    body: { bookId: 'b_pub', chapterId: 'c_pub', paraIndex: 'abc', thought: '测试' },
  })
  assert.equal(nanNote.status, 400)

  // 3. 私密作品发章不向粉丝推送更新通知
  const beforeNotices = Number(get<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 'u_reader'")?.n ?? 0)
  publishChapter(authorUser, 'b_priv', { title: '私密第二章', content: '私密段落内容' })
  const afterNotices = Number(get<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 'u_reader'")?.n ?? 0)
  assert.equal(afterNotices, beforeNotices)

  // 4. 搜索联想不泄露私密作品与封禁账号；私密书拒绝 vote/like/urge；公开评论接口不泄露私密章节评论
  const suggest = await api('/api/v1/search/suggest?q=%25')
  assert.equal(suggest.status, 200)
  assert.equal(suggest.body.data.items.length, 0)
  const suggestPriv = await api('/api/v1/search/suggest?q=%E7%A7%81%E5%AF%86')
  assert.equal(suggestPriv.body.data.items.some((i: any) => i.id === 'b_priv'), false)
  assert.equal((await api('/api/v1/books/b_priv/vote', { method: 'POST', token: readerSession.token })).status, 404)
  assert.equal((await api('/api/v1/books/b_priv/like', { method: 'POST', token: readerSession.token })).status, 404)
  assert.equal((await api('/api/v1/books/b_priv/urge', { method: 'POST', token: readerSession.token })).status, 404)

  run(`INSERT INTO comments(id, target_type, target_id, author_id, content, book_id, chapter_id, para_index, created_at, updated_at, status)
       VALUES('cm_priv', 'paragraph', 'c_priv:0', 'u_author', '私密段评内容', 'b_priv', 'c_priv', 0, '', '', 'visible')`)
  assert.equal((await api('/api/v1/chapters/c_priv/comments')).body.data.length, 0)
  assert.deepEqual((await api('/api/v1/comments/paragraph-stats/c_priv')).body.data, {})
  assert.equal((await api('/api/v1/comments?targetType=chapter&targetId=c_priv')).body.data.length, 0)

  // 5. 他人私密阅读统计受保护
  const otherStats = await api('/api/v1/users/u_author/stats')
  assert.equal(otherStats.status, 200)
  assert.equal(otherStats.body.data.readingMinutes, undefined)
  assert.equal((await api('/api/v1/users/u_author/reading-stats')).status, 401)
  assert.equal((await api('/api/v1/users/u_author/reading-stats', { token: readerSession.token })).status, 403)
  assert.equal((await api('/api/v1/users/u_author/reading-stats', { token: authorSession.token })).status, 200)

  // 6. 伪装 SVG 被 processImage 魔数校验直接拒绝
  await assert.rejects(
    processImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'), 'u_author', 'comic'),
    { code: 'INVALID_IMAGE' },
  )

  // 7. 路由单次解码（%25 不 500）、浮点分页与 LIMIT -1 钳制
  const encodedPct = await api('/api/v1/books/100%25')
  assert.equal(encodedPct.status, 404)
  assert.equal((await api('/api/v1/books?page=1.5&pageSize=2.5')).status, 200)
  assert.equal((await api('/api/v1/rankings/users?limit=-1')).status, 200)
  assert.equal((await api('/api/v1/chapters/c_pub/comments?limit=abc')).status, 200)

  // 8. FTS5 含 NUL 字节不 500
  assert.doesNotThrow(() => searchAll('公开\0作品'))

  // 9. escapeXml 剔除非法控制字符 & /seo/render 404 / 中文不 500、不输出 Link
  assert.equal(escapeXml('a\u0007b<c>'), 'ab&lt;c&gt;')
  const seo404 = await api('/seo/render?path=/%E4%B8%AD%E6%96%87%3E;%20rel=preload')
  assert.equal(seo404.status, 404)
  assert.equal(seo404.headers.get('link'), null)

  // 10. 书评不误发 author 成长任务且增删改重算评分
  const createdReview = createReview(readerUser, { bookId: 'b_pub', title: '好书', content: '这是一段超过十个字的认真书评正文。', rating: 5 })
  assert.equal(get("SELECT 1 FROM growth_tasks WHERE user_id = 'u_reader' AND task_key = 'author'"), undefined)
  assert.equal(get<{ rating: number; rating_count: number }>("SELECT rating, rating_count FROM books WHERE id = 'b_pub'")?.rating, 5)
  updateReview(readerUser, String(createdReview.id), { rating: 3 })
  assert.equal(get<{ rating: number }>("SELECT rating FROM books WHERE id = 'b_pub'")?.rating, 3)
  deleteReview(readerUser, String(createdReview.id))
  assert.equal(get<{ rating: number; rating_count: number }>("SELECT rating, rating_count FROM books WHERE id = 'b_pub'")?.rating_count, 0)

  // 11. markAllRead 支持 interaction 分组 & libraryBooks 包含 wordCount & 书单精确标签筛选
  pushNotification({ userId: 'u_reader', type: 'like', title: '赞', content: '赞了你' })
  pushNotification({ userId: 'u_reader', type: 'comment', title: '评', content: '回复了你' })
  pushNotification({ userId: 'u_reader', type: 'system', title: '系', content: '系统消息' })
  assert.equal(markAllRead('u_reader', 'interaction'), 2)
  assert.equal(get<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 'u_reader' AND is_read = 0")?.n, 1)

  const myLib = libraryBooks('u_reader') as unknown as Array<{ id: string; wordCount?: number; pageCount?: number }>
  assert.equal(myLib[0]?.wordCount, 12.5)

  createBooklist(readerUser, { title: '东方玄幻书单', bookIds: ['b_pub'], tags: ['东方玄幻'] })
  assert.equal(listBooklists({ tag: '玄幻', sort: 'new', limit: 20, offset: 0 }).total, 0)
  assert.equal(listBooklists({ tag: '东方玄幻', sort: 'new', limit: 20, offset: 0 }).total, 1)

  // 12. 会话撤销时立即关闭对应 SSE 流
  const sseStreams: ServerResponse[] = []
  const sseServer = createServer((req, res) => {
    const sid = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('sid')
    subscribe('u_reader', res, sid)
    sseStreams.push(res)
  })
  await new Promise<void>((resolve) => sseServer.listen(0, '127.0.0.1', resolve))
  const ssePort = (sseServer.address() as { port: number }).port
  try {
    const controller = new AbortController()
    const streamRes = await fetch(`http://127.0.0.1:${ssePort}/?sid=${encodeURIComponent(readerSession.id)}`, { signal: controller.signal })
    assert.equal(streamRes.status, 200)
    assert.equal(connectedUsers(), 1)
    const closed = once(sseStreams[0]!, 'close')
    revokeSession(readerSession.id)
    await closed
    assert.equal(connectedUsers(), 0)
    controller.abort()
  } finally {
    sseServer.closeAllConnections()
    sseServer.close()
  }

  // 13. backup.ts --restore --offline 在目标库损坏时可正常灾难恢复
  const backupDir = path.join(root, 'backups')
  const env = { ...process.env, DB_FILE: dbFile, BACKUP_DIR: backupDir }
  const backupRun = spawnSync(process.execPath, ['server/scripts/backup.ts'], { env, encoding: 'utf8' })
  assert.equal(backupRun.status, 0, backupRun.stderr)
  const backupName = backupRun.stdout.match(/novelsite-[\w-]+\.db/)?.[0]
  assert.ok(backupName)
  closeDatabase()
  // 破坏当前数据库并清理 wal/shm 模拟离线损坏库
  rmSync(`${dbFile}-wal`, { force: true })
  rmSync(`${dbFile}-shm`, { force: true })
  writeFileSync(dbFile, 'CORRUPTED_NOT_SQLITE_BYTES')
  const restoreRun = spawnSync(process.execPath, ['server/scripts/backup.ts', '--restore', backupName!, '--offline'], { env, encoding: 'utf8' })
  assert.equal(restoreRun.status, 0, restoreRun.stderr)
})
