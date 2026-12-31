import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  async function write(method, path, data) {
    const response = await context.request.fetch('/api/v1/' + path, {
      method, data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
    })
    assert.equal(response.status(), 200, path)
  }
  const suffix = randomUUID().slice(0, 8)
  await write('POST', 'auth/register', { handle: 'sf_' + suffix, name: '收藏测试' + suffix, password: randomUUID() })
  const books = ['b1', 'b9', 'b14', 'b17', 'b18', 'b2', 'b20', 'b24', 'b28']
  for (const id of books) {
    await write('POST', 'me/shelf/' + id)
    await write('PATCH', 'me/shelf/' + id, {
      groupName: id === 'b17' ? '周末' : '晚读', readingState: id === 'b18' ? 'finished' : 'reading',
    })
    if (id === 'b1' || id === 'b9') await write('PATCH', 'me/shelf/' + id + '?pinned=true')
    // b28 只保存续读位置，b24 打开全部 20 章，其余仅打开第一章。
    if (id === 'b28') await write('PUT', 'me/progress/b28', { chapterId: 'b28-c190', percent: 100 })
    else for (let i = 1; i <= (id === 'b24' ? 20 : 1); i++) await write('POST', `chapters/${id}-c${i}/view`)
  }

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const filters = page.getByRole('search', { name: '搜索我的收藏' })
  const input = filters.getByRole('searchbox')
  const button = name => filters.getByRole('button', { name, exact: true })
  const select = name => filters.getByRole('combobox', { name })
  const grid = page.locator('[data-cover-area="shelf"]')
  const card = id => grid.locator('[data-book-card]').filter({ has: page.locator(`[data-book-id="${id}"]`) })
  const ids = () => grid.locator('[data-book-id]').evaluateAll(nodes => nodes.map(node => node.dataset.bookId))
  const empty = page.getByRole('status').filter({ hasText: '没有匹配的收藏' })
  const library = url => url.origin === base && url.pathname === '/api/v1/me/library'
  const [summary] = await Promise.all([page.waitForResponse(res => library(new URL(res.url()))), page.goto('/shelf')])
  const { data: { shelf } } = await summary.json()
  const initial = shelf.map(item => item.bookId)
  assert.deepEqual(initial.slice(0, 2), ['b9', 'b1'])
  assert.equal(initial.length, books.length)
  const progressOnly = shelf.find(item => item.bookId === 'b28')
  assert.equal(progressOnly.unread, undefined)
  assert.equal(progressOnly.revised, undefined)
  await card('b24').getByText(/已追平/).waitFor()
  assert.match(await card('b28').innerText(), /100%/)
  assert.doesNotMatch(await card('b28').innerText(), /已追平|未读|修订/)
  assert.deepEqual(await ids(), initial)

  // 仅模拟当前页面一次摘要中的修订标记，不改写共享样例章节。真实版本变化由 library.test.ts 覆盖。
  await page.route(library, async route => {
    const response = await route.fetch({ maxRedirects: 0 })
    const json = await response.json()
    for (const item of json.data.shelf) {
      if (item.revised === 0 && item.bookId !== 'b20') {
        item.revised = 1
        item.revisedChapterId = item.bookId + '-c1'
      }
    }
    await route.fulfill({ response, json })
  }, { times: 1 })
  await page.reload()
  await card('b1').getByRole('link', { name: '1 章修订' }).waitFor()
  const requests = []
  page.on('request', req => {
    const { pathname } = new URL(req.url())
    if (pathname.startsWith('/api/v1/me/library') || pathname.startsWith('/api/v1/me/shelf')) requests.push(pathname)
  })
  const without = (...excluded) => initial.filter(id => !excluded.includes(id))
  await button('有未读').press('Space')
  assert.deepEqual(await ids(), without('b24', 'b28'))
  await button('有修订').click()
  assert.deepEqual(await ids(), without('b20', 'b24', 'b28'))
  await button('有未读').click()
  assert.deepEqual(await ids(), without('b20', 'b28'))
  await button('有未读').click()
  await select('收藏分组').selectOption('晚读')
  assert.deepEqual(await ids(), without('b17', 'b20', 'b24', 'b28'))
  await select('作品标签').selectOption('群像')
  assert.deepEqual(await ids(), ['b9', 'b1', 'b18', 'b14'])
  await select('阅读状态').selectOption('reading')
  assert.deepEqual(await ids(), ['b9', 'b1', 'b14'])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const snapshot = await filters.ariaSnapshot()
  assert.match(snapshot, /button "有未读" \[pressed\]/)
  assert.match(snapshot, /button "有修订" \[pressed\]/)
  await input.fill('不存在的书名 %_')
  await empty.waitFor()
  assert.match(await empty.innerText(), /逐章阅读记录/)
  assert.deepEqual(await ids(), [])
  assert.equal(page.url(), base + '/shelf')
  await button('重置').press('Enter')
  assert.ok(await input.evaluate(el => document.activeElement === el))
  assert.equal(await input.inputValue(), '')
  for (const name of ['收藏分组', '作品标签', '阅读状态']) assert.equal(await select(name).inputValue(), '')
  for (const name of ['有未读', '有修订']) assert.equal(await button(name).getAttribute('aria-pressed'), 'false')
  assert.deepEqual(await ids(), initial)
  assert.deepEqual(requests, [])

  await page.getByRole('tab', { name: '历史', exact: true }).click()
  await page.getByRole('button', { name: '清空阅读历史' }).click()
  await page.getByRole('button', { name: '确认清空' }).click()
  await page.getByText('还没有阅读记录', { exact: true }).waitFor()
  await page.getByRole('tab', { name: '收藏', exact: true }).click()
  await filters.waitFor()
  assert.deepEqual(await ids(), initial)
  assert.doesNotMatch(await grid.innerText(), /已追平|\d+ 未读|章修订/)
  for (const name of ['有未读', '有修订']) {
    await button(name).click()
    await empty.waitFor()
    assert.deepEqual(await ids(), [])
    await button('重置').click()
  }
  assert.deepEqual(errors, [])
  console.log('书架未读、修订、组合筛选、置顶顺序、窄屏键盘重置和清空历史通过')
} finally {
  await browser.close()
}
