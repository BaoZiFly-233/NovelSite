import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'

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
  const suggest = await api('/api/v1/search/suggest?q=%E9%9D%92')
  assert.ok(suggest.body.data.items.length >= 1)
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
  assert.equal(level.body.data.dailyTasks.length, 8)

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
  const afterAdd = await api('/api/v1/me/shelf?pageSize=10', { token })
  assert.equal(afterAdd.body.data.length, before + 1)
  await api('/api/v1/me/shelf/b5', { method: 'DELETE', token })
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

test('创作中心：创建作品、草稿、发布章节', async () => {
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

  const chapter = await api(`/api/v1/books/${bookId}/chapters`, {
    method: 'POST',
    token,
    body: { title: '第一章 初见', content: '第一段正文。\n\n第二段正文更长了，用来测试分段。' },
  })
  assert.equal(chapter.status, 200, JSON.stringify(chapter.body))
  assert.equal(chapter.body.data.chapter.paragraphs.length, 2)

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
