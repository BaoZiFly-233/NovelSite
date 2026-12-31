import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

async function post(request, path, data) {
  const response = await request.post('/api/v1/' + path, {
    data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
  })
  assert.equal(response.status(), 200, path)
}

async function register(request) {
  const suffix = randomUUID().slice(0, 8)
  const account = { handle: 'hist_' + suffix, name: '历史测试' + suffix, password: randomUUID() }
  await post(request, 'auth/register', account)
  return account
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const { request } = context
  await register(request)
  const visit = i => post(request, `chapters/b${i}-c1/view`)
  const errors = []
  context.on('page', tab => tab.on('pageerror', error => errors.push(error.message)))
  const page = await context.newPage()
  const list = page.getByRole('region', { name: '我的阅读历史' })
  const rows = list.locator('[data-book-card]')
  const input = list.getByRole('searchbox', { name: '搜索阅读历史' })
  const button = name => list.getByRole('button', { name, exact: true })
  const text = name => list.getByText(name, { exact: true }).waitFor()
  const history = '/api/v1/me/history'
  const searchPath = history + '/search'
  const queries = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.startsWith(history)) queries.push([...url.searchParams.keys()])
  })
  const search = async q => {
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === searchPath && res.request().postDataJSON().q === q),
      input.fill(q),
    ])
    assert.equal(response.status(), 200)
    const { data, meta } = await response.json()
    assert.equal(meta.page, 1)
    await text(`找到 ${meta.total} 条记录`)
    assert.equal(await rows.count(), data.length)
    return meta.total
  }
  await page.goto('/history')
  await text('暂无阅读记录')
  for (let i = 1; i <= 31; i++) {
    await visit(i)
    if (i < 29) continue
    await page.reload()
    await text(`共 ${i} 条记录`)
    assert.equal(await rows.count(), Math.min(i, 30))
    assert.equal(await button('下一页').count(), Number(i > 30))
  }
  await button('下一页').click()
  await text('第 2 / 2 页')
  assert.equal(await rows.count(), 1)
  assert.equal(await button('下一页').count(), 0)
  assert.ok(await list.getByRole('status').evaluate(el => document.activeElement === el))
  const first = rows.locator('a[href="/read/b1/b1-c1"]')
  const [title, author, chapter] = await first.locator('p, span').allTextContents()
  assert.equal(await search(title), 1)
  assert.equal(await first.count(), 1)
  await search(author)
  assert.equal(await first.count(), 1)
  await search(chapter)
  assert.equal(await first.count(), 1)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  assert.equal(await search('第一章'), 31)
  await button('下一页').click()
  await text('第 2 / 2 页')
  assert.equal(await first.count(), 1)
  assert.equal(await input.inputValue(), '第一章')
  await button('上一页').click()
  await text('第 1 / 2 页')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await search('从未出现过的书名%_'), 0)
  await text('没有匹配的阅读记录')
  await button('清空搜索').click()
  await text('共 31 条记录')
  assert.ok(await input.evaluate(el => document.activeElement === el))

  const isSearch = url => url.pathname === searchPath
  await page.route(isSearch, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await input.fill(title)
  await text('阅读历史加载失败')
  await button('重试').click()
  await text('找到 1 条记录')
  await first.waitFor()

  async function holdRequest(tab, path, trigger) {
    const matches = url => url.origin === base && url.pathname === path
    const pending = Promise.withResolvers()
    await tab.route(matches, route => pending.resolve(route), { times: 1 })
    await Promise.all([tab.waitForRequest(req => matches(new URL(req.url()))), trigger()])
    return pending.promise
  }

  // 暂扣真实响应，直到后一次搜索或跨标签清空完成。
  async function holdSearch(q) {
    const route = await holdRequest(page, searchPath, () => input.fill(q))
    assert.equal(route.request().postDataJSON().q, q)
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    return async () => {
      await route.fulfill({ response })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }
  }
  const releaseFirst = await holdSearch('第一章')
  await search(title)
  await releaseFirst()
  assert.equal(await rows.count(), 1)
  await first.waitFor()

  // 未读数取自实际阅读记录，只在本页首次摘要中补一个修订标记。
  await post(request, 'me/shelf/b1')
  const shelf = await context.newPage()
  const summary = await holdRequest(shelf, '/api/v1/me/library', () => shelf.goto('/shelf'))
  const response = await summary.fetch({ maxRedirects: 0 })
  assert.equal(response.status(), 200)
  const json = await response.json()
  const item = json.data.shelf.find(entry => entry.bookId === 'b1')
  assert.ok(item?.unread > 0)
  Object.assign(item, { revised: 1, revisedChapterId: 'b1-c1' })
  await summary.fulfill({ response, json })
  const card = shelf.locator('[data-cover-area="shelf"] [data-book-card]').filter({ has: shelf.locator('[data-book-id="b1"]') })
  const pin = card.getByRole('button', { name: '置顶', exact: true })
  const unpin = card.getByRole('button', { name: '取消置顶', exact: true })
  await card.getByRole('link', { name: '1 章修订' }).waitFor()
  assert.match(await card.innerText(), /\d+ 未读/)

  const home = await context.newPage()
  await home.goto('/')
  const resumeLink = home.locator('[aria-label="我的阅读"] a[href^="/read/"]')
  await resumeLink.waitFor()

  // 详情页已有收藏的初始化响应必须晚于该页收到清空通知。
  const detail = await context.newPage()
  const bootstrap = await holdRequest(detail, '/api/v1/me/bootstrap', () => detail.goto('/book/b1'))
  const initial = await bootstrap.fetch({ maxRedirects: 0 })
  assert.equal(initial.status(), 200)
  assert.ok((await initial.json()).data.shelf.some(entry => entry.bookId === 'b1'))
  await detail.evaluate(() => {
    const channel = new BroadcastChannel('novelsite:sync:v1')
    channel.onmessage = ({ data }) => {
      if (data.type !== 'history-cleared') return
      window.historyCleared = true
      channel.close()
    }
  })

  const reader = await context.newPage()
  // 进度恢复可以晚于清空，但已打开的正文必须在清空前登记，且恢复不重复登记。
  const slowProgress = Promise.withResolvers()
  const resumeProgress = Promise.withResolvers()
  await reader.route(base + '/api/v1/me/progress/b32', async route => {
    slowProgress.resolve(route.request())
    await resumeProgress.promise
    await route.continue()
  })
  let views = 0
  reader.on('request', req => {
    if (req.url() === base + '/api/v1/chapters/b32-c1/view') views++
  })
  const view = await holdRequest(reader, '/api/v1/chapters/b32-c1/view', () => reader.goto('/read/b32/b32-c1'))
  assert.equal(view.request().method(), 'POST')
  const progress = await slowProgress.promise
  assert.equal(progress.method(), 'GET')
  const pendingPin = await holdRequest(shelf, '/api/v1/me/shelf/b1', () => pin.click())
  assert.equal(pendingPin.request().method(), 'PATCH')
  assert.equal(new URL(pendingPin.request().url()).searchParams.get('pinned'), 'true')
  await unpin.waitFor()
  await shelf.getByRole('tab', { name: '历史', exact: true }).click()
  const releaseClear = await holdSearch('第一章')
  await shelf.getByRole('button', { name: '清空阅读历史' }).click()
  await shelf.getByRole('button', { name: '确认清空' }).click()
  // 第 32 本尚未写入。清空排队后立即放行阅读，不能等 DELETE 返回再放行。
  const waitForHistoryQueue = () => shelf.waitForFunction(async () => {
    const { held, pending } = await navigator.locks.query()
    return [held, pending].every(locks => locks.some(lock => lock.name === 'novelsite:reading-history'))
  })
  await waitForHistoryQueue()
  const [viewed, cleared] = await Promise.all([
    reader.waitForResponse(res => res.request() === view.request()),
    shelf.waitForResponse(res => res.url() === base + history && res.request().method() === 'DELETE'),
    view.continue(),
  ])
  assert.equal(viewed.status(), 200)
  assert.equal(cleared.status(), 200)
  assert.equal((await cleared.json()).data.deleted, 32)
  await Promise.all([
    reader.waitForResponse(res => res.request() === progress),
    resumeProgress.resolve(),
  ])
  await reader.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(views, 1)
  const remaining = await request.get(history, { maxRedirects: 0 })
  assert.equal(remaining.status(), 200)
  const { data, meta } = await remaining.json()
  assert.equal(meta.total, 0)
  assert.deepEqual(data, [])
  await text('暂无阅读记录')
  await home.getByText('查看阅读历史', { exact: true }).waitFor()
  await releaseClear()
  assert.equal(await resumeLink.count(), 0)
  assert.equal(await input.inputValue(), '')
  assert.equal(await rows.count(), 0)
  await detail.waitForFunction(() => window.historyCleared)
  await bootstrap.fulfill({ response: initial })
  await detail.getByRole('button', { name: '已在书架', exact: true }).waitFor()

  // 先确认清空已移除标记，再触发置顶回滚，确保回滚只恢复置顶状态。
  await shelf.getByRole('tab', { name: '收藏', exact: true }).click()
  await unpin.waitFor()
  assert.ok(await unpin.isDisabled())
  const readingMarks = /已追平|\d+ 未读|章修订/
  assert.doesNotMatch(await card.innerText(), readingMarks)
  await pendingPin.fulfill({ status: 503, json: {} })
  await pin.waitFor()
  assert.ok(await pin.isEnabled())
  assert.doesNotMatch(await card.innerText(), readingMarks)
  await Promise.all([home.close(), detail.close(), reader.close()])

  // 反向顺序：先确认清空，再打开的章节要在锁释放后正常写入。
  await visit(2)
  await shelf.reload()
  await shelf.getByRole('tab', { name: '历史', exact: true }).click()
  await shelf.getByRole('button', { name: '清空阅读历史' }).click()
  const clearing = await holdRequest(shelf, history, () => shelf.getByRole('button', { name: '确认清空' }).click())
  assert.equal(clearing.request().method(), 'DELETE')
  const nextReader = await context.newPage()
  await nextReader.goto('/read/b1/b1-c1')
  await waitForHistoryQueue()
  const [newView, deleted] = await Promise.all([
    nextReader.waitForResponse(res => res.url() === base + '/api/v1/chapters/b1-c1/view'),
    shelf.waitForResponse(res => res.request() === clearing.request()),
    clearing.continue(),
  ])
  assert.equal(deleted.status(), 200)
  assert.equal((await deleted.json()).data.deleted, 1)
  assert.equal(newView.status(), 200)
  const afterClear = await request.get(history, { maxRedirects: 0 })
  assert.deepEqual((await afterClear.json()).data.map(item => item.chapterId), ['b1-c1'])
  await nextReader.close()

  const other = await browser.newContext({ baseURL: base })
  const account = await register(other.request)
  await post(other.request, 'chapters/b32-c1/view')
  await other.close()
  await page.reload()
  await text('共 1 条记录')
  const releaseLogout = await holdSearch(title)
  await shelf.locator('[aria-label="账号菜单"]').first().click()
  await shelf.getByRole('menuitem', { name: '退出登录' }).click()
  await list.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: '登录后查看' }).click()
  await page.locator('#login-name').fill(account.handle)
  await page.locator('#login-password').fill(account.password)
  await page.locator('#login-password').press('Enter')
  await text('共 1 条记录')
  await releaseLogout()
  await rows.locator('a[href="/read/b32/b32-c1"]').waitFor()
  assert.equal(await input.inputValue(), '')
  assert.equal(await first.count(), 0)
  for (const keys of queries) assert.deepEqual(keys.sort(), ['page', 'pageSize'])
  assert.equal(new URL(page.url()).search, '')
  assert.deepEqual(errors, [])
  console.log('阅读历史翻页、三类检索、窄屏、请求乱序、重试、跨标签清空、阅读写入顺序、收藏初始化、置顶回滚及切换账号通过')
} finally {
  await browser.close()
}
