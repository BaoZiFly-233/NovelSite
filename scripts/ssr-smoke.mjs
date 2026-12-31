/**
 * SSR 冒烟测试：启动构建产物，检查真实 HTML 是否包含正文与 meta。
 * 用法：pnpm build && pnpm test:ssr
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const root = path.resolve(import.meta.dirname, '..')
const port = 4100 + Math.floor(Math.random() * 500)
const base = `http://127.0.0.1:${port}`
const apiPort = port + 1000
const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-ssr-'))
let failure = ''
const requestIds = []
const requestPaths = []
const proxy = createServer((incoming, outgoing) => {
  requestIds.push(incoming.headers['x-request-id'])
  requestPaths.push(incoming.url)
  if (failure === 'timeout') return
  if (failure === 'invalid-json') {
    outgoing.writeHead(200, { 'content-type': 'application/json' })
    outgoing.end('{')
    return
  }
  if (failure === 'all' || (failure === 'reviews' && incoming.url.includes('/reviews'))) {
    outgoing.writeHead(500, { 'content-type': 'application/json' })
    outgoing.end(JSON.stringify({ error: { message: 'test outage' } }))
    return
  }
  const upstream = request({ hostname: '127.0.0.1', port: apiPort, path: incoming.url, headers: incoming.headers }, (response) => {
    outgoing.writeHead(response.statusCode, response.headers)
    response.pipe(outgoing)
  })
  upstream.on('error', () => { outgoing.writeHead(502); outgoing.end() })
  incoming.pipe(upstream)
})
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
const apiUrl = `http://127.0.0.1:${proxy.address().port}`
const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1', API_URL: apiUrl, ANON_CACHE_SECRET: 'ssr-smoke-anon-cache-secret' }
const log = []
const api = spawn(process.execPath, ['--import', './server/seed-loader.mjs', './server/src/index.ts'], {
  cwd: root,
  env: { ...process.env, NODE_ENV: 'test', PORT: String(apiPort), HOST: '127.0.0.1', DB_FILE: path.join(directory, 'test.db'), UPLOAD_DIR: path.join(directory, 'uploads'), AUTO_SEED: 'true', DISABLE_JOBS: 'true', SEED_COMMENT_SCOPE: 'first', RATE_LIMIT_MAX: '10000', RESEND_API_KEY: '', MAIL_FROM: '', EMAIL_VERIFICATION_REQUIRED: '' },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
api.stdout.on('data', (data) => log.push(data.toString()))
api.stderr.on('data', (data) => log.push(data.toString()))

const child = spawn(process.execPath, ['node_modules/@react-router/serve/bin.js', './build/server/index.js'], {
  cwd: root,
  env,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout.on('data', (d) => log.push(d.toString()))
child.stderr.on('data', (d) => log.push(d.toString()))

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${apiPort}/api/health`)
      if (res.ok && (await fetch(`${base}/settings`)).ok) return
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`SSR server timeout\n${log.join('').slice(-3000)}`)
}

async function checkError(pathname, status, dataRequest = false, message = status === 404 ? '暂时找不到这份内容' : '服务暂时不可用') {
  const res = await fetch(`${base}${pathname}`, { headers: { 'x-request-id': 'ssr-error-test' } })
  const html = await res.text()
  assert.equal(res.status, status, pathname)
  assert.ok(res.headers.get('cache-control')?.includes('no-store'), pathname)
  assert.ok(!html.includes('s-maxage=300'))
  if (!dataRequest) assert.ok(html.includes(message))
  console.log(`✓ ${pathname} ${status} no-store`)
}

async function stop(childProcess) {
  if (childProcess.exitCode !== null) return
  await new Promise((resolve) => {
    const timer = setTimeout(() => childProcess.kill('SIGKILL'), 1500)
    childProcess.once('exit', () => { clearTimeout(timer); resolve() })
    childProcess.kill('SIGTERM')
  })
}

async function check(pathname, mustContain, forbidden = []) {
  const res = await fetch(`${base}${pathname}`)
  const html = await res.text()
  if (res.status !== 200) throw new Error(`${pathname} -> ${res.status}`)
  if (['/history','/support?scope=inbox','/editor','/shelf'].includes(pathname)) {
    assert.match(res.headers.get('cache-control') ?? '', /private, no-store/, pathname)
  }
  const csp = res.headers.get('content-security-policy')
  assert.ok(csp?.includes("frame-ancestors 'none'") && csp.includes("'sha256-") && csp.includes("'nonce-"), pathname + ' CSP')
  assert.equal(res.headers.get('x-frame-options'), 'DENY')
  assert.ok(!/<script(?![^>]*nonce=)[^>]*>window\.__reactRouterContext\.streamController/.test(html), pathname + ' stream nonce')
  for (const text of forbidden) {
    if (html.includes(text)) throw new Error(`${pathname} unexpected: ${text}`)
  }
  for (const text of mustContain) {
    if (!html.includes(text)) throw new Error(`${pathname} missing: ${text}`)
  }
  if (html.includes('ReferenceError')) throw new Error(`${pathname} contains ReferenceError`)
  console.log(`✓ ${pathname} ${html.length} bytes`)
}

try {
  await waitForServer()
  requestIds.length = 0
  const traced = await fetch(base, { headers: { 'x-request-id': 'ssr-trace-test' } })
  assert.equal(traced.status, 200)
  const homepage = await traced.text()
  assert.deepEqual([...homepage.matchAll(/data-hero-layout="([^"]+)"/g)].map(match => match[1]), ['poster', 'cover', 'cover', 'text'])
  const sidebar = homepage.match(/<aside[^>]*aria-label="精选专题"[^>]*>(.*?)<\/aside>/s)?.[1] ?? ''
  const links = [...sidebar.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map(match => match[1])
  assert.equal(new Set(links).size, 2)
  const promotions = [...homepage.matchAll(/<a\s[^>]*data-promo-id="[^"]+"[^>]*>/g)].map(match => match[0].match(/href="([^"]+)"/)?.[1])
  assert.ok(links.includes('/community') && links.some(link => link.startsWith('https://tieba.baidu.com/')))
  for (const href of links) assert.ok(!promotions.includes(href), `推广重复：${href}`)
  assert.equal(requestIds.length, 1)
  assert.ok(requestIds.every((id) => id === 'ssr-trace-test'))
  assert.deepEqual(requestPaths, ['/api/v1/home'])
  await check('/', ['<title>', '有男不玩ML', '热门连载', '海风精选', 'breeze-coast', '默认封面', '主题书单', '站内消息'], ['原版首页', '/promote', '志愿者招募', '共建者名单'])
  await checkError('/promote', 404, false, '这一页，随海风飘远了')
  assert.equal((await fetch(base + '/spring', { redirect: 'manual' })).headers.get('location'), '/')
  await check('/settings', ['界面动效', '跟随系统', '站点主题', '主题色', '海蓝', '樱粉', '堇紫', '薄荷', '琥珀', '靛蓝', '绯红', '墨灰', '阅读'], ['请先登录', '保存资料', '海风团主题预设'])
  await check('/editor', ['编辑工作台', '请使用已获授权的账号登录'], ['给作者的意见', '内部备注'])
  const editor = await fetch(base + '/editor')
  assert.match(editor.headers.get('cache-control') ?? '', /private.*no-store/)
  await check('/creator/write/unknown', ['创作中心', '登录 / 注册'], ['插入插画', '存入当前章节'])
  assert.match((await fetch(base + '/creator/write/unknown')).headers.get('cache-control') ?? '', /private.*no-store/)
  await check('/shelf', ['把喜欢的故事放进书架', '去书库', '游客阅读进度仅保存在本机'])
  await check('/history', ['阅读历史', '登录后查看'], ['最近阅读 ·', '清空阅读历史', '搜索阅读历史', '我的阅读历史'])
  await check('/support?scope=inbox', ['帮助与反馈'], ['选择负责人', '客服收件箱', '处理队列'])
  await check('/standards', ['海风团作品公约', 'V1.3'])
  const login = await fetch(`http://127.0.0.1:${apiPort}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173', 'x-session-mode': 'cookie' }, body: JSON.stringify({ login: 'banzhan', password: 'demo1234' }) })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const session = (await login.json()).data
  assert.equal(session.token, undefined)
  const privatePage = await fetch(base + '/settings', { headers: { cookie } })
  assert.match(privatePage.headers.get('cache-control'), /private.*no-store/)
  assert.match(privatePage.headers.get('vary'), /Cookie/)
  const privateHtml = await privatePage.text()
  assert.ok(privateHtml.includes('aria-label="账号菜单"'))
  assert.ok(privateHtml.includes(session.user.name))
  assert.ok(!privateHtml.includes(decodeURIComponent(cookie.split('=')[1])))
  const privateData = await fetch(base + '/settings.data', { headers: { cookie } })
  assert.match(privateData.headers.get('cache-control'), /no-store/)
  const anonymousPage = await fetch(base + '/settings')
  assert.ok(!(await anonymousPage.text()).includes('aria-label="账号菜单"'))
  const pendingLogout = await fetch(base + '/settings', { headers: { cookie: cookie + '; novelsite-logout=' + session.sessionId } })
  assert.ok(!(await pendingLogout.text()).includes('aria-label="账号菜单"'))
  await check('/browse', ['<title>', '分类书库', 'breeze-coast', '默认封面', '/brand/default-cover.jpg', 'haifeng-wordmark', '在书库中搜索', '作品分类'], ['/brand/default-cover.svg'])
  // 匿名公共 .data：同一路径响应体与 ETag 稳定，带 If-None-Match 二次请求命中 304。
  const dataFirst = await fetch(`${base}/browse.data`)
  assert.equal(dataFirst.status, 200)
  assert.match(dataFirst.headers.get('cache-control') ?? '', /public/)
  const dataEtag = dataFirst.headers.get('etag')
  assert.ok(dataEtag, 'browse.data 缺少 ETag')
  const dataBody = await dataFirst.text()
  const dataSecond = await fetch(`${base}/browse.data`)
  assert.equal(dataSecond.status, 200)
  assert.equal(dataSecond.headers.get('etag'), dataEtag)
  assert.equal(await dataSecond.text(), dataBody)
  const dataCached = await fetch(`${base}/browse.data`, { headers: { 'if-none-match': dataEtag } })
  assert.equal(dataCached.status, 304)
  console.log('✓ 匿名 .data ETag 稳定且 304 复用')
  requestPaths.length = 0
  await check('/browse?format=comic', ['作品形式', '漫画'], ['data-book-id="b1"'])
  assert.equal(new URL(requestPaths[0], apiUrl).searchParams.get('format'), 'comic')
  requestPaths.length = 0
  await check('/browse?page=2', ['分类书库'])
  assert.equal(requestPaths.length, 1)
  assert.equal(new URL(requestPaths[0], apiUrl).searchParams.get('page'), '2')
  assert.equal(new URL(requestPaths[0], apiUrl).searchParams.get('pageSize'), '24')
  await check('/browse?tag=古典仙侠&excludeTag=慢热', ['分类书库', '古典仙侠', '慢热'], ['data-book-id="b1"'])
  requestPaths.length = 0
  await check('/book/b1', ['青崖白鹿', '书评', '段评精选', '搜索章节', '最新章节'], ['相关动态'])
  assert.equal(requestPaths.filter((pathname) => pathname.includes('/chapters')).length, 1)
  assert.ok(!requestPaths.some((pathname) => pathname.startsWith('/api/v1/users')))
  requestPaths.length = 0
  await check('/read/b1/b1-c1', ['第一章 山中一日', '纯净阅读', '本章阅读进度'], ['breeze-coast'])
  assert.deepEqual(requestPaths.filter(path => path.startsWith('/api/v1/')), ['/api/v1/chapters/b1-c1?track=false'])
  await check('/community', ['主题书单', '创建书单'], ['热门话题', '发布动态'])
  await check('/circle', ['同好广场', '作者交流', '完结评价'])
  await check('/support', ['帮助与反馈', '查看我的反馈', '提交网站问题', '简短标题', '附上截图', '登录后反馈', '站内页面路径', 'help@support.haifengtuan.com'])
  await check('/announcements', ['站内公告'])
  await check('/login', ['登录 / 注册', '账号申诉与帮助'])
  await check('/forgot-password', ['找回密码'])
  for (const [source, target] of [['/library', '/shelf'], ['/studio', '/creator'], ['/?serialState=completed&sort=newest', '/browse?sort=new&status=done']]) {
    const response = await fetch(base + source, { redirect: 'manual' })
    assert.equal(response.headers.get('location'), target)
  }
  await check('/community?tab=feed', ['主题书单'], ['热门话题', '发布动态'])
  const lists = await (await fetch(`${apiUrl}/api/v1/booklists?pageSize=1`)).json()
  const firstList = lists.data[0]
  await check(`/community?list=${firstList.id}`, [firstList.title, `id="list-${firstList.id}"`, '全部书单'])
  await checkError('/community?list=missing-list', 404)
  await check('/u/u_me', ['书评', '书单'], ['还没有发布动态'])
  await check('/search?q=青崖', ['作品', '书单', 'data-book-id="b1"', '青崖白鹿'], ['没有找到相关动态', '用户 / 动态'])
  await checkError('/book/missing-book', 404)
  await checkError('/read/wrong-book/b1-c1', 404)
  await checkError('/u/missing-user', 404)
  failure = 'reviews'
  const degraded = await fetch(`${base}/book/b1`)
  assert.equal(degraded.status, 200)
  assert.ok(degraded.headers.get('cache-control')?.includes('no-store'))
  assert.ok((await degraded.text()).includes('青崖白鹿'))
  failure = 'all'
  for (const pathname of ['/', '/browse', '/ranking', '/book/b1', '/read/b1/b1-c1', '/u/u_me', '/standards']) await checkError(pathname, 503)
  await checkError('/browse.data', 503, true)
  failure = 'invalid-json'
  await checkError('/', 503)
  failure = 'timeout'
  await checkError('/', 503)
  console.log('SSR smoke passed')
} finally {
  await stop(child)
  await stop(api)
  proxy.closeAllConnections()
  await new Promise((resolve) => proxy.close(resolve))
  rmSync(directory, { recursive: true, force: true })
}
