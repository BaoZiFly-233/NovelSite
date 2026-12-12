import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import sharp from 'sharp'

const root = path.resolve(import.meta.dirname, '../..')
const tmp = mkdtempSync(path.join(tmpdir(), 'ml-api-test-'))
const port = 18000 + Math.floor(Math.random() * 2000)
const base = `http://127.0.0.1:${port}`
const dbFile = path.join(tmp, 'test.db')
const uploadDir = path.join(tmp, 'uploads')
const env = {
  ...process.env,
  NODE_ENV: 'test',
  PORT: String(port),
  HOST: '127.0.0.1',
  DB_FILE: dbFile,
  UPLOAD_DIR: uploadDir,
  AUTO_SEED: 'false',
  DISABLE_JOBS: 'true',
  DEMO_PASSWORD: 'demo1234',
  SEED_COMMENT_SCOPE: 'first',
  LOG_LEVEL: 'error',
  TRUST_PROXY: 'false',
  MAIL_FROM: '',
  RESEND_API_KEY: '',
}

let server: ChildProcess | null = null
let token = ''
let adminToken = ''
let log = ''

function run(command: string, args: string[], timeoutMs = 180_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`命令超时：${command} ${args.join(' ')}\n${output.slice(-2000)}`))
    }, timeoutMs)
    child.stdout?.on('data', (d) => (output += d.toString()))
    child.stderr?.on('data', (d) => (output += d.toString()))
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`命令失败（${code}）：${command} ${args.join(' ')}\n${output.slice(-3000)}`))
    })
  })
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      /* 继续等待 */
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`服务器启动超时\n${log.slice(-4000)}`)
}

interface ApiOptions {
  method?: string
  body?: unknown
  token?: string
  headers?: Record<string, string>
}

async function api<T = any>(pathname: string, options: ApiOptions = {}): Promise<{ status: number; body: T; headers: Headers }> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  if (options.token) headers.authorization = `Bearer ${options.token}`
  const res = await fetch(`${base}${pathname}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const text = await res.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    /* 保留文本 */
  }
  return { status: res.status, body: body as T, headers: res.headers }
}

async function login(loginName: string, password: string): Promise<string> {
  const res = await api('/api/v1/auth/login', { method: 'POST', body: { login: loginName, password } })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body.data.token
}

before(async () => {
  await run(process.execPath, ['--import', './server/seed-loader.mjs', './server/src/seed/seed.ts'], 240_000)
  server = spawn(process.execPath, ['--import', './server/seed-loader.mjs', './server/src/index.ts'], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout?.on('data', (d) => (log += d.toString()))
  server.stderr?.on('data', (d) => (log += d.toString()))
  await waitForServer()
  token = await login('banzhan', 'demo1234')
  adminToken = await login('admin', 'demo1234')
})

after(async () => {
  if (server) {
    server.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 300))
    server.kill('SIGKILL')
  }
  rmSync(tmp, { recursive: true, force: true })
})

test('健康检查与就绪检查', async () => {
  const health = await api('/api/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.data.status, 'ok')
  const ready = await api('/api/ready')
  assert.equal(ready.body.data.ready, true)
  assert.ok(ready.body.data.books >= 30)
})

test('首页 / 书库 / 排行 / 分类', async () => {
  const home = await api('/api/v1/home')
  assert.equal(home.status, 200)
  assert.ok(home.body.data.hero.length >= 3)
  assert.ok(home.body.data.featured.length > 0)
  assert.equal('posts' in home.body.data, false)

  const books = await api('/api/v1/books?sort=hot&pageSize=5')
  assert.equal(books.status, 200)
  assert.equal(books.body.data.length, 5)
  assert.equal(books.body.meta.pageSize, 5)

  const category = await api('/api/v1/books?category=%E4%BB%99%E4%BE%A0')
  assert.ok(category.body.data.every((b: any) => b.category === '仙侠'))

  const rankings = await api('/api/v1/rankings?type=votes&limit=3')
  assert.equal(rankings.body.data.length, 3)

  const categories = await api('/api/v1/categories')
  assert.ok(categories.body.data.length >= 12)
})

test('作品详情 / 目录 / 章节正文 / 段评统计', async () => {
  const detail = await api('/api/v1/books/b1')
  assert.equal(detail.status, 200)
  assert.equal(detail.body.data.book.title, '青崖白鹿')
  assert.ok(detail.body.data.book.tags.includes('古典仙侠'))
  assert.ok(detail.body.data.related.length > 0)

  const toc = await api('/api/v1/books/b1/chapters?pageSize=10')
  assert.equal(toc.body.data.length, 10)
  assert.equal(toc.body.data[0].index, 0)

  const chapter = await api('/api/v1/chapters/b1-c1', { token })
  assert.equal(chapter.status, 200)
  assert.ok(chapter.body.data.chapter.paragraphs.length > 20)
  assert.equal(chapter.body.data.navigation.next.id, 'b1-c2')

  const stats = await api('/api/v1/comments/paragraph-stats/b1-c1')
  assert.equal(stats.status, 200)
  assert.ok(Object.keys(stats.body.data).length > 0)

  const danmaku = await api('/api/v1/chapters/b1-c1/danmaku')
  assert.ok(Array.isArray(danmaku.body.data))
})

test('搜索与联想', async () => {
  const search = await api('/api/v1/search?q=%E9%9D%92%E5%B4%96')
  assert.equal(search.status, 200)
  assert.ok(search.body.data.books.length >= 1)
  assert.deepEqual(search.body.data.posts, [])
  assert.deepEqual(search.body.data.topics, [])
  const suggest = await api('/api/v1/search/suggest?q=%E9%9D%92')
  assert.ok(suggest.body.data.items.length >= 1)
  assert.ok(suggest.body.data.items.every((item: { type: string }) => item.type === 'book' || item.type === 'user'))
})

test('FTS 中文子串、短查询、标签同步与匿名缓存隔离', async () => {
  const authorToken = await login('qingya', 'demo1234')
  const title = '星河测试索引'
  const created = await api('/api/v1/books', { method: 'POST', token: authorToken, body: { title, category: '科幻', synopsis: '星河中的旅人记录沿途的故事，每一封来信都指向未知的世界。', tags: ['远航测试标签'] } })
  assert.equal(created.status, 200)
  const bookId = created.body.data.id
  const search = (query: string) => api('/api/v1/search?q=' + encodeURIComponent(query))
  assert.ok((await search('河测试')).body.data.books.some((book: { id: string }) => book.id === bookId))
  assert.ok((await search('星河')).body.data.books.some((book: { id: string }) => book.id === bookId))
  assert.ok((await search('测试标签')).body.data.books.some((book: { id: string }) => book.id === bookId))
  assert.equal((await search('" OR *')).status, 200)
  const ranking = await api('/api/v1/rankings?type=new&limit=10')
  const etag = ranking.headers.get('etag')!
  assert.ok(etag)
  assert.equal((await api('/api/v1/rankings?type=new&limit=10', { headers: { 'if-none-match': etag } })).status, 304)
  const detailPath = `/api/v1/books/${bookId}`
  const detail = await api(detailPath)
  assert.equal('liked' in detail.body.data.book, false)
  assert.equal((await api(detailPath, { headers: { 'if-none-match': detail.headers.get('etag')! } })).status, 304)
  await api(`${detailPath}/like`, { token, method: 'POST' })
  const personal = await api(detailPath, { token, headers: { 'if-none-match': detail.headers.get('etag')! } })
  assert.equal(personal.status, 200)
  assert.equal(personal.body.data.book.liked, true)
  assert.equal(personal.headers.get('cache-control'), 'private, no-store')
  assert.equal('liked' in (await api(detailPath)).body.data.book, false)
  await api(detailPath, { method: 'PATCH', token: authorToken, body: { title: '海岛更新索引', tags: ['海岛标签更新'] } })
  assert.equal((await api('/api/v1/rankings?type=new&limit=10', { headers: { 'if-none-match': etag } })).status, 200)
  assert.equal((await search('河测试')).body.data.books.some((book: { id: string }) => book.id === bookId), false)
  assert.ok((await search('标签更新')).body.data.books.some((book: { id: string }) => book.id === bookId))
  await api(detailPath, { method: 'DELETE', token: authorToken })
  assert.equal((await api(detailPath)).status, 404)
  assert.equal((await search('海岛更新')).body.data.books.some((book: { id: string }) => book.id === bookId), false)
})

test('书库分页、字数边界、目录分页和全目录搜索', async () => {
  const first = await api('/api/v1/books?pageSize=5&page=1&sort=hot')
  const second = await api('/api/v1/books?pageSize=5&page=2&sort=hot')
  assert.equal(first.body.meta.total, second.body.meta.total)
  assert.equal(second.body.meta.page, 2)
  assert.equal(second.body.data.some((book: { id: string }) => first.body.data.some((item: { id: string }) => item.id === book.id)), false)
  const words = await api('/api/v1/books?words=gt60&status=serial')
  assert.ok(words.body.data.every((book: { wordCount: number; status: string }) => book.wordCount > 60 && book.status === 'serial'))
  const toc = await api('/api/v1/books/b1/chapters?pageSize=100&page=2')
  assert.equal(toc.body.data[0].index, 100)
  const query = toc.body.data[0].title
  const found = await api('/api/v1/books/b1/chapters?pageSize=100&q=' + encodeURIComponent(query))
  assert.ok(found.body.data.some((chapter: { id: string }) => chapter.id === toc.body.data[0].id))
  const reverse = await api('/api/v1/books/b1/chapters?pageSize=6&order=desc')
  assert.ok(reverse.body.data[0].index > 100)
})

test('登录 / 个人资料 / 等级 / 签到', async () => {
  const me = await api('/api/v1/auth/me', { token })
  assert.equal(me.body.data.id, 'u_me')
  assert.equal(me.body.data.handle, 'banzhan')

  const updated = await api('/api/v1/users/me', {
    method: 'PATCH',
    token,
    body: { avatarUrl: '/uploads/demo/avatar.png' },
  })
  assert.equal(updated.status, 200)
  assert.equal(updated.body.data.avatarUrl, '/uploads/demo/avatar.png')
  const refreshed = await api('/api/v1/users/u_me')
  assert.equal(refreshed.body.data.avatarUrl, '/uploads/demo/avatar.png')

  const level = await api('/api/v1/me/level', { token })
  assert.equal(level.status, 200)
  assert.ok(level.body.data.level.level >= 1)
  assert.deepEqual(
    level.body.data.dailyTasks.map((task: { key: string }) => task.key).sort(),
    ['checkin', 'comment', 'like', 'note', 'read', 'share', 'vote'],
  )

  const quota = await api('/api/v1/me/vote-quota', { token })
  assert.ok(quota.body.data.quota >= 2)

  const checkin1 = await api('/api/v1/me/checkin', { method: 'POST', token })
  assert.equal(checkin1.status, 200)
  assert.equal(checkin1.body.data.ok, true)
  const checkin2 = await api('/api/v1/me/checkin', { method: 'POST', token })
  assert.equal(checkin2.body.data.ok, false)
})

test('评论：创建、回复、点赞、删除', async () => {
  const created = await api('/api/v1/comments', {
    method: 'POST',
    token,
    body: {
      targetType: 'chapter',
      targetId: 'b2-c1',
      content: '测试评论：这一章的信息量很大。',
    },
  })
  assert.equal(created.status, 200, JSON.stringify(created.body))
  const commentId = created.body.data.id
  assert.equal(created.body.data.author.name, '半盏清茶')

  const reply = await api('/api/v1/comments', {
    method: 'POST',
    token,
    body: {
      targetType: 'chapter',
      targetId: 'b2-c1',
      content: '测试回复。',
      replyToId: commentId,
      replyToUserId: 'u_me',
    },
  })
  assert.equal(reply.status, 200)

  const list = await api('/api/v1/comments?targetType=chapter&targetId=b2-c1&sort=new&pageSize=10')
  assert.ok(list.body.data.some((c: any) => c.id === commentId))

  const liked = await api(`/api/v1/comments/${commentId}/like`, { method: 'POST', token })
  assert.equal(liked.body.data.liked, true)

  const notifications = await api('/api/v1/notifications/counts', { token })
  assert.ok(notifications.body.data.unread >= 1)

  const removed = await api(`/api/v1/comments/${commentId}`, { method: 'DELETE', token })
  assert.equal(removed.body.data.deleted, true)
})

test('书架 / 书签 / 笔记 / 进度 / 阅读时长', async () => {
  const shelf = await api('/api/v1/me/shelf?pageSize=5', { token })
  assert.ok(shelf.body.data.length >= 1)

  const before = shelf.body.data.length
  await api('/api/v1/me/shelf/b5', { method: 'POST', token })
  assert.equal((await api('/api/v1/me/shelf/b5', { method: 'POST', token })).body.data.inShelf, true)
  const afterAdd = await api('/api/v1/me/shelf?pageSize=10', { token })
  assert.equal(afterAdd.body.data.length, before + 1)
  await api('/api/v1/me/shelf/b5', { method: 'DELETE', token })
  assert.equal((await api('/api/v1/me/shelf/b5', { method: 'DELETE', token })).body.data.inShelf, false)
  const afterRemove = await api('/api/v1/me/shelf?pageSize=10', { token })
  assert.equal(afterRemove.body.data.length, before)

  const bookmark = await api('/api/v1/me/bookmarks', {
    method: 'POST',
    token,
    body: { bookId: 'b1', chapterId: 'b1-c2', excerpt: '测试书签' },
  })
  assert.equal(bookmark.status, 200)
  const bookmarks = await api('/api/v1/me/bookmarks', { token })
  assert.ok(bookmarks.body.data.some((b: any) => b.chapterId === 'b1-c2'))
  await api(`/api/v1/me/bookmarks/${bookmark.body.data.id}`, { method: 'DELETE', token })

  const note = await api('/api/v1/me/notes', {
    method: 'POST',
    token,
    body: { bookId: 'b1', chapterId: 'b1-c2', paraIndex: 2, text: '原文', thought: '测试笔记' },
  })
  assert.equal(note.status, 200)
  const notes = await api('/api/v1/me/notes', { token })
  assert.ok(notes.body.data.some((n: any) => n.id === note.body.data.id))
  await api(`/api/v1/me/notes/${note.body.data.id}`, { method: 'DELETE', token })

  const progress = await api('/api/v1/me/progress/b1', {
    method: 'PUT',
    token,
    body: { chapterId: 'b1-c2', chapterIndex: 1, percent: 66 },
  })
  assert.equal(progress.body.data.percent, 66)
  const progressGet = await api('/api/v1/me/progress/b1', { token })
  assert.equal(progressGet.body.data.progress.percent, 66)

  const log = await api('/api/v1/me/reading-log', { method: 'POST', token, body: { minutes: 12 } })
  assert.equal(log.body.data.added, 12)
  const stats = await api('/api/v1/me/reading-stats?days=7', { token })
  assert.equal(stats.body.data.days.length, 7)
})

test('动态：发布、点赞、转发', async () => {
  const created = await api('/api/v1/posts', {
    method: 'POST',
    token,
    body: { content: '测试动态：今天读完了《深空回信》。', topics: ['测试'], bookId: 'b2' },
  })
  assert.equal(created.status, 200, JSON.stringify(created.body))
  const postId = created.body.data.id
  assert.deepEqual(created.body.data.topics, ['测试'])

  const liked = await api(`/api/v1/posts/${postId}/like`, { method: 'POST', token })
  assert.equal(liked.body.data.liked, true)

  const repost = await api('/api/v1/posts/p1/repost', { method: 'POST', token, body: { comment: '转发测试' } })
  assert.equal(repost.status, 200)
  assert.equal(repost.body.data.repostOf.id, 'p1')

  const removed = await api(`/api/v1/posts/${postId}`, { method: 'DELETE', token })
  assert.equal(removed.body.data.deleted, true)
})

test('书评：发表、书单：创建并添加作品', async () => {
  const review = await api('/api/v1/reviews', {
    method: 'POST',
    token,
    body: { bookId: 'b1', title: '测试书评', content: '这是一段足够长的测试书评正文，用于验证接口。', rating: 5 },
  })
  assert.equal(review.status, 200, JSON.stringify(review.body))

  const list = await api('/api/v1/booklists', {
    method: 'POST',
    token,
    body: { title: '测试书单', description: '联调创建', bookIds: ['b1', 'b2'], tags: ['测试'] },
  })
  assert.equal(list.status, 200, JSON.stringify(list.body))
  const listId = list.body.data.id
  assert.equal(list.body.data.books.length, 2)

  const added = await api(`/api/v1/booklists/${listId}/books`, {
    method: 'POST',
    token,
    body: { bookId: 'b3' },
  })
  assert.equal(added.body.data.books.length, 3)

  const saved = await api(`/api/v1/booklists/${listId}/save`, { method: 'POST', token })
  assert.equal(saved.body.data.saved, true)

  await api(`/api/v1/booklists/${listId}`, { method: 'DELETE', token })
})

test('创作中心：普通读者不能投稿、发布章节或访问创作后台', async () => {
  const denied = await api('/api/v1/books', { method: 'POST', token, body: {} })
  assert.equal(denied.status, 403)
  const chapter = await api('/api/v1/books/b1/chapters', { method: 'POST', token, body: {} })
  assert.equal(chapter.status, 403)
  assert.equal((await api('/api/v1/creator/books', { token })).status, 403)
})

test('后台：不能再赋予已停用的角色', async () => {
  for (const role of ['editor', 'volunteer', 'moderator']) {
    const result = await api('/api/v1/admin/users/u_me', { method: 'PATCH', token: adminToken, body: { role } })
    assert.equal(result.status, 400)
  }
})

test('注册：昵称与登录名查重、并发提交、账号不可更名、密码保留空格', async () => {
  const register = (body: Record<string, unknown>) => api('/api/v1/auth/register', { method: 'POST', body })
  const input = { name: '  潮汐书友  ', handle: 'Sea_Reader', password: ' sea breeze ' }
  assert.equal((await api('/api/v1/auth/options')).body.data.mailEnabled, false)
  assert.equal((await register({ ...input, email: 'test@example.org' })).body.error.code, 'MAIL_DISABLED')
  assert.equal((await register({ ...input, name: {} })).body.error.code, 'INVALID_NAME')
  assert.equal((await register({ ...input, password: '        ' })).body.error.code, 'INVALID_PASSWORD')
  assert.equal((await register({ ...input, handle: '不可用' })).body.error.code, 'INVALID_HANDLE')
  const check = '/api/v1/auth/check-handle?handle=SEA_READER'
  assert.deepEqual((await api(check)).body.data, { handle: 'sea_reader', available: true })
  const responses = await Promise.all([register(input), register({ ...input, name: '另一位读者', handle: 'sea_reader' })])
  assert.deepEqual(responses.map((res) => res.status).sort(), [200, 409])
  assert.equal(responses.find((res) => res.status === 409)?.body.error.code, 'HANDLE_TAKEN')
  const reader = responses.find((res) => res.status === 200)!.body.data
  assert.equal(reader.user.handle, 'sea_reader')
  assert.equal((await api(check)).body.data.available, false)
  assert.equal((await register({ ...input, name: 'SEA_READER', handle: 'another' })).body.error.code, 'NAME_TAKEN')
  const update = (body: Record<string, unknown>) => api('/api/v1/users/me', { method: 'PATCH', token: reader.token, body })
  assert.equal((await update({ name: 'BANZHAN' })).body.error.code, 'NAME_TAKEN')
  assert.equal((await update({ handle: 'not_mine' })).body.error.code, 'IMMUTABLE_HANDLE')
  assert.equal((await update({ email: 'fake@example.org' })).body.error.code, 'EMAIL_VERIFICATION_REQUIRED')
  assert.equal((await update({ name: '新昵称' })).body.data.name, '新昵称')
  const second = await login('@SEA_READER', input.password)
  const change = (oldPassword: string, newPassword: string) => api('/api/v1/auth/change-password', {
    method: 'POST', token: reader.token, body: { oldPassword, newPassword },
  })
  assert.equal((await change(input.password.trim(), 'changed-password')).body.error.code, 'WRONG_PASSWORD')
  assert.equal((await change(input.password, 'a'.repeat(73))).body.error.code, 'INVALID_PASSWORD')
  assert.equal((await change(input.password, 'changed-password')).body.data.changed, true)
  assert.equal((await api('/api/v1/auth/me', { token: second })).status, 401)
  assert.equal((await api('/api/v1/auth/me', { token: reader.token })).status, 200)
  assert.equal((await api('/api/v1/auth/login', { method: 'POST', body: { login: 'sea_reader', password: input.password } })).status, 401)
  await login('新昵称', 'changed-password')
})

test('贴吧资料：仅通过后按本人选择公开，审核备注保密且不改变角色', async () => {
  const mine = '/api/v1/me/tieba'
  const queue = '/api/v1/admin/tieba-applications'
  const details = { nickname: '私下填写的昵称', followedBars: '有男不玩ML吧、测试书友吧' }
  const profileUrl = 'https://tieba.baidu.com/home/main?id=tb.1.example'
  const read = async () => (await api('/api/v1/users/u_me')).body.data
  const visible = { badge: true, nickname: true, followedBars: true, profileUrl: true }
  const change = (id: string, visibility: unknown, session = token) => api(mine + '/visibility', {
    method: 'PATCH', token: session, body: { id, visibility },
  })
  const submit = (session: string, patch = {}) => api(mine, { method: 'POST', token: session, body: { ...details, ...patch } })
  const decide = (id: string, action = 'approve', note = '') => api(`${queue}/${id}`, {
    method: 'PATCH', token: adminToken, body: { action, note },
  })
  assert.equal((await api(mine)).status, 401)
  assert.equal((await api(queue, { token })).status, 403)
  assert.equal((await submit(token, { nickname: ' ' })).status, 400)
  assert.equal((await submit(token, { followedBars: [] })).status, 400)
  assert.equal((await submit(token, { profileUrl: 'https://tieba.baidu.com.invalid/home/main?id=1' })).status, 400)
  assert.equal((await submit(token, { visibility: null })).status, 400)
  const first = (await submit(token)).body.data
  assert.deepEqual(first.visibility, visible)
  assert.equal((await read()).tieba, undefined)
  assert.equal((await change(first.id, visible, '')).status, 401)
  assert.equal((await change(first.id, visible, adminToken)).status, 409)
  assert.equal(first.status, 'pending')
  assert.equal(first.profileUrl, null)
  assert.equal((await api(mine, { token: adminToken })).body.data, null)
  assert.equal((await submit(token)).status, 409)
  const pending = (await api(queue, { token: adminToken })).body.data[0]
  assert.equal(pending.code, undefined)
  assert.equal(pending.nickname, details.nickname)
  assert.equal(pending.followedBars, details.followedBars)
  assert.equal((await decide(first.id, 'reject')).status, 400)
  assert.equal((await decide(first.id, 'reject', '请检查贴吧昵称')).body.data.status, 'rejected')
  assert.equal((await api(mine, { token })).body.data.note, '请检查贴吧昵称')
  assert.equal((await read()).tieba, undefined)
  const next = (await submit(token, { profileUrl: profileUrl + '&tracking=discard' })).body.data
  assert.equal(next.profileUrl, profileUrl)
  assert.equal((await change(first.id, visible)).status, 409)
  assert.equal((await decide(next.id, 'approve', '内部意见')).body.data.status, 'approved')
  assert.equal((await decide(next.id)).status, 409)
  assert.equal((await api(mine, { token })).body.data.status, 'approved')
  const notices = (await api('/api/v1/notifications', { token })).body.data.filter((item: {title: string}) => item.title === '资料审核结果已更新')
  assert.equal(notices.length, 2)
  assert.doesNotMatch(JSON.stringify(notices), /贴吧|私下填写|测试书友|tb\.1\.example/)
  const profile = (await api('/api/v1/users/u_me')).body.data
  assert.equal(profile.role, 'reader')
  assert.deepEqual(profile.tieba, { badge: true, ...details, profileUrl })
  assert.doesNotMatch(JSON.stringify(profile), /内部意见|请检查贴吧昵称/)
  assert.equal((await change(next.id, { ...visible, nickname: 'false' })).status, 400)
  const hidden = { badge: false, nickname: false, followedBars: false, profileUrl: false }
  assert.equal((await change(next.id, { ...hidden, badge: true })).status, 200)
  assert.deepEqual((await read()).tieba, { badge: true })
  assert.equal((await change(next.id, hidden)).status, 200)
  assert.equal((await read()).tieba, undefined)
  assert.doesNotMatch(JSON.stringify(await read()), /认证吧友|私下填写|测试书友|tb\.1\.example/)
  assert.equal((await change(next.id, { ...hidden, nickname: true })).status, 200)
  assert.deepEqual((await read()).tieba, { nickname: details.nickname })
  assert.equal((await api(mine, { token })).body.data.profileUrl, profileUrl)
  assert.equal((await api('/api/v1/creator/books', { token })).status, 403)
  const own = (await submit(adminToken, { visibility: hidden })).body.data
  assert.deepEqual(own.visibility, hidden)
  assert.equal((await decide(own.id)).status, 403)
})

test('作者认证：公开注册、退回重申、管理员审批、通知和原会话授权', async () => {
  const reg = await api('/api/v1/auth/register', {
    method: 'POST', body: { name: '试投稿读者', password: 'test-password', role: 'admin' },
  })
  assert.equal(reg.body.data.user.role, 'reader')
  const applicant = reg.body.data.token
  const mine = '/api/v1/me/author-application'
  const queue = '/api/v1/admin/author-applications'
  const submit = (statement = '我计划创作一部长篇原创校园小说，讲述海边小城的日常与四季。') =>
    api(mine, { token: applicant, method: 'POST', body: { statement } })
  const review = (id: string, action: string, note = '', reviewer = adminToken) =>
    api(queue + '/' + id, { token: reviewer, method: 'PATCH', body: { action, note } })
  assert.equal((await api(mine)).status, 401)
  assert.equal((await api(mine, { token: applicant })).body.data, null)
  assert.equal((await submit('   ')).status, 400)
  const first = (await submit()).body.data
  assert.equal(first.status, 'pending')
  assert.equal((await submit()).status, 409)
  assert.equal((await api(mine, { token })).body.data, null)
  assert.equal((await api('/api/v1/creator/books', { token: applicant })).status, 403)
  assert.equal((await api(queue, { token: applicant })).status, 403)
  assert.equal((await review(first.id, 'approve', '', applicant)).status, 403)
  assert.equal((await api(queue, { token: adminToken })).body.data[0].id, first.id)
  assert.equal((await review(first.id, 'reject')).status, 400)
  assert.equal((await review(first.id, 'reject', '请补充试读片段')).body.data.status, 'rejected')
  assert.equal((await api(mine, { token: applicant })).body.data.note, '请补充试读片段')
  assert.equal((await review(first.id, 'approve')).status, 409)
  const second = (await submit()).body.data
  assert.notEqual(first.id, second.id)
  assert.equal((await review(second.id, 'approve')).body.data.status, 'approved')
  assert.equal((await review(second.id, 'approve')).status, 409)
  assert.equal((await submit()).status, 409)
  assert.equal((await api('/api/v1/auth/me', { token: applicant })).body.data.role, 'author')
  assert.equal((await api('/api/v1/creator/books', { token: applicant })).status, 200)
  assert.equal((await api(queue, { token: applicant })).status, 403)
  const notices = await api('/api/v1/notifications', { token: applicant })
  assert.equal(notices.body.data.filter((n: { link: string }) => n.link === '/creator').length, 2)
})

test('阅读定位：预取不记阅读、跨书写入被拒绝、续读保留段内位置', async () => {
  const path = '/api/v1/me/progress/b1'
  const body = { chapterId: 'b1-c1', percent: 28, paraIndex: 3, paraOffset: 0.45 }
  assert.equal((await api(path, { token, method: 'PUT', body })).status, 200)
  const before = (await api('/api/v1/books/b1')).body.data.book.views
  assert.equal((await api('/api/v1/chapters/b1-c2?track=false', { token })).status, 200)
  assert.equal((await api('/api/v1/books/b1')).body.data.book.views, before)
  assert.equal((await api(path, { token, method: 'PUT', body: { ...body, chapterId: 'b2-c1' } })).status, 404)
  assert.equal((await api(path, { token, method: 'PUT', body: { ...body, paraOffset: 2 } })).status, 400)
  const view = (id: string) => api(`/api/v1/chapters/${id}/view`, { token, method: 'POST' })
  assert.equal((await view('b1-c1')).status, 200)
  const library = (await api('/api/v1/me/library', { token })).body.data
  assert.equal(library.history[0].chapterId, 'b1-c1')
  const saved = library.progress.find((item: { bookId: string }) => item.bookId === 'b1')
  assert.equal(saved.percent, 28)
  assert.equal(saved.paraIndex, 3)
  assert.equal(saved.paraOffset, 0.45)
  assert.equal((await api('/api/v1/me/library/books', { token })).body.data.find((item: { id: string }) => item.id === 'b1').firstChapterId, 'b1-c1')
  assert.equal((await view('b1-c2')).status, 200)
  const next = (await api(path, { token })).body.data.progress
  assert.equal(next.percent, 0)
  assert.equal(next.paraIndex, null)
  assert.equal((await api('/api/v1/me/library')).status, 401)
})

test('创作中心：创建作品、草稿、发布章节', async () => {
  const token = await login('qingya', 'demo1234')
  const created = await api('/api/v1/books', {
    method: 'POST',
    token,
    body: {
      title: '测试连载',
      category: '仙侠',
      tags: ['测试'],
      synopsis: '这是一段用于联调的作品简介，长度应该超过二十个字，确保通过校验。',
      hue: 120,
    },
  })
  assert.equal(created.status, 200, JSON.stringify(created.body))
  const bookId = created.body.data.id

  const draft = await api(`/api/v1/creator/drafts/${bookId}`, {
    method: 'PUT',
    token,
    body: { title: '第一章', content: '草稿正文' },
  })
  assert.equal(draft.status, 200)

  const endpoint = `/api/v1/books/${bookId}/chapters`
  const body = { title: '第一章 初见', content: '第一段正文。\n\n第二段正文更长了，用来测试分段。', requestId: 'chapter-retry-1' }
  const chapter = await api(endpoint, { method: 'POST', token, body })
  assert.equal(chapter.status, 200, JSON.stringify(chapter.body))
  assert.equal(chapter.body.data.chapter.paragraphs.length, 2)
  const replay = await api(endpoint, { method: 'POST', token, body })
  assert.equal(replay.body.data.chapter.id, chapter.body.data.chapter.id)
  assert.equal((await api(endpoint)).body.data.length, 1)
  const conflict = await api(endpoint, { method: 'POST', token, body: { ...body, content: '改过的正文' } })
  assert.equal(conflict.status, 409)
  assert.equal((await api(`/api/v1/creator/drafts/${bookId}`, { token })).body.data.content, '草稿正文')
  const matching = await api(endpoint, { method: 'POST', token, body: { title: '第一章', content: '草稿正文' } })
  assert.equal(matching.status, 200)

  const draftAfter = await api(`/api/v1/creator/drafts/${bookId}`, { token })
  assert.equal(draftAfter.body.data, null)

  const stats = await api('/api/v1/creator/stats', { token })
  assert.ok(stats.body.data.books >= 1)
})

test('通知：偏好、已读、SSE 前置检查', async () => {
  const prefs = await api('/api/v1/notifications/prefs', { token })
  assert.equal(prefs.status, 200)
  const updated = await api('/api/v1/notifications/prefs', {
    method: 'PUT',
    token,
    body: { quiet: true, quietStart: '22:30', quietEnd: '07:30' },
  })
  assert.equal(updated.body.data.quiet, true)
  assert.equal(updated.body.data.quietStart, '22:30')

  const list = await api('/api/v1/notifications?unread=1', { token })
  assert.ok(list.body.data.length >= 1)
  const id = list.body.data[0].id
  const read = await api(`/api/v1/notifications/${id}/read`, { method: 'POST', token })
  assert.equal(read.body.data.read, true)
})

test('上传拒绝 SVG、伪造 MIME 与非法 base64，合法图片可读取', async () => {
  const limits = await api('/api/v1/uploads/limits')
  assert.deepEqual(limits.body.data.mimeTypes.sort(), ['image/gif', 'image/jpeg', 'image/png', 'image/webp'])
  const upload = (mimeType: string, data: string) => api('/api/v1/uploads', { method: 'POST', token, body: { mimeType, data } })
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')
  assert.equal((await upload('image/svg+xml', svg)).body.error.code, 'INVALID_MIME')
  assert.equal((await upload('image/png', svg)).body.error.code, 'INVALID_IMAGE')
  assert.equal((await upload('image/png', '!!invalid!!')).body.error.code, 'INVALID_DATA')
  assert.equal((await upload('image/png', '')).body.error.code, 'EMPTY_FILE')
  const png = (await sharp({ create: { width: 12, height: 18, channels: 3, background: '#336699' } }).png().toBuffer()).toString('base64')
  assert.equal((await upload('image/jpeg', png)).body.error.code, 'INVALID_IMAGE')
  const accepted = await upload('image/png', `data:image/png;base64,${png}`)
  assert.equal(accepted.status, 200)
  const image = await fetch(`${base}${accepted.body.data.url}`)
  assert.equal(image.headers.get('content-type'), 'image/webp')
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await sharp(Buffer.from(await image.arrayBuffer())).metadata()).format, 'webp')
  const form = new FormData()
  form.set('file', new File([Buffer.from(png, 'base64')], 'cover.png', { type: 'image/png' }))
  const multipart = await fetch(`${base}/api/v1/uploads`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })
  assert.equal(multipart.status, 200)
  assert.equal((await multipart.json()).data.mimeType, 'image/webp')
})

test('图片转码剥离元数据、封面双尺寸、头像规格与解码失败', async () => {
  const original = await sharp({ create: { width: 1200, height: 1800, channels: 3, background: '#334455' } }).withExif({ IFD0: { Copyright: 'private-camera-data' } }).jpeg().toBuffer()
  const upload = (purpose: string) => api('/api/v1/uploads', { method: 'POST', token, body: { purpose, mimeType: 'image/jpeg', data: original.toString('base64') } })
  const cover = await upload('cover')
  assert.equal(cover.status, 200)
  const metadata = await sharp(Buffer.from(await (await fetch(base + cover.body.data.url)).arrayBuffer())).metadata()
  assert.deepEqual([metadata.width, metadata.height, metadata.format, metadata.exif], [960, 1440, 'webp', undefined])
  const thumbnail = await sharp(Buffer.from(await (await fetch(base + cover.body.data.thumbnailUrl)).arrayBuffer())).metadata()
  assert.deepEqual([thumbnail.width, thumbnail.height], [480, 720])
  const duplicate = await upload('cover')
  assert.equal(duplicate.body.data.url, cover.body.data.url)
  const avatar = await upload('avatar')
  const avatarMetadata = await sharp(Buffer.from(await (await fetch(base + avatar.body.data.url)).arrayBuffer())).metadata()
  assert.deepEqual([avatarMetadata.width, avatarMetadata.height], [256, 256])
  const truncated = await api('/api/v1/uploads', { method: 'POST', token, body: { mimeType: 'image/jpeg', data: original.subarray(0, 20).toString('base64') } })
  assert.equal(truncated.status, 400)
  assert.equal((await upload('invalid')).status, 400)
})

test('SEO 文本和 OG 位图支持弱 ETag / 304，写入后重新生成', async () => {
  for (const pathname of ['/sitemap.xml', '/sitemap-index.xml', '/sitemap-1.xml', '/rss.xml', '/feed.json', '/og/site.svg', '/og/book/b1.svg', '/og/site.png', '/og/book/b1.png']) {
    const first = await fetch(base + pathname)
    assert.equal(first.status, 200, pathname)
    const etag = first.headers.get('etag')
    assert.ok(etag, pathname)
    const body = Buffer.from(await first.arrayBuffer())
    if (pathname.endsWith('.png')) {
      const metadata = await sharp(body).metadata()
      assert.deepEqual([metadata.width, metadata.height, metadata.format], [1200, 630, 'png'])
    }
    const cached = await fetch(base + pathname, { headers: { 'if-none-match': `W/${etag}` } })
    assert.equal(cached.status, 304, pathname)
    assert.equal((await cached.arrayBuffer()).byteLength, 0)
  }
  assert.equal((await fetch(base + '/sitemap-999999.xml')).status, 404)
  assert.equal((await fetch(base + '/og/book/missing.png')).status, 404)
  const first = await fetch(base + '/og/book/b1.svg')
  const previous = first.headers.get('etag')!
  await first.text()
  const originalTitle = (await api('/api/v1/books/b1')).body.data.book.title
  const changed = await api('/api/v1/books/b1', { method: 'PATCH', token: adminToken, body: { title: '分享缓存失效测试作品' } })
  assert.equal(changed.status, 200)
  const refreshed = await fetch(base + '/og/book/b1.svg', { headers: { 'if-none-match': previous } })
  assert.equal(refreshed.status, 200)
  assert.notEqual(refreshed.headers.get('etag'), previous)
  await refreshed.text()
  await api('/api/v1/books/b1', { method: 'PATCH', token: adminToken, body: { title: originalTitle } })
})

test('Prometheus 与 JSON 运维指标包含数据库、缓存、浏览量和 SSE', async () => {
  const jsonMetrics = await api('/api/metrics')
  assert.equal(jsonMetrics.status, 200)
  assert.equal(typeof jsonMetrics.body.data.sqlite.walBytes, 'number')
  assert.equal(typeof jsonMetrics.body.data.cache.hitRate, 'number')
  const response = await fetch(base + '/api/metrics?format=prom')
  assert.match(response.headers.get('content-type')!, /text\/plain/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const text = await response.text()
  for (const metric of ['sqlite_wal_bytes', 'slow_sql_total', 'sqlite_busy_total', 'chapter_views_pending', 'cache_hit_ratio', 'sse_connections']) assert.match(text, new RegExp(`novelsite_${metric} [0-9.]+`))
})

test('SSE 短效 ticket、一次性消费、统一 CORS，拒绝 URL 长期 token', async () => {
  assert.equal((await api(`/api/v1/auth/me?token=${token}`)).status, 401)
  assert.equal((await api(`/api/v1/notifications/stream?token=${token}`)).status, 401)
  assert.equal((await api('/api/v1/notifications/stream-ticket', { method: 'POST' })).status, 401)
  const issued = await api('/api/v1/notifications/stream-ticket', { method: 'POST', token })
  assert.equal(issued.body.data.expiresIn, 30)
  assert.equal(issued.headers.get('cache-control'), 'no-store')
  const ticket = issued.body.data.ticket
  const controller = new AbortController()
  try {
    const response = await fetch(`${base}/api/v1/notifications/stream?ticket=${ticket}`, {
      signal: controller.signal,
      headers: { origin: 'http://localhost:5173' },
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173')
    assert.equal(response.headers.get('vary'), 'Origin')
    const first = await response.body!.getReader().read()
    assert.ok(new TextDecoder().decode(first.value).includes('event: connected'))
    assert.equal((await api(`/api/v1/notifications/stream?ticket=${ticket}`)).status, 401)
  } finally {
    controller.abort()
  }
})

test('权限：普通用户不能访问后台，管理员可以', async () => {
  const denied = await api('/api/v1/admin/overview', { token })
  assert.equal(denied.status, 403)

  const admin = await api('/api/v1/admin/overview', { token: adminToken })
  assert.equal(admin.status, 200)
  assert.ok(admin.body.data.users.total >= 20)

  const users = await api('/api/v1/admin/users?pageSize=5', { token: adminToken })
  assert.equal(users.body.data.length, 5)

  const schema = await api('/api/v1/admin/schema', { token: adminToken })
  assert.equal(schema.body.data.integrity, 'ok')
})

test('推广位申请与公告', async () => {
  const slots = await api('/api/v1/promo-slots')
  assert.ok(slots.body.data.length >= 3)
  const submit = await api('/api/v1/promo-requests', {
    method: 'POST',
    token,
    body: {
      kind: 'book',
      title: '测试推广申请',
      slot: 'sidebar',
      dateRange: '一周',
      reason: '这是一段用于联调的申请理由，长度足够。',
      contact: 'test@example.invalid',
    },
  })
  assert.equal(submit.status, 200, JSON.stringify(submit.body))
  const list = await api('/api/v1/me/promo-requests', { token })
  assert.ok(list.body.data.items.some((p: any) => p.id === submit.body.data.id))
  const cancel = await api(`/api/v1/me/promo-requests/${submit.body.data.id}`, { method: 'DELETE', token })
  assert.equal(cancel.body.data.cancelled, true)
})

test('OpenAPI 与文档', async () => {
  const openapi = await api('/api/openapi.json')
  assert.equal(openapi.status, 200)
  assert.equal(openapi.body.openapi, '3.1.0')
  assert.ok(Object.keys(openapi.body.paths).length > 50)
  const docs = await api('/api/docs')
  assert.equal(docs.status, 200)
  assert.ok(String(docs.body).includes('ML 据点 API'))
})

test('未知接口返回结构化 404', async () => {
  const res = await api('/api/v1/nope')
  assert.equal(res.status, 404)
  assert.equal(res.body.error.code, 'NOT_FOUND')
  assert.ok(res.body.requestId)
})

test('SEO：robots / sitemap / RSS / JSON Feed', async () => {
  const robots = await api('/robots.txt')
  assert.equal(robots.status, 200)
  assert.match(String(robots.body), /Sitemap: .*\/sitemap\.xml/)

  const sitemap = await api('/sitemap.xml')
  assert.equal(sitemap.status, 200)
  assert.match(String(sitemap.body), /<urlset/)
  assert.match(String(sitemap.body), /\/book\/b1</)
  assert.match(String(sitemap.body), /\/read\/b1\/b1-c1</)
  assert.ok((String(sitemap.body).match(/<url>/g) ?? []).length > 3000)

  const rss = await api('/rss.xml')
  assert.equal(rss.status, 200)
  assert.match(String(rss.body), /<rss version="2\.0"/)
  assert.match(String(rss.body), /<language>zh-CN<\/language>/)

  const feed = await api('/feed.json')
  assert.equal(feed.status, 200)
  const feedJson = feed.body as any
  assert.equal(feedJson.version, 'https://jsonfeed.org/version/1.1')
  assert.ok(feedJson.items.length > 0)
})

test('SEO：动态 meta、完整 HTML、OG 图', async () => {
  const meta = await api('/seo/meta?path=/book/b1')
  assert.equal(meta.status, 200)
  assert.match(meta.body.title, /青崖白鹿/)
  assert.ok(meta.body.description.length > 10)
  assert.ok(meta.body.jsonLd.length >= 2)
  assert.equal(meta.body.canonical, `${meta.body.canonical.split('/book/')[0]}/book/b1`)

  const chapter = await api('/seo/meta?path=/read/b1/b1-c1')
  assert.equal(chapter.status, 200)
  assert.match(chapter.body.title, /第一章 山中一日/)
  assert.match(chapter.body.robots, /index/)

  const html = await api('/seo/render?path=/read/b1/b1-c1')
  assert.equal(html.status, 200)
  assert.match(String(html.body), /<h1>第一章 山中一日<\/h1>/)
  assert.match(String(html.body), /application\/ld\+json/)
  assert.match(String(html.body), /rel="canonical"/)
  assert.match(String(html.body), /<p>/)
  assert.match(String(html.headers.get('content-type') ?? ''), /text\/html/)

  const missing = await api('/seo/render?path=/book/not-exist')
  assert.equal(missing.status, 404)
  assert.match(String(missing.body), /页面不存在/)

  const privateMeta = await api('/seo/meta?path=/shelf')
  assert.match(privateMeta.body.robots, /noindex/)

  const og = await api('/og/book/b1.svg')
  assert.equal(og.status, 200)
  assert.match(String(og.headers.get('content-type') ?? ''), /image\/svg\+xml/)
  assert.match(String(og.body), /<svg/)
})
