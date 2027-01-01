import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import sharp from 'sharp'
import { defaultHero, defaultSlide } from '../../shared/contracts/hero.ts'
import { handleError, passwordError } from '../../shared/contracts/account-rules.ts'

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
  RATE_LIMIT_MAX: '1000',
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
  EMAIL_VERIFICATION_REQUIRED: '',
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
  if (options.body !== undefined && !(options.body instanceof FormData)) headers['content-type'] ??= 'application/json'
  if (options.token) headers.authorization = `Bearer ${options.token}`
  const res = await fetch(`${base}${pathname}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body instanceof FormData ? options.body : JSON.stringify(options.body),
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
  const fixtures = new DatabaseSync(dbFile)
  try {
    fixtures.exec(`UPDATE chapters SET volume = '启航篇' WHERE id IN ('b1-c1', 'b1-c2');
      UPDATE chapters SET volume = '归途篇' WHERE id = 'b1-c3';
      INSERT INTO reading_guides(book_id, route, source, heroine_count, pace, relations, checked) VALUES
        ('b1','长篇后宫','原创',3,'慢热','和谐',1), ('b2','短篇单女主','原创',1,'待核查资料','',0);
      INSERT INTO guide_characters(id,book_id,name,traits,chapter_id) VALUES
        ('guide-first','b1','人物甲','温柔','b1-c1'), ('guide-second','b1','人物乙','沉静','b1-c3')`)
  } finally { fixtures.close() }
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

test('HttpOnly Cookie 会话、来源验证、旧 Bearer 迁移、账号切换与注销隔离', async () => {
  const source = { origin: 'http://localhost:5173', 'x-session-mode': 'cookie' }
  const credentials = { login: 'banzhan', password: 'demo1234' }
  const rejected = await api('/api/v1/auth/login', { method: 'POST', body: credentials, headers: { ...source, origin: 'https://untrusted.example' } })
  assert.equal(rejected.status, 403)
  const missing = await api('/api/v1/auth/login', { method: 'POST', body: credentials, headers: { 'x-session-mode': 'cookie' } })
  assert.equal(missing.status, 403)
  const signedIn = await api('/api/v1/auth/login', { method: 'POST', body: credentials, headers: source })
  assert.equal(signedIn.status, 200)
  assert.equal(signedIn.body.data.token, undefined)
  assert.ok(signedIn.body.data.sessionId)
  const setCookie = signedIn.headers.get('set-cookie')!
  assert.match(setCookie, /HttpOnly/)
  assert.match(setCookie, /SameSite=Lax/)
  assert.match(setCookie, /Path=\//)
  const cookie = setCookie.split(';')[0]
  const originalId = signedIn.body.data.sessionId
  const authenticated = await api('/api/v1/auth/session', { headers: { cookie } })
  assert.equal(authenticated.body.data.user.handle, 'banzhan')
  assert.equal(authenticated.body.data.sessionId, originalId)
  assert.match(authenticated.headers.get('cache-control')!, /no-store/)
  assert.equal((await api('/api/v1/auth/me', { token: originalId })).status, 401)
  const blocked = await api('/api/v1/me/progress/b1', { method: 'PUT', headers: { cookie, origin: 'https://untrusted.example' }, body: {} })
  assert.equal(blocked.status, 403)
  const switched = await api('/api/v1/auth/login', { method: 'POST', body: { login: 'admin', password: 'demo1234' }, headers: { ...source, cookie, 'x-session-id': originalId } })
  assert.equal(switched.status, 200)
  const replacementCookie = switched.headers.get('set-cookie')!.split(';')[0]
  assert.equal((await api('/api/v1/auth/session', { headers: { cookie } })).body.data.user, null)
  const stale = await api('/api/v1/auth/logout', { method: 'POST', headers: { ...source, cookie: replacementCookie, 'x-session-id': originalId } })
  assert.equal(stale.status, 409)
  assert.equal(stale.headers.get('set-cookie'), null)
  const loggedOut = await api('/api/v1/auth/logout', { method: 'POST', headers: { ...source, cookie: replacementCookie, 'x-session-id': switched.body.data.sessionId } })
  assert.equal(loggedOut.status, 200)
  assert.match(loggedOut.headers.get('set-cookie')!, /Max-Age=0/)
  assert.equal((await api('/api/v1/auth/session', { headers: { cookie: replacementCookie } })).body.data.user, null)
  const legacy = await login('banzhan', 'demo1234')
  const migrated = await api('/api/v1/auth/session', { method: 'POST', token: legacy, headers: source })
  assert.equal(migrated.status, 200)
  assert.equal(migrated.body.data.token, undefined)
  assert.ok(migrated.headers.get('set-cookie'))
  assert.equal((await api('/api/v1/auth/me', { token: legacy })).status, 401)
  const migratedCookie = migrated.headers.get('set-cookie')!.split(';')[0]
  assert.equal((await api('/api/v1/auth/me', { headers: { cookie: migratedCookie } })).status, 200)
  assert.equal((await api('/api/v1/auth/session')).body.data.user, null)
})

test('岗位授权独立于读者身份，原会话立即生效，运营与客服互相隔离', async () => {
  const member = { user: (await api('/api/v1/auth/me', { token })).body.data, token }
  assert.deepEqual(member.user.duties, [])
  const actor = { token: member.token }
  const change = (duties: string[], previous: string[] = [], key = adminToken) =>
    api(`/api/v1/admin/users/${member.user.id}/duties`, { method: 'PATCH', token: key, body: { duties, previous } })
  const display = '/api/v1/admin/display'
  const ticket = await api('/api/v1/support', { token: adminToken, method: 'POST', body: { category: 'reading', content: '阅读反馈' } })
  const thread = '/api/v1/support/' + ticket.body.data.id
  assert.equal((await change(['support'], [], member.token)).status, 403)
  assert.equal((await change(['admin'])).status, 400)
  assert.equal((await change(['editor', 'editor'])).status, 400)
  assert.equal((await api(display, actor)).status, 403)
  assert.equal((await change(['operations'])).status, 200)
  assert.equal((await change(['operations'])).status, 200)
  assert.equal((await api(display, actor)).status, 200)
  assert.equal((await api(thread, actor)).status, 404)
  assert.equal((await api('/api/v1/admin/users', actor)).status, 403)
  assert.equal((await api('/api/v1/creator/books', actor)).status, 403)
  assert.equal((await change(['support'])).status, 409)
  assert.equal((await change(['support'], ['operations'])).status, 200)
  assert.equal((await api(display, actor)).status, 403)
  assert.equal((await api(thread, actor)).status, 200)
  assert.equal((await api('/api/v1/admin/tieba-applications', actor)).status, 403)
  const current = (await api('/api/v1/auth/me', actor)).body.data
  assert.equal(current.role, 'reader')
  assert.deepEqual(current.duties, ['support'])
  assert.equal((await api('/api/v1/users/' + member.user.id)).body.data.duties, undefined)
  assert.equal((await change([], ['support'])).status, 200)
  assert.equal((await api(thread, actor)).status, 404)
  const logs = await api('/api/v1/admin/audit-logs?action=admin.staff.update', { token: adminToken })
  assert.equal(logs.body.data.filter((entry: { targetId: string }) => entry.targetId === member.user.id).length, 3)
})

test('站点展示限制发布权限，首页即时更新并拒绝过期覆盖', async () => {
  const path = '/api/v1/admin/display'
  const save = (body: Record<string, unknown>, actor = adminToken) => api(path, { method: 'PATCH', token: actor, body })
  assert.equal((await api(path)).status, 401)
  assert.equal((await api(path, { token })).status, 403)
  const initial = (await api(path, { token: adminToken })).body.data
  assert.deepEqual((await api('/api/v1/home')).body.data.display, initial)
  assert.equal((await save(initial, token)).status, 403)
  assert.equal((await save({ ...initial, theme: 'unknown' })).status, 400)
  assert.equal((await save({ ...initial, title: ' ' })).status, 400)
  const changed = { ...initial, theme: 'winter', title: '冬日初雪', autoplay: false, showAnnouncements: false }
  const updated = await save(changed)
  assert.equal(updated.status, 200)
  assert.deepEqual((await api('/api/v1/home')).body.data.display, { ...changed, revision: initial.revision + 1 })
  assert.equal((await save(initial)).status, 409)
  assert.equal((await save({ ...initial, revision: updated.body.data.revision })).status, 200)
})

test('首页编排：只下发在展内容，保留顺序并支持恢复自动推荐', async () => {
  const path = '/api/v1/admin/display'
  const initial = (await api(path, { token: adminToken })).body.data
  const save = (slides: unknown[]) => api(path, { method: 'PATCH', token: adminToken, body: { ...initial, hero: { ...defaultHero, slides } } })
  const image = { ...defaultSlide, id: 'post', template: 'image', title: '海报', image: '/hero/shore.jpg' }
  for (const invalid of [[image, image], [{ ...image, image: '' }], [{ ...image, bookIds: ['missing'] }], [{ ...image, href: '//outside' }]]) {
    assert.equal((await save(invalid)).status, 400)
  }
  const result = await save([image, { ...image, id: 'hidden', enabled: false, title: '未发布海报' },
    { ...image, id: 'later', startsAt: '2099-01-01T00:00:00.000Z', title: '未来海报' },
    { ...defaultSlide, id: 'book', template: 'book', bookIds: ['b1'] }])
  assert.equal(result.status, 200)
  assert.equal(result.body.data.hero.slides.length, 4)
  for (const url of ['/api/v1/home', '/api/v1/home/normalized']) {
    const published = (await api(url)).body.data
    assert.deepEqual(published.hero.map((slide: { id: string }) => slide.id), ['post', 'book'])
    assert.doesNotMatch(JSON.stringify(published), /未来海报|未发布海报/)
  }
  assert.equal((await api(path, { method: 'PATCH', token: adminToken, body: { ...initial, revision: result.body.data.revision, hero: null } })).status, 200)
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

  const novels = await api('/api/v1/books?format=novel&pageSize=5')
  const comics = await api('/api/v1/books?format=comic&pageSize=5')
  assert.equal(novels.body.meta.total + comics.body.meta.total, books.body.meta.total)
  assert.ok(novels.body.data.every((book: { format: string }) => ['novel', 'illustrated'].includes(book.format)))
  assert.ok(comics.body.data.every((book: { format: string }) => book.format === 'comic'))

  const category = await api('/api/v1/books?category=%E4%BB%99%E4%BE%A0')
  assert.ok(category.body.data.every((b: any) => b.category === '仙侠'))

  const rankings = await api('/api/v1/rankings?type=votes&limit=3')
  assert.equal(rankings.body.data.length, 3)

  const categories = await api('/api/v1/categories')
  assert.ok(categories.body.data.length >= 12)
})

test('阅读导引只展示核查过的资料，按章节排列公开档案，书库列表不下发人物', async () => {
  const detail = await api('/api/v1/books/b1')
  const guide = detail.body.data.book.readingGuide
  assert.equal(guide.count, 3)
  assert.equal(guide.pace, '慢热')
  assert.deepEqual(guide.cast.map((item: {chapterId: string; chapterIndex: number}) => [item.chapterId, item.chapterIndex]), [['b1-c1', 0], ['b1-c3', 2]])
  assert.equal((await api('/api/v1/books/b2')).body.data.book.readingGuide, undefined)
  const list = await api('/api/v1/books?q=' + encodeURIComponent('青崖白鹿'))
  assert.equal(list.body.data[0].readingGuide, undefined)
})

test('偏好筛选与跨字段搜索，仅匹配已核查导引', async () => {
  const book = (await api('/api/v1/books/b1')).body.data.book
  const query = new URLSearchParams({ route: '长篇后宫', trait: '温柔', heroines: '3', sort: 'relevance', q: `${book.title} ${book.author}` })
  const result = await api(`/api/v1/books?${query}`)
  assert.deepEqual(result.body.data.map((item: { id: string }) => item.id), ['b1'])
  assert.equal((await api('/api/v1/books?trait=' + encodeURIComponent('待核查资料'))).body.meta.total, 0)
  query.append('tag', '古典仙侠')
  query.append('tag', '不存在的标签')
  assert.equal((await api(`/api/v1/books?${query}`)).body.meta.total, 0)
  assert.equal((await api(`/api/v1/books?${query}&tagMode=any`)).body.meta.total, 1)
  for (let index = 0; index < 7; index++) query.append('tag', String(index))
  assert.equal((await api(`/api/v1/books?${query}`)).status, 400)
})

test('人物票每人每书唯一，重复请求、改投、跨书、匿名隔离与撤回', async () => {
  const path = '/api/v1/books/b1/character-vote'
  const vote = (characterId: string | null) => api(path, { token, method: 'PUT', body: { characterId } })
  assert.equal((await api(path, { method: 'PUT', body: { characterId: 'guide-first' } })).status, 401)
  assert.equal((await vote('guide-first')).body.data.selected, 'guide-first')
  assert.equal((await vote('guide-first')).body.data.votes['guide-first'], 1)
  assert.equal((await api(path)).body.data.selected, null)
  assert.equal((await api('/api/v1/books/b2/character-vote', { token, method: 'PUT', body: { characterId: 'guide-first' } })).status, 400)
  assert.deepEqual((await vote('guide-second')).body.data.votes, { 'guide-first': 0, 'guide-second': 1 })
  assert.equal((await vote(null)).body.data.selected, null)
  assert.equal((await vote(null)).body.data.votes['guide-second'], 0)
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

test('分卷目录按卷名搜索、倒序分页，正文和相邻章节保留各自卷名', async () => {
  const directory = await api('/api/v1/books/b1/chapters?q=' + encodeURIComponent('启航篇') + '&order=desc&pageSize=1')
  assert.equal(directory.body.meta.total, 2)
  assert.equal(directory.body.data[0].id, 'b1-c2')
  assert.equal(directory.body.data[0].volume, '启航篇')
  const { chapter, navigation } = (await api('/api/v1/chapters/b1-c2?track=false')).body.data
  assert.equal(chapter.volume, '启航篇')
  assert.equal(navigation.prev.volume, '启航篇')
  assert.equal(navigation.next.volume, '归途篇')
  const ungrouped = await api('/api/v1/chapters/b1-c4?track=false')
  assert.equal(ungrouped.body.data.chapter.volume, undefined)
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

test('站内搜索与书库共用人气排序，同热度的第 25 本可在第二页找到', async () => {
  const db = new DatabaseSync(dbFile)
  const keyword = '索引样本  海风+&%_'
  const q = encodeURIComponent(keyword)
  const at = '2026-01-01T00:00:00.000Z'
  const insert = db.prepare(`INSERT INTO books(id,title,author,author_id,category,hot,views,updated_at,created_at)
    VALUES(?,?,'样本作者','u_a1','仙侠',10,?,?,?)`)
  const ids = (books: { id: string }[]) => books.map(book => book.id)
  try {
    for (let i = 25; i > 0; i--) {
      const id = 'search-spec-' + String(i).padStart(2, '0')
      insert.run(id, keyword + id, i <= 2 ? 0 : 1, at, at)
    }
    const preview = await api(`/api/v1/search?q=${q}&limit=25`)
    const browse = (page: number) => api(`/api/v1/books?q=${q}&sort=hot&pageSize=24&page=${page}`)
    const first = await browse(1)
    const second = await browse(2)
    assert.equal(preview.status, 200)
    assert.equal(first.body.meta.total, 25)
    assert.equal(first.body.data.length, 24)
    assert.deepEqual(ids(second.body.data), ['search-spec-02'])
    assert.deepEqual(ids(preview.body.data.books), ids([...first.body.data, ...second.body.data]))
  } finally {
    db.exec("DELETE FROM books WHERE id GLOB 'search-spec-[0-9][0-9]'")
    db.close()
  }
})

test('收录资料独立审核、授权说明保密、退回后重申、待审保留公开版本', async () => {
  const author = await login('qingya', 'demo1234')
  const book = (await api('/api/v1/books', { method: 'POST', token: author, body: { title: '五月小城', category: '都市现实', synopsis: '一座小城的故事，在春天的海边，有人重新遇见了童年伙伴。' } })).body.data
  const path = `/api/v1/creator/books/${book.id}/guide`
  const queue = '/api/v1/admin/guides'
  const form = { source: '授权转载', authorization: '私密授权材料', route: '短篇单女主', count: 1, pace: '青梅竹马', cast: [] }
  const submit = (data: object) => api(path, { method: 'POST', token: author, body: data })
  const review = async (action: string, note: string) => {
    const pending = (await api(queue, { token: adminToken })).body.data[0]
    return api(`${queue}/${pending.id}`, { method: 'PATCH', token: adminToken, body: { action, note } })
  }
  assert.equal((await api(path, { token })).status, 403)
  assert.equal((await api(queue, { token: author })).status, 403)
  assert.equal((await submit({ ...form, authorization: '' })).status, 400)
  assert.equal((await submit(form)).status, 200)
  assert.equal((await submit(form)).status, 409)
  assert.equal((await review('reject', '')).status, 400)
  assert.equal((await review('reject', '补充说明')).status, 200)
  assert.equal((await api(path, { token: author })).body.data.note, '补充说明')
  const detail = async () => (await api(`/api/v1/books/${book.id}`)).body.data.book
  assert.equal((await detail()).readingGuide, undefined)
  await submit(form)
  assert.equal((await review('approve', '')).status, 200)
  assert.equal((await detail()).readingGuide.pace, form.pace)
  assert.ok(!JSON.stringify(await detail()).includes(form.authorization))
  await submit({ ...form, pace: '修改中' })
  assert.equal((await detail()).readingGuide.pace, form.pace)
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
  const anchored = await api(`/api/v1/books/b1/chapters?pageSize=100&anchor=${toc.body.data[0].id}`)
  assert.equal(anchored.body.meta.page, 2)
  assert.deepEqual(anchored.body.data, toc.body.data)
  const query = toc.body.data[0].title
  const found = await api('/api/v1/books/b1/chapters?pageSize=100&q=' + encodeURIComponent(query))
  assert.ok(found.body.data.some((chapter: { id: string }) => chapter.id === toc.body.data[0].id))
  const reverse = await api('/api/v1/books/b1/chapters?pageSize=6&order=desc')
  assert.ok(reverse.body.data[0].index > 100)
})

test('目录锚点按可见章节定位，回收前文后跨过第 100 章边界', async () => {
  const chapters = '/api/v1/books/b1/chapters?pageSize=100&anchor='
  const before = await api(chapters + 'b1-c100')
  assert.equal(before.body.meta.page, 1)
  assert.equal(before.body.data.at(-1).id, 'b1-c100')
  const db = new DatabaseSync(dbFile)
  const changeStatus = db.prepare("UPDATE chapters SET status=? WHERE id='b1-c10'")
  try {
    changeStatus.run('deleted')
    const shifted = await api(chapters + 'b1-c101')
    assert.equal(shifted.body.meta.page, 1)
    assert.equal(shifted.body.data.at(-1).id, 'b1-c101')
    const following = await api(chapters + 'b1-c102')
    assert.equal(following.body.meta.page, 2)
    assert.equal(following.body.data[0].id, 'b1-c102')
    const reversed = await api(chapters + 'b1-c101&order=desc')
    assert.equal(reversed.body.meta.page, Math.floor((shifted.body.meta.total - 100) / 100) + 1)
    assert.ok(reversed.body.data.some((chapter: { id: string }) => chapter.id === 'b1-c101'))
  } finally {
    changeStatus.run('published')
    db.close()
  }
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
    ['comment', 'like', 'note', 'read', 'share', 'vote'],
  )

  const quota = await api('/api/v1/me/vote-quota', { token })
  assert.equal(quota.body.data.quota, 4)

  const checkin1 = await api('/api/v1/me/checkin', { method: 'POST', token })
  assert.equal(checkin1.status, 200)
  assert.equal(checkin1.body.data.ok, true)
  const checkin2 = await api('/api/v1/me/checkin', { method: 'POST', token })
  assert.equal(checkin2.body.data.ok, false)
})

test('新注册读者无需升级即可发布章评、段评和回复', async () => {
  const registration = await api('/api/v1/auth/register', { method: 'POST', body: { name: '初来读者', password: 'reader-test-2026' } })
  assert.equal(registration.status, 200)
  const token = registration.body.data.token
  const level = await api('/api/v1/me/level', { token })
  assert.equal(level.body.data.level.level, 0)
  assert.equal((await api('/api/v1/me/vote-quota', { token })).body.data.quota, 4)
  for (const [targetType, targetId] of [['chapter', 'b2-c1'], ['paragraph', 'b1-c1:2']]) {
    const body = { targetType, targetId, content: '刚读到这里' }
    const post = await api('/api/v1/comments', { method: 'POST', token, body })
    assert.equal(post.status, 200)
    const reply = await api('/api/v1/comments', { method: 'POST', token, body: { ...body, replyToId: post.body.data.id, content: '期待下一章' } })
    assert.equal(reply.status, 200)
    assert.equal(reply.body.data.replyToId, post.body.data.id)
  }
})

test('私密反馈仅本人和管理员可读，章节问题另向对应作者开放', async () => {
  const author = await login('qingya', 'demo1234')
  const mine = (await api('/api/v1/creator/books', { token: author })).body.data.find((book: {chapters: number}) => book.chapters > 0)
  const chapter = (await api(`/api/v1/books/${mine.id}/chapters`)).body.data[0]
  const form = new FormData()
  form.set('content','申请版权核查')
  form.set('category','copyright')
  form.set('origin', `/works/${mine.id}`)
  const png = await sharp({create:{width:8,height:8,channels:3,background:'white'}}).png().toBuffer()
  form.set('image', new Blob([new Uint8Array(png)], {type:'image/png'}), 'proof.png')
  const ticket = await api('/api/v1/support', {method:'POST', token, body:form})
  assert.equal(ticket.status, 200)
  const path = `/api/v1/support/${ticket.body.data.id}`
  assert.equal((await api(path, {token:author})).status, 404)
  assert.match((await api(path, {token:adminToken})).body.data.image, /^data:image\/webp;base64,/)
  assert.equal((await api(path,{method:'POST',token,body:{status:'resolved',content:'关闭'}})).status,403)
  const chapterTicket = await api('/api/v1/support', {method:'POST',token,body:{category:'chapter',origin:`/read/${mine.id}/${chapter.id}`,content:'本章有错字'}})
  const thread = `/api/v1/support/${chapterTicket.body.data.id}`
  const focused = `/api/v1/support?ticket=${ticket.body.data.id}&pageSize=1`
  assert.equal((await api(focused, {token})).body.data[0].id, ticket.body.data.id)
  assert.deepEqual((await api(focused, {token:author})).body.data, [])
  assert.equal((await api(thread,{method:'POST',token:author,body:{status:'resolved',content:'已修正'}})).status,200)
  assert.equal((await api(thread,{token})).body.data.messages.length,2)
  assert.equal((await api('/api/v1/support',{token:author})).body.data.length,1)
  assert.deepEqual((await api('/api/v1/support?scope=mine',{token:author})).body.data, [])
  assert.equal((await api(thread,{token})).body.data.device, undefined)
})

test('网站反馈保存标题、可选设备信息与三张私密截图，限制数量和总大小', async () => {
  const form = new FormData()
  form.set('category', 'reading')
  form.set('subject', ' 手机阅读时无法翻页 ')
  form.set('content', '点击下一章没有响应')
  form.set('origin', '/studio/reports?source=search#top')
  form.set('browser', 'Firefox')
  form.set('screen', '390 × 844')
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } }).png().toBuffer()
  const proof = new Blob([new Uint8Array(png)], { type: 'image/png' })
  for (let index = 0; index < 3; index++) form.append('image', proof, `proof-${index}.png`)
  const submit = () => api('/api/v1/support', { method: 'POST', token, body: form })
  const ticket = await submit()
  assert.equal(ticket.status, 200)
  const id = ticket.body.data.id
  const record = (await api(`/api/v1/support?ticket=${id}&scope=mine`, { token })).body.data[0]
  assert.equal(record.subject, '手机阅读时无法翻页')
  assert.equal(record.origin, '/studio/reports')
  assert.equal(record.hasScreenshot, true)
  assert.equal(record.browser, undefined)
  assert.deepEqual((await api(`/api/v1/support?ticket=${id}&scope=mine`, { token: adminToken })).body.data, [])
  const thread = (await api(`/api/v1/support/${id}`, { token: adminToken })).body.data
  assert.deepEqual(thread.device, { browser: 'Firefox', screen: '390 × 844' })
  assert.equal(thread.additionalImages.length, 2)
  for (const image of [thread.image, ...thread.additionalImages]) assert.match(image, /^data:image\/webp;base64,/)
  form.append('image', proof, 'extra.png')
  assert.equal((await submit()).status, 400)
  form.set('image', new Blob([new Uint8Array(3 * 1024 * 1024)], { type: 'image/png' }), 'big.png')
  form.append('image', proof, 'extra.png')
  assert.equal((await submit()).status, 413)
  form.delete('image')
  form.set('subject', '   ')
  assert.equal((await submit()).status, 400)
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

test('段评：真实回复关系、跨段校验、提交与点赞幂等、删除保留子讨论', async () => {
  const post = (fields: Record<string, unknown>) => api('/api/v1/comments', { method: 'POST', token, body: { targetType: 'paragraph', targetId: 'b1-c1:1', content: '测试讨论', ...fields } })
  const version = (await api('/api/v1/chapters/b1-c1?track=false')).body.data.chapter.version
  assert.ok(version)
  assert.equal((await post({ chapterVersion: 'stale' })).body.error.code, 'PARAGRAPH_CHANGED')
  const root = (await post({ requestId: 'comment-test', chapterVersion: version })).body.data
  assert.equal((await post({ requestId: 'comment-test' })).body.data.id, root.id)
  assert.equal((await post({ requestId: 'comment-test', content: '修改' })).status, 409)
  assert.equal((await post({ targetId: 'b1-c1:2', replyToId: root.id })).status, 404)
  const child = (await post({ replyToId: root.id, replyToUserId: 'wrong' })).body.data
  assert.equal(child.replyToUserId, root.authorId)
  const leaf = (await post({ replyToId: child.id })).body.data
  const discussion = '/api/v1/comments/discussion?targetType=paragraph&targetId=b1-c1:1&sort=new&pageSize=1'
  const first = (await api(discussion)).body.data
  assert.equal(first.items[0].id, root.id)
  assert.equal(first.items[0].replyCount, 1)
  assert.equal(first.previews[0].id, child.id)
  assert.equal(first.previews[0].replyCount, 1)
  assert.deepEqual(first.previews.map((item: { id: string }) => item.id), [child.id, leaf.id])
  const expanded = (await api(`${discussion}&parent=${root.id}`)).body.data
  assert.deepEqual(expanded.previews.map((item: { id: string }) => item.id), [leaf.id])
  const focused = (await api(`${discussion}&focus=${leaf.id}`)).body.data
  assert.deepEqual(focused.path.map((item: { id: string }) => item.id), [root.id, child.id, leaf.id])
  const children = (await api(`${discussion}&parent=${child.id}`)).body.data
  assert.equal(children.items[0].id, leaf.id)
  assert.equal(children.total, 1)
  assert.equal(children.hasMore, false)
  assert.equal((await api(`${discussion.replace('c1:1', 'c1:2')}&parent=${child.id}`)).status, 404)
  assert.deepEqual((await api(`${discussion.replace('c1:1', 'c1:2')}&focus=${leaf.id}`)).body.data.path, [])
  const report = () => api('/api/v1/reports', { method: 'POST', token: adminToken, body: { targetType: 'comment', targetId: child.id, reason: '重复举报测试' } })
  const submitted = await report()
  assert.ok(submitted.body.data.id)
  assert.equal((await report()).body.data.id, submitted.body.data.id)
  assert.equal((await api('/api/v1/admin/reports', { token })).status, 403)
  const queue = (await api('/api/v1/admin/reports', { token: adminToken })).body.data
  assert.equal(queue.find((item: { id: string }) => item.id === submitted.body.data.id)?.commentContent, child.content)
  const find = async () => (await api('/api/v1/comments?targetType=paragraph&targetId=b1-c1:1&sort=new&pageSize=100')).body.data.find((item: { id: string }) => item.id === root.id)
  assert.equal((await find()).replies[0].replies[0].id, leaf.id)
  for (const liked of [true, true, false, false]) {
    const response = await api(`/api/v1/comments/${root.id}/like`, { method: 'PUT', token, body: { liked } })
    assert.equal(response.body.data.likes, Number(liked))
  }
  await api(`/api/v1/comments/${child.id}`, { method: 'DELETE', token })
  assert.equal((await find()).replies[0].id, leaf.id)
  const moderated = await api(`/api/v1/admin/content/comments/${root.id}`, { method: 'PATCH', token: adminToken, body: { action: 'delete', reason: '仅删除主评' } })
  assert.equal(moderated.status, 200)
  assert.equal((await api(`${discussion}&focus=${leaf.id}`)).body.data.path[0].id, leaf.id)
})

async function checkCommentMedia(url: string) {
  const media = [{ url, kind: 'sticker' }]
  const post = (account: string, items = media) => api('/api/v1/comments', { method: 'POST', token: account, body: { targetType: 'paragraph', targetId: 'b1-c1:2', media: items } })
  assert.equal((await post(adminToken)).status, 400)
  assert.equal((await post(token, [...media, ...media])).status, 400)
  const published = (await post(token)).body.data
  assert.deepEqual(published.media, media)
  const save = (saved: boolean, commentId?: string) => api('/api/v1/me/stickers', { method: 'PUT', token: adminToken, body: { url, saved, commentId } })
  assert.equal((await save(true)).status, 400)
  assert.deepEqual((await save(true, published.id)).body.data, [url])
  assert.deepEqual((await api('/api/v1/me/stickers', { token })).body.data, [])
  assert.deepEqual((await save(false)).body.data, [])
  assert.equal((await post(adminToken)).status, 200)
  const read = await api('/api/v1/chapters/b1-c1/comments')
  assert.deepEqual(read.body.data.find((item: { id: string }) => item.id === published.id).media, media)
  const edit = (account: string, body: Record<string, unknown>) => api(`/api/v1/comments/${published.id}`, { method: 'PATCH', token: account, body: { updatedAt: published.updatedAt, ...body } })
  assert.equal((await edit(adminToken, { content: '管理员不能改写别人的话' })).status, 403)
  assert.equal((await edit(token, { content: '缺少\uFFFC表情', media: [] })).status, 400)
  assert.equal((await edit(token, { content: '撤销失败的修改', media: [{ url: '/uploads/unknown.webp', kind: 'image' }] })).status, 400)
  const mixed = [...media, ...media, { url, kind: 'image' }]
  const edited = await edit(token, { content: '前\uFFFC中\uFFFC后', media: mixed })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.data.createdAt, published.createdAt)
  assert.notEqual(edited.body.data.updatedAt, published.updatedAt)
  assert.equal((await edit(token, { content: '过期版本' })).status, 409)
  const result = (await api(`/api/v1/comments/discussion?targetType=paragraph&targetId=b1-c1:2&focus=${published.id}`)).body.data.path[0]
  assert.equal(result.content, '前\uFFFC中\uFFFC后')
  assert.deepEqual(result.media, mixed)
  assert.equal((await edit(token, { updatedAt: result.updatedAt, media: [], content: '只留下文字' })).body.data.media, undefined)
}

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
  assert.equal(bookmarks.body.meta.page, 1)
  assert.match(bookmarks.headers.get('cache-control') ?? '', /no-store/)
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

test('阅读历史以可见记录分页，按书名、作者和公开章节检索且只返回本人记录', async () => {
  const owner = await login('cat4am', env.DEMO_PASSWORD)
  const path = '/api/v1/me/history'
  const search = (q: unknown, suffix = '', session = owner) =>
    api(path + '/search' + suffix, { method: 'POST', token: session, body: { q } })
  assert.equal((await search('回声', '', '')).status, 401)
  assert.equal((await api(path + '/search', { method: 'POST', token: owner })).status, 415)
  for (const q of [undefined, null, 1, [], {}, '长'.repeat(101)]) {
    assert.equal((await search(q)).body.error.code, 'INVALID_HISTORY_QUERY')
  }
  assert.equal((await search(' ' + '字'.repeat(100) + ' ')).status, 200)

  const db = new DatabaseSync(dbFile)
  const at = '2026-01-01T00:00:00.000Z'
  const book = db.prepare(`INSERT INTO books(id,title,author,author_id,category,updated_at,created_at)
    VALUES(?,?,?,'u_a1','仙侠',?,?)`)
  const chapter = db.prepare(`INSERT INTO chapters(id,book_id,chapter_index,title,published_at,updated_at) VALUES(?,?,1,?,?,?)`)
  const history = db.prepare(`INSERT INTO history_items(user_id,book_id,chapter_id,chapter_index,chapter_title,read_at)
    VALUES(?,?,?,1,'已改名前的快照',?)`)
  const ids: string[] = []
  try {
    for (const total of [0, 29, 30, 31, 60]) {
      while (ids.length < total) {
        const id = 'hist-spec-' + String(ids.length + 1).padStart(2, '0')
        book.run(id, '回声' + id, ids.length < 30 ? '北港作家' : '南岸作家', at, at)
        chapter.run(id + '-c1', id, ids.length === 0 ? '灯塔%_SEA' : '潮汐' + id, at, at)
        history.run('u_r1', id, id + '-c1', at)
        ids.push(id)
      }
      const totalPages = Math.max(1, Math.ceil(total / 30))
      for (let page = 1; page <= totalPages; page++) {
        const suffix = '?page=' + page
        const all = await api(path + suffix, { token: owner })
        const match = await search(' 回声 ', suffix)
        assert.equal(match.status, 200)
        assert.match(match.headers.get('cache-control')!, /private, no-store/)
        assert.deepEqual(match.body.meta, { page, pageSize: 30, total, totalPages, hasMore: page < totalPages })
        assert.deepEqual(match.body.data.map((row: { book: { id: string } }) => row.book.id), ids.slice((page - 1) * 30, page * 30))
        assert.deepEqual(all.body, match.body)
      }
    }
    assert.equal((await search('回声', '', adminToken)).body.meta.total, 0)
    assert.equal((await search('  ')).body.meta.total, 60)
    assert.equal((await search('北港')).body.meta.hasMore, false)
    assert.equal((await search('北港')).body.meta.total, 30)
    assert.equal((await search('南岸', '?pageSize=1&page=2')).body.data[0].book.id, ids[31])
    assert.equal((await search('%_sea')).body.meta.total, 1)
    assert.equal((await search('已改名前的快照')).body.meta.total, 0)
    db.prepare("UPDATE chapters SET status='deleted' WHERE book_id=?").run(ids[0])
    db.prepare("UPDATE books SET visibility='private' WHERE id=?").run(ids[1])
    assert.equal((await search('灯塔')).body.meta.total, 0)
    const remaining = await search('北港')
    assert.equal(remaining.body.meta.total, 29)
    assert.equal(remaining.body.data[0].chapterId, null)
    assert.equal(remaining.body.data[0].chapterTitle, '该章节暂不可读')
    assert.equal((await api(path, { method: 'DELETE', token: owner })).body.data.deleted, 60)
    assert.equal((await search('回声')).body.meta.total, 0)
  } finally {
    db.exec("DELETE FROM books WHERE id GLOB 'hist-spec-[0-9][0-9]'")
    db.close()
  }
})

test('书签检索仅匹配本人可见的书名、当前章节名与摘录，先筛选再分页', async () => {
  const owner = await login('cat4am', env.DEMO_PASSWORD)
  const path = '/api/v1/me/bookmarks/search'
  const search = (q: unknown, suffix = '', session = owner) =>
    api(path + suffix, { method: 'POST', token: session, body: { q } })
  assert.equal((await search('灯塔', '', '')).status, 401)
  assert.equal((await api(path, { method: 'POST', token: owner })).status, 415)
  for (const q of [null, 0, [], {}, '字'.repeat(101)]) {
    assert.equal((await search(q)).body.error.code, 'INVALID_BOOKMARK_QUERY')
  }
  const db = new DatabaseSync(dbFile)
  try {
    db.exec(`INSERT INTO books(id,title,author,author_id,category,updated_at,created_at)
      VALUES('mark-search','灯塔与白帆','书友','u_a1','科幻','','');
      INSERT INTO chapters(id,book_id,chapter_index,title,published_at,updated_at)
      VALUES('mark-c1','mark-search',1,'新的旅程','','v2'),('mark-c2','mark-search',2,'第二章','','v1')`)
    const add = db.prepare(`INSERT INTO bookmarks(id,user_id,book_id,chapter_id,chapter_title,excerpt,created_at)
      VALUES(?,'u_r1','mark-search',?,'过期标题',?,'2026-01-01')`)
    const locate = db.prepare("INSERT INTO bookmark_anchors VALUES(?, 'text', ?, 0, 'v1')")
    for (let i = 0; i < 32; i++) {
      const id = 'bookmark-search-' + String(i).padStart(2, '0')
      add.run(id, i === 31 ? 'mark-c2' : 'mark-c1', i === 0 ? 'Echo%_星' : '海面')
      if (i) locate.run(id, i)
    }
    const scope = '?bookId=mark-search'
    const first = await search('  灯塔与白帆  ', scope)
    assert.equal(first.status, 200)
    assert.match(first.headers.get('cache-control')!, /private, no-store/)
    assert.deepEqual(first.body.meta, { page: 1, pageSize: 30, total: 32, totalPages: 2, hasMore: true })
    assert.deepEqual(first.body, (await search(' ', scope)).body)
    assert.equal(first.body.data[0].id, 'bookmark-search-31')
    const last = await search('新的旅程', scope + '&page=2')
    assert.equal(last.body.meta.total, 31)
    assert.equal(last.body.meta.hasMore, false)
    assert.deepEqual(last.body.data.map((row: { id: string }) => row.id), ['bookmark-search-00'])
    assert.equal(last.body.data[0].position, null)
    assert.equal((await search('海面', scope + '&chapterId=mark-c1')).body.data[0].outdated, true)
    assert.equal((await search('echo%_', scope)).body.meta.total, 1)
    assert.equal((await search('%_', scope)).body.meta.total, 1)
    assert.equal((await search('过期标题', scope)).body.meta.total, 0)
    assert.equal((await search('灯塔与白帆', '?bookId=b1')).body.meta.total, 0)
    assert.equal((await search('灯塔与白帆', '', adminToken)).body.meta.total, 0)
    db.exec("UPDATE chapters SET status='deleted' WHERE id='mark-c1'")
    assert.equal((await search('海面', scope)).body.meta.total, 1)
    db.exec("UPDATE books SET visibility='private' WHERE id='mark-search'")
    assert.equal((await search('海面', scope)).body.meta.total, 0)
  } finally {
    db.exec("DELETE FROM books WHERE id='mark-search'")
    db.close()
  }
})

test('私有笔记支持分页检索和版本检查，保留旧列表、书架和编辑契约', async () => {
  const path = '/api/v1/me/notes'
  const search = (q: unknown, suffix = '', owner = token) =>
    api(path + '/search' + suffix, { method: 'POST', token: owner, body: { q } })
  assert.equal((await search('', '', '')).status, 401)
  assert.equal((await api(path)).status, 401)
  assert.equal((await api(path + '/search', { method: 'POST', token })).status, 415)
  assert.equal((await api(path + '/search', {
    method: 'POST', token, headers: { 'content-type': 'application/json; charset=utf-8' }, body: { q: '' },
  })).status, 200)
  for (const q of [undefined, null, 42, [], {}, '长'.repeat(101)]) {
    assert.equal((await search(q, '?q=ignored')).body.error.code, 'INVALID_NOTE_QUERY')
  }
  assert.equal((await search('  ' + '长'.repeat(100) + '  ')).status, 200)
  const form = new FormData()
  form.set('q', '测试')
  assert.equal((await api(path + '/search', { method: 'POST', token, body: form })).status, 415)

  const thought = '分页样本%_SEA'
  const ids: string[] = []
  for (const chapterId of ['b1-c2', 'b1-c3']) {
    const note = await api(path, { method: 'POST', token, body: { bookId: 'b1', chapterId, text: '原文', thought } })
    assert.equal(note.status, 200)
    ids.push(note.body.data.id)
  }
  const first = await search('  %_sea  ', '?pageSize=1')
  assert.equal(first.status, 200)
  assert.match(first.headers.get('cache-control')!, /private, no-store/)
  assert.deepEqual(first.body.meta, { page: 1, pageSize: 1, total: 2, totalPages: 2, hasMore: true })
  const second = await search(thought, '?pageSize=1&page=2')
  assert.deepEqual([first.body.data[0].id, second.body.data[0].id].sort(), [...ids].sort())
  assert.equal(second.body.meta.hasMore, false)
  assert.equal((await search(thought, '', adminToken)).body.meta.total, 0)
  const all = await search(' ')
  assert.equal(all.body.meta.pageSize, 20)
  assert.equal((await search('', '?pageSize=999')).body.meta.pageSize, 100)
  const legacy = (await api('/api/v1/me/library', { token })).body.data
  const compact = (await api('/api/v1/me/library?notes=count', { token })).body.data
  assert.equal(legacy.noteCount, all.body.meta.total)
  assert.equal(legacy.notes.length, legacy.noteCount)
  assert.equal(compact.noteCount, legacy.noteCount)
  assert.deepEqual(compact.notes, [])
  const counts = (await api('/api/v1/me/library?notes=count&bookmarks=count', { token })).body.data
  assert.deepEqual(counts.bookmarks, [])
  assert.equal(counts.bookmarkCount, legacy.bookmarkCount)
  assert.equal(counts.noteCount, legacy.noteCount)

  const list = await api(path + '?bookId=b1&chapterId=b1-c2', { token })
  assert.match(list.headers.get('cache-control')!, /private, no-store/)
  assert.equal(list.body.meta.pageSize, 100)
  const bookPage = await api(path + '?bookId=b1&page=2&pageSize=1', { token })
  assert.equal(bookPage.body.meta.page, 2)
  assert.equal(bookPage.body.data.length, 1)
  assert.equal(bookPage.body.data[0].id, second.body.data[0].id)
  assert.ok(Array.isArray(list.body.data))
  assert.equal(list.body.data[0].id, ids[0])
  assert.equal(list.body.meta.total, 1)
  assert.equal((await api(path + '?bookId=b2&chapterId=b1-c2', { token })).body.meta.total, 0)
  const patch = (body: unknown, owner = token) => api(path + '/' + ids[0], { token: owner, method: 'PATCH', body })
  assert.equal((await patch({ thought: '越权' }, adminToken)).status, 403)
  assert.equal((await patch({ thought: '未登录' }, '')).status, 401)
  for (const thought of [null, undefined, 42, [], {}]) {
    assert.equal((await patch({ thought })).body.error.code, 'INVALID_NOTE')
  }
  assert.equal((await patch({ thought: '  ' })).body.error.code, 'EMPTY_NOTE')
  assert.equal((await patch({ thought: '长'.repeat(2001) })).body.error.code, 'NOTE_TOO_LONG')
  assert.equal((await patch({ thought: '版本不匹配', expectedUpdatedAt: '' })).status, 409)
  assert.equal((await patch({ thought: '无效版本', expectedUpdatedAt: null })).status, 400)
  const expectedUpdatedAt = list.body.data[0].updatedAt
  const edited = await patch({ thought: ' 新想法 ', expectedUpdatedAt, text: '不应修改', paraIndex: 23 })
  assert.equal(edited.status, 200)
  assert.match(edited.headers.get('cache-control')!, /private, no-store/)
  assert.equal(edited.body.data.text, '原文')
  assert.equal(edited.body.data.paraIndex, 0)
  assert.equal(edited.body.data.thought, '新想法')
  assert.ok(edited.body.data.bookTitle && edited.body.data.bookAuthor)
  assert.equal((await search(thought)).body.meta.total, 1)
  const stale = await patch({ thought: '旧想法', expectedUpdatedAt })
  assert.equal(stale.status, 409)
  assert.equal(stale.body.error.code, 'NOTE_CHANGED')
  assert.equal((await patch({ thought: '旧客户端修改' })).status, 200)
  for (const id of ids) assert.equal((await api(path + '/' + id, { method: 'DELETE', token })).status, 200)
  assert.equal((await search(thought)).body.meta.total, 0)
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

test('书库标签可组合包含和排除，排除任意命中项', async () => {
  const tags = await api('/api/v1/book-tags')
  assert.ok(tags.body.data.includes('古典仙侠'))
  const query = '/api/v1/books?tag=古典仙侠&tag=少年成长'
  const matched = await api(`${query}&excludeTag=孤岛,美食`)
  assert.ok(matched.body.data.some((book: { id: string }) => book.id === 'b1'))
  assert.ok(matched.body.data.every((book: { tags: string[] }) => book.tags.includes('古典仙侠') && book.tags.includes('少年成长')))
  const filtered = await api(`${query}&excludeTag=美食&excludeTag=慢热`)
  assert.ok(filtered.body.data.every((book: { tags: string[] }) => !book.tags.includes('慢热')))
  assert.equal((await api(`${query}&excludeTag=古典仙侠`)).body.meta.total, 0)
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
    body: { title: '测试书单', description: '联调创建', bookIds: ['b1', 'b2'], tags: ['测试'], recommendations: { b1: '  慢热群像  ' } },
  })
  assert.equal(list.status, 200, JSON.stringify(list.body))
  const listId = list.body.data.id
  assert.equal(list.body.data.books.length, 2)
  assert.deepEqual((await api(`/api/v1/booklists/${listId}`)).body.data.recommendations, { b1: '慢热群像' })
  const collections = await api('/api/v1/books/b1/booklists?pageSize=100')
  const position = collections.body.data.findIndex((item: { id: string }) => item.id === listId)
  assert.ok(position >= 0)
  const single = await api(`/api/v1/books/b1/booklists?pageSize=1&page=${position + 1}`)
  assert.equal(single.body.meta.total, collections.body.data.length)
  assert.equal(single.body.data[0].id, listId)
  assert.deepEqual(single.body.data[0].recommendations, { b1: '慢热群像' })
  const invalid = await api('/api/v1/booklists', {
    method: 'POST', token,
    body: { title: '回滚测试书单', bookIds: ['b1', 'b2'], recommendations: { b2: '长'.repeat(201) } },
  })
  assert.equal(invalid.status, 400)
  assert.equal((await api('/api/v1/booklists?q=回滚测试书单')).body.meta.total, 0)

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
  assert.equal((await change(input.password, 'a'.repeat(129))).body.error.code, 'INVALID_PASSWORD')
  assert.equal((await change(input.password, 'changed-password')).body.data.changed, true)
  assert.equal((await api('/api/v1/auth/me', { token: second })).status, 401)
  assert.equal((await api('/api/v1/auth/me', { token: reader.token })).status, 200)
  assert.equal((await api('/api/v1/auth/login', { method: 'POST', body: { login: 'sea_reader', password: input.password } })).status, 401)
  await login('新昵称', 'changed-password')
  assert.equal((await register({ ...input, name: '新昵称', handle: 'a'.repeat(40), password: 'p'.repeat(128) })).status, 200)
  assert.equal((await api('/api/v1/auth/login', { method: 'POST', body: { login: '新昵称', password: 'changed-password' } })).status, 401)
  await login('sea_reader', 'changed-password')
  assert.ok(handleError('1_reader'))
  assert.ok(handleError('sea-reader'))
  assert.ok(passwordError('a'.repeat(9)))
  assert.equal((await api('/api/v1/auth/invitations', { method: 'POST', token: reader.token })).status, 403)
})

test('贴吧资料：仅通过后按本人选择公开，审核备注保密且不改变角色', async () => {
  const mine = '/api/v1/me/tieba'
  const queue = '/api/v1/admin/tieba-applications'
  const details = { nickname: '私下填写的昵称' }
  const png = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#087654' } }).png().toBuffer()
  const proof = new File([new Uint8Array(png)], 'private.png', { type: 'image/png' })
  const profileUrl = 'https://tieba.baidu.com/home/main?id=tb.1.example'
  const read = async () => (await api('/api/v1/users/u_me')).body.data
  const visible = { badge: true, nickname: true, followedBars: false, profileUrl: true }
  const change = (id: string, visibility: unknown, session = token) => api(mine + '/visibility', {
    method: 'PATCH', token: session, body: { id, visibility },
  })
  const submit = (session: string, patch: Record<string, unknown> = {}) => {
    const form = new FormData()
    for (const [key, value] of Object.entries({ ...details, proof, ...patch })) {
      form.set(key, value instanceof File || typeof value === 'string' ? value : JSON.stringify(value))
    }
    return api(mine, { method: 'POST', token: session, body: form })
  }
  const screenshot = (id: string, session = adminToken) => api(`${queue}/${id}/proof`, { token: session })
  const decide = (id: string, action = 'approve', note = '') => api(`${queue}/${id}`, {
    method: 'PATCH', token: adminToken, body: { action, note },
  })
  assert.equal((await api(mine)).status, 401)
  assert.equal((await api(queue, { token })).status, 403)
  assert.equal((await submit(token, { nickname: ' ' })).status, 400)
  assert.equal((await api(mine, { method: 'POST', token, body: { ...details, followedBars: '手填' } })).body.error.code, 'PROOF_REQUIRED')
  assert.equal((await submit(token, { proof: new File(['fake'], 'bad.png', { type: 'image/png' }) })).status, 400)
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
  assert.equal(pending.followedBars, '')
  assert.equal(pending.hasProof, 1)
  assert.equal((await screenshot(first.id, '')).status, 401)
  assert.equal((await screenshot(first.id, token)).status, 403)
  const media = await screenshot(first.id)
  assert.match(media.headers.get('cache-control') ?? '', /no-store/)
  assert.match(media.body.data.image, /^data:image\/webp;base64,/)
  assert.doesNotMatch(JSON.stringify([first, pending, await read()]), /base64|private.png/)
  assert.equal((await decide(first.id, 'reject')).status, 400)
  assert.equal((await decide(first.id, 'reject', '请检查贴吧昵称')).body.data.status, 'rejected')
  assert.equal((await screenshot(first.id)).status, 404)
  assert.equal((await api(mine, { token })).body.data.note, '请检查贴吧昵称')
  assert.equal((await read()).tieba, undefined)
  const next = (await submit(token, { profileUrl: profileUrl + '&tracking=discard' })).body.data
  assert.equal(next.profileUrl, profileUrl)
  assert.equal((await change(first.id, visible)).status, 409)
  assert.equal((await decide(next.id, 'approve', '内部意见')).body.data.status, 'approved')
  assert.equal((await screenshot(next.id)).status, 404)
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

test('自定义横幅仅绑定本人上传，切回预设后不再展示', async () => {
  const form = new FormData()
  const png = await sharp({ create: { width: 400, height: 100, channels: 3, background: '#123456' } }).png().toBuffer()
  form.set('file', new File([new Uint8Array(png)], 'banner.png', { type: 'image/png' }))
  form.set('purpose', 'banner')
  const read = async () => (await api('/api/v1/users/u_me')).body.data
  const upload = await api('/api/v1/uploads', { method: 'POST', token, body: form })
  assert.equal(upload.status, 200)
  assert.equal(upload.body.data.mimeType, 'image/webp')
  assert.equal((await read()).profileBannerUrl, upload.body.data.url)
  await api('/api/v1/me/settings', { method: 'PUT', token, body: { ui: { profileBannerUrl: 'https://example.org/fake' } } })
  assert.equal((await read()).profileBannerUrl, upload.body.data.url)
  await api('/api/v1/me/settings', { method: 'PUT', token, body: { ui: { profileBanner: 'books' } } })
  assert.equal((await read()).profileBanner, 'books')
  assert.equal((await read()).profileBannerUrl, undefined)
})

test('作者认证：公开注册、退回重申、管理员审批、通知和原会话授权', async () => {
  const reg = await api('/api/v1/auth/register', {
    method: 'POST', body: { name: '试投稿读者', password: 'test-password', role: 'admin', duties: ['operations'] },
  })
  assert.equal(reg.status, 200, reg.body.error?.code)
  assert.deepEqual(reg.body.data.user.duties, [])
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

  const draftUrl = `/api/v1/creator/drafts/${bookId}`
  const revision = { title: '修订', content: '另一设备的草稿', baseVersion: draft.body.data.updatedAt }
  const saved = await api(draftUrl, { method: 'PUT', token, body: revision })
  assert.equal(saved.status, 200)
  assert.notEqual(saved.body.data.updatedAt, revision.baseVersion)
  const draftReplay = await api(draftUrl, { method: 'PUT', token, body: revision })
  assert.equal(draftReplay.body.data.updatedAt, saved.body.data.updatedAt)
  const stale = await api(draftUrl, { method: 'PUT', token, body: { ...revision, content: '不能覆盖' } })
  assert.equal(stale.status, 409)
  assert.equal(stale.body.error.code, 'DRAFT_CONFLICT')
  const versions = await api(`${draftUrl}/versions`, { token })
  assert.equal(versions.body.data.length, 1)
  const old = await api(`${draftUrl}/versions/${versions.body.data[0].id}`, { token })
  assert.equal(old.body.data.content, '草稿正文')
  const restored = await api(draftUrl, { method: 'PUT', token, body: { ...old.body.data, baseVersion: saved.body.data.updatedAt } })
  assert.equal(restored.status, 200)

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
  assert.equal((await api(draftUrl, { method: 'PUT', token, body: revision })).status, 409)

  const stats = await api('/api/v1/creator/stats', { token })
  assert.ok(stats.body.data.books >= 1)
})

test('漫画：画页归属、顺序、幂等发布、按页续读和删除统计', async () => {
  const author = await login('qingya', 'demo1234')
  const created = await api('/api/v1/books', { method: 'POST', token: author, body: {
    title: '画页联调', category: '科幻', format: 'comic', synopsis: '这是一段用于联调的漫画简介，长度应该超过二十个字，确保通过校验。',
  } })
  assert.equal(created.body.data.format, 'comic')
  const bookId = created.body.data.id
  const bookPath = `/api/v1/books/${bookId}`
  const directory = `${bookPath}/chapters`
  async function upload(owner: string, width: number) {
    const image = await sharp({ create: { width, height: 90, channels: 3, background: 'navy' } }).png().toBuffer()
    return api('/api/v1/creator/comic-pages', { method: 'POST', token: owner, body: { mimeType: 'image/png', data: image.toString('base64') } })
  }
  assert.equal((await upload(token, 40)).status, 403)
  const other = (await upload(adminToken, 60)).body.data.url
  const pages = [(await upload(author, 80)).body.data.url, (await upload(author, 70)).body.data.url]
  const picture = (owner?: string) => fetch(base + pages[0], { headers: owner ? { authorization: 'Bearer ' + owner } : {} })
  assert.equal((await picture()).status, 404)
  assert.equal((await picture(token)).status, 404)
  const preview = await picture(author)
  assert.equal(preview.status, 200)
  assert.match(preview.headers.get('cache-control') ?? '', /no-store/)
  assert.equal(preview.headers.get('content-type'), 'image/webp')
  for (let width = 10; width <= 20; width++) assert.equal((await upload(author, width)).status, 200)
  const publish = (order: string[], content = '') => api(directory, { method: 'POST', token: author,
    body: { title: '第一话', requestId: 'comic-publish-1', pages: order, content } })
  for (const invalid of [[], [other], ['https://example.org/page.png'], Array(101).fill(pages[0])]) {
    assert.equal((await publish(invalid)).status, 400)
  }
  assert.equal((await publish(pages, '文字正文')).status, 400)
  const published = await publish(pages)
  assert.equal(published.status, 200, JSON.stringify(published.body))
  const chapterId = published.body.data.chapter.id
  const replay = (await publish(pages)).body.data.chapter
  assert.equal(replay.id, chapterId)
  assert.equal(replay.pageCount, 2)
  assert.equal((await publish([...pages].reverse())).status, 409)
  const list = (await api(directory)).body.data
  assert.equal(list.length, 1)
  assert.equal(list[0].pageCount, 2)
  assert.equal((await api(bookPath)).body.data.book.pageCount, 2)
  const chapterPath = `/api/v1/chapters/${chapterId}`
  const { chapter, book } = (await api(chapterPath)).body.data
  assert.equal(book.format, 'comic')
  assert.equal(chapter.wordCount, 0)
  const savePage = (index: number) => api('/api/v1/me/bookmarks', { method: 'POST', token,
    body: { bookId, chapterId, position: { kind: 'comic', index, offset: 0, version: chapter.version } } })
  const firstPage = (await savePage(0)).body.data
  const secondPage = (await savePage(1)).body.data
  assert.equal(secondPage.excerpt, '第 2 页')
  assert.equal((await savePage(2)).status, 400)
  const marks = () => api(`/api/v1/me/bookmarks?bookId=${bookId}&chapterId=${chapterId}&pageSize=1`, { token })
  assert.equal((await marks()).body.meta.hasMore, true)
  await api(`/api/v1/me/bookmarks/${firstPage.id}`, { token, method: 'DELETE' })
  assert.equal((await marks()).body.data[0].id, secondPage.id)
  assert.equal((await marks()).body.meta.total, 1)
  assert.equal((await picture()).status, 200)
  assert.deepEqual(chapter.illustrations.map((image: { url: string; width: number; anchor: number }) => [image.url, image.width, image.anchor]), [[pages[0], 80, 0], [pages[1], 70, 1]])
  const progress = `/api/v1/me/progress/${bookId}`
  assert.equal((await api(progress, { method: 'PUT', token, body: { chapterId, paraIndex: 1, paraOffset: 0, percent: 100 } })).status, 200)
  assert.equal((await api(progress, { token })).body.data.progress.paraIndex, 1)
  await api(`${chapterPath}/view`, { method: 'POST', token })
  const summaries = (await api('/api/v1/me/library/books', { token })).body.data
  assert.equal(summaries.find((summary: { id: string }) => summary.id === bookId).format, 'comic')
  assert.equal((await api(chapterPath, { method: 'PATCH', token: author, body: { content: '改写', baseVersion: chapter.version } })).status, 400)
  assert.equal((await api(chapterPath, { method: 'DELETE', token: author })).status, 200)
  assert.equal((await picture()).status, 404)
  assert.equal((await api(bookPath)).body.data.book.pageCount, 0)
  await api(bookPath, { method: 'DELETE', token: author })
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

test('通知检索与批量操作共用本人、关键词、未读、分类和跨页快照范围', async () => {
  const owner = await login('cat4am', env.DEMO_PASSWORD)
  const inbox = '/api/v1/notifications/inbox'
  const search = (q: unknown, suffix = '', session = owner) =>
    api(inbox + '/search' + suffix, { token: session, method: 'POST', body: { q } })
  const send = async (title: string, content: string, session = owner) => {
    const res = await api('/api/v1/notifications/test', { token: session, method: 'POST', body: { title, content } })
    assert.equal(res.status, 200)
    return res.body.data.id as string
  }
  const batch = (body: object) => api('/api/v1/notifications/batch', { token: owner, method: 'POST', body })
  assert.equal((await search('通知', '', '')).status, 401)
  assert.equal((await api(inbox + '/search', { token: owner, method: 'POST' })).status, 415)
  for (const q of [null, 123, {}, ['通知'], undefined, '\0', '字'.repeat(101)]) {
    assert.equal((await search(q, '?q=ignored')).body.error.code, 'INVALID_NOTICE_QUERY')
  }
  assert.equal((await search(' ' + '字'.repeat(100) + ' ')).status, 200)

  const q = '会合%_sea'
  const outsider = await send(q, '其他账号', adminToken)
  const unrelated = await send('会合ABsea', '不应命中')
  const matches = []
  for (let i = 0; i < 25; i++) {
    matches.push(await send(i % 2 ? '普通标题' : q, i % 2 ? '正文含' + q : '普通正文'))
  }
  const first = await search('  会合%_SEA  ', '?type=service&unread=1')
  assert.equal(first.status, 200)
  assert.match(first.headers.get('cache-control')!, /private, no-store/)
  const { total, items, through, unreadVersion, counts } = first.body.data
  assert.equal(total, 25)
  assert.equal(items.length, 20)
  assert.ok(counts.all > total)
  assert.equal((await search(q, '?type=interaction')).body.data.total, 0)
  assert.deepEqual((await search('  ')).body.data, (await api(inbox, { token: owner })).body.data)

  const fresh = await send(q, '跨页全选后到达')
  const second = await search(q, `?type=service&unread=1&page=2&through=${through}`)
  assert.equal(second.body.data.total, 25)
  const ids = (rows: { id: string }[]) => rows.map(row => row.id)
  assert.deepEqual(ids([...items, ...second.body.data.items]).sort(), [...matches].sort())
  const excluded = second.body.data.items[0].id
  const selection = { type: 'service', unread: true, through, unreadVersion, except: [excluded] }
  for (const bad of [undefined, null, ' ', {}, '\0', '字'.repeat(101)]) {
    assert.equal((await batch({ action: 'delete', search: { q: bad, selection } })).status, 400)
    assert.equal((await batch({ action: 'delete', search: { q: bad, ids: [unrelated] } })).status, 400)
  }
  // 拒绝混合两种范围的请求。检索批次不能给老服务端留下可以执行的顶层选择。
  assert.equal((await batch({ action: 'delete', selection, q })).status, 400)
  assert.equal((await batch({ action: 'delete', selection: { ...selection, q } })).status, 400)
  assert.equal((await batch({ action: 'delete', selection, search: { q, selection } })).status, 400)
  assert.equal((await batch({ action: 'delete', ids: [unrelated], search: { q, selection } })).status, 400)
  assert.equal((await batch({ action: 'delete', search: { q, ids: [unrelated], selection } })).status, 400)
  assert.equal((await batch({ action: 'read', search: { q, selection } })).body.data.changed, 24)
  assert.deepEqual(ids((await search(q, '?unread=1')).body.data.items).sort(), [excluded, fresh].sort())
  assert.equal((await batch({ action: 'unread', search: { q, ids: [matches[24]] } })).body.data.changed, 1)
  const missingVersion = { ...selection, unreadVersion: undefined }
  assert.equal((await batch({ action: 'delete', search: { q, selection: missingVersion } })).status, 400)
  assert.equal((await batch({ action: 'delete', search: { q, selection } })).body.error.code, 'NOTICE_SELECTION_CHANGED')
  assert.deepEqual(ids((await search(q, '?unread=1')).body.data.items).sort(), [excluded, fresh, matches[24]].sort())
  assert.equal((await batch({ action: 'delete', search: { q, selection: { ...selection, unread: false } } })).body.data.changed, 24)
  assert.deepEqual(ids((await search(q)).body.data.items).sort(), [excluded, fresh].sort())
  assert.equal((await batch({ action: 'delete', search: { q, ids: [outsider, unrelated] } })).body.data.changed, 0)
  assert.deepEqual(ids((await search('会合ABsea', '?unread=1')).body.data.items), [unrelated])
  assert.deepEqual(ids((await search(q, '?unread=1', adminToken)).body.data.items), [outsider])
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
  await checkCommentMedia(accepted.body.data.url)
  const image = await fetch(`${base}${accepted.body.data.url}`)
  assert.equal(image.headers.get('content-type'), 'image/webp')
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff')
  assert.match(image.headers.get('cache-control') ?? '', /public, max-age=31536000, immutable/)
  const assetEtag = image.headers.get('etag')
  const assetModified = image.headers.get('last-modified')
  assert.ok(assetEtag)
  assert.ok(assetModified)
  assert.equal((await sharp(Buffer.from(await image.arrayBuffer())).metadata()).format, 'webp')
  const byEtag = await fetch(`${base}${accepted.body.data.url}`, { headers: { 'if-none-match': `W/${assetEtag}` } })
  assert.equal(byEtag.status, 304)
  assert.equal((await byEtag.arrayBuffer()).byteLength, 0)
  const byDate = await fetch(`${base}${accepted.body.data.url}`, { headers: { 'if-modified-since': assetModified } })
  assert.equal(byDate.status, 304)
  const head = await fetch(`${base}${accepted.body.data.url}`, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.ok(Number(head.headers.get('content-length')) > 0)
  assert.equal((await head.arrayBuffer()).byteLength, 0)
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
  assert.equal(typeof jsonMetrics.body.data.cache.groups.home.hitRate, 'number')
  assert.equal(typeof jsonMetrics.body.data.cache.groups.rankings.hitRate, 'number')
  assert.equal(typeof jsonMetrics.body.data.cache.groups.chapter.hitRate, 'number')
  assert.ok(Object.keys(jsonMetrics.body.data.cache.groups.home.invalidationReasons).length > 0)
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
  assert.equal(privateMeta.status, 200)
  assert.match(privateMeta.body.robots, /noindex/)

  const og = await api('/og/book/b1.svg')
  assert.equal(og.status, 200)
  assert.match(String(og.headers.get('content-type') ?? ''), /image\/svg\+xml/)
  assert.match(String(og.body), /<svg/)
})
