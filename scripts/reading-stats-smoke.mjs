import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
assert.equal(marker.status, 200)
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')

async function post(request, path, data) {
  const response = await request.post('/api/v1/' + path, {
    data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
  })
  assert.equal(response.status(), 200, path)
  return response
}

async function register(request) {
  const suffix = randomUUID().slice(0, 8)
  const account = { handle: 'stat_' + suffix, name: '统计测试' + suffix, password: randomUUID() }
  await post(request, 'auth/register', account)
  return account
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({
    baseURL: base, serviceWorkers: 'block', timezoneId: 'Pacific/Honolulu', viewport: { width: 1440, height: 900 },
  })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const { request } = context
  const anonymous = await request.get('/shelf', { maxRedirects: 0 })
  assert.equal(anonymous.status(), 200)
  assert.doesNotMatch(await anonymous.text(), /我的阅读时长|每日阅读时长|readingLog/)
  await register(request)
  const log = await post(request, 'me/reading-log', { minutes: 77 })
  const { data: { day } } = await log.json()

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const card = page.getByRole('region', { name: '我的阅读时长' })
  const button = name => card.getByRole('button', { name, exact: true })
  const week = button('近7天')
  const month = button('近30天')
  const slider = card.getByRole('slider', { name: '每日阅读时长' })
  const stats = url => url.origin === base && url.pathname === '/api/v1/me/reading-stats'
  const queries = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (stats(url)) queries.push(req.method() + url.search)
  })
  const checkDay = async (date, minutes) => {
    assert.equal(await slider.getAttribute('aria-valuetext'), `${date} 阅读 ${minutes} 分钟`)
  }
  const checkRange = async (days, total) => {
    await card.getByRole('status').filter({ hasText: `近${days}天共 ${total}` }).waitFor()
    assert.equal(await week.getAttribute('aria-pressed'), String(days === 7))
    assert.equal(await month.getAttribute('aria-pressed'), String(days === 30))
    assert.equal(await slider.getAttribute('max'), String(days - 1))
    assert.equal(page.url(), base + '/shelf')
  }
  const revisitShelf = async () => {
    await page.locator('.shelf-page header').getByRole('link', { name: '去书库', exact: true }).click()
    await page.waitForURL(base + '/browse')
    await card.waitFor({ state: 'detached' })
    await page.goBack()
    await page.waitForURL(base + '/shelf')
  }
  const initial = await page.goto('/shelf')
  assert.match(initial.headers()['cache-control'], /no-store/)
  assert.doesNotMatch(await initial.text(), /每日阅读时长|readingLog/)
  await checkRange(7, '1 小时 17 分')
  await checkDay(day, 77)
  assert.deepEqual(queries, [])
  const [response] = await Promise.all([
    page.waitForResponse(res => stats(new URL(res.url()))),
    month.press('Enter'),
  ])
  assert.equal(response.status(), 200)
  assert.match(response.headers()['cache-control'], /no-store/)
  const { data } = await response.json()
  assert.equal(data.days.length, 30)
  assert.equal(data.total, 77)
  await checkRange(30, '1 小时 17 分')
  await checkDay(day, 77)
  await slider.press('Home')
  await checkDay(data.days[0].date, 0)
  await slider.press('End')
  await checkDay(day, 77)
  assert.deepEqual(queries, ['GET?days=30'])

  await week.press('Space')
  await checkRange(7, '1 小时 17 分')
  await page.route(stats, route => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await month.click()
  await card.getByRole('alert').waitFor()
  assert.equal(await slider.count(), 0)
  await button('重试').press('Enter')
  await checkRange(30, '1 小时 17 分')
  assert.ok(await month.evaluate(element => document.activeElement === element))

  const library = url => url.origin === base && url.pathname === '/api/v1/me/library'
  const mockSummary = days => page.route(library, async route => {
    const response = await route.fetch({ maxRedirects: 0 })
    const json = await response.json()
    json.data.readingLog = Object.fromEntries(days.slice(-7).reverse().map(item => [item.date, item.minutes]))
    await route.fulfill({ response, json })
  }, { times: 1 })

  // 12/31 打开书架，跨年后才请求月统计。12/25 的 12 分钟应移出近七天。
  const yearDays = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 11, index + 3)).toISOString().slice(0, 10)
    return { date, minutes: ({ '2026-12-25': 12, '2026-12-31': 17 })[date] ?? 0 }
  })
  const newYear = { data: { ...data, days: yearDays, total: 29, best: 17, average: 1, streak: 1 } }
  const beforeYear = queries.length
  await mockSummary(yearDays.slice(0, -1))
  await page.reload()
  await checkRange(7, '29 分钟')
  await checkDay('2026-12-31', 17)
  await slider.press('Home')
  await checkDay('2026-12-25', 12)
  await page.route(stats, route => route.fulfill({ json: newYear }), { times: 1 })
  await month.press('Enter')
  await checkRange(30, '29 分钟')
  await checkDay('2027-01-01', 0)
  await slider.press('ArrowLeft')
  await checkDay('2026-12-31', 17)
  await week.press('Space')
  await checkRange(7, '17 分钟')
  await checkDay('2027-01-01', 0)
  await card.getByText('今日 0 分钟', { exact: true }).waitFor()
  // 站内往返会重新挂载统计卡片，不能再从旧摘要恢复到 12/31。
  await revisitShelf()
  await checkRange(7, '17 分钟')
  await checkDay('2027-01-01', 0)
  await slider.press('Home')
  await checkDay('2026-12-26', 0)
  await slider.press('End')
  await slider.press('ArrowLeft')
  await checkDay('2026-12-31', 17)

  // 跨标签刷新摘要，同日增长与日期滚动都应保留手动选中的 12/31。
  const secondTab = await context.newPage()
  await secondTab.goto('/book/b1')
  await secondTab.waitForSelector('html[data-hydrated="true"]')
  const grown = [...yearDays.slice(0, -1), { date: '2027-01-01', minutes: 5 }]
  await mockSummary(grown)
  await secondTab.getByRole('button', { name: '加入书架', exact: true }).click()
  await checkRange(7, '22 分钟')
  await checkDay('2026-12-31', 17)
  await mockSummary([...grown, { date: '2027-01-02', minutes: 3 }])
  await secondTab.getByRole('button', { name: '已在书架', exact: true }).click()
  await checkRange(7, '25 分钟')
  await checkDay('2026-12-31', 17)
  await slider.press('ArrowRight')
  await checkDay('2027-01-01', 5)
  await slider.press('End')
  await checkDay('2027-01-02', 3)

  // 旧摘要可以补上 12/30 的两分钟，但不能降低 12/31 的分钟数，也不能挤掉一月的新日期。
  await mockSummary(yearDays.slice(0, -1).map(({ date, minutes }) => ({
    date, minutes: ({ '2026-12-30': 2, '2026-12-31': 9 })[date] ?? minutes,
  })))
  await secondTab.getByRole('button', { name: '加入书架', exact: true }).click()
  await checkRange(7, '27 分钟')
  await checkDay('2027-01-02', 3)
  await revisitShelf()
  await checkRange(7, '27 分钟')
  await checkDay('2027-01-02', 3)
  await slider.press('ArrowLeft')
  await slider.press('ArrowLeft')
  await checkDay('2026-12-31', 17)
  await slider.press('ArrowLeft')
  await checkDay('2026-12-30', 2)
  assert.deepEqual(queries.slice(beforeYear), ['GET?days=30'])

  // 模拟跨闰日的站点日期，摘要键刻意倒序。首日 61 分钟仅落在 30 天范围内。
  const days = Array.from({ length: 30 }, (_, index) => ({
    date: new Date(Date.UTC(2024, 1, index + 1)).toISOString().slice(0, 10),
    minutes: ({ 0: 61, 23: 5, 28: 11, 29: 17 })[index] ?? 0,
  }))
  await mockSummary(days)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.reload()
  await checkRange(7, '33 分钟')
  await checkDay('2024-03-01', 17)
  await slider.press('ArrowLeft')
  await checkDay('2024-02-29', 11)
  await slider.press('Home')
  await checkDay('2024-02-24', 5)
  const sample = { data: { ...data, days, total: 94, best: 61, average: 3.1, streak: 2 } }
  await page.route(stats, route => route.fulfill({ json: sample }), { times: 1 })
  await month.click()
  await checkRange(30, '1 小时 34 分')
  await checkDay('2024-03-01', 17)
  await slider.press('Home')
  await checkDay('2024-02-01', 61)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.ok(await card.evaluate(element => element.scrollWidth <= element.clientWidth))
  assert.match(await card.ariaSnapshot(), /button "近30天" \[pressed\]/)
  assert.ok(await page.evaluate(() => !/readingLog|2024-02-01/.test(localStorage.getItem('zhiyuan-reader') ?? '')))

  // 收到摘要与月统计两个并发请求时，移除最后一个一次性路由会提前放行前一个请求。
  const held = new Map()
  await page.route(url => stats(url) || library(url), route => {
    const url = new URL(route.request().url())
    const match = [...held.keys()].find(matches => matches(url))
    if (!match) return route.continue()
    const pending = held.get(match)
    held.delete(match)
    pending.resolve(route)
  })
  async function holdRequest(matches, trigger) {
    const pending = Promise.withResolvers()
    held.set(matches, pending)
    await Promise.all([page.waitForRequest(req => matches(new URL(req.url()))), trigger()])
    return pending.promise
  }

  async function holdMonth() {
    await week.click()
    await checkRange(7, '33 分钟')
    const route = await holdRequest(stats, () => month.click())
    await card.getByText('正在加载近30天阅读时长…').waitFor()
    assert.equal(await slider.count(), 0)
    return async (json = newYear) => {
      await route.fulfill({ json })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }
  }

  const releaseRange = await holdMonth()
  await week.click()
  await checkRange(7, '33 分钟')
  await releaseRange()
  await checkRange(7, '33 分钟')
  await checkDay('2024-03-01', 17)

  const other = await browser.newContext({ baseURL: base })
  const account = await register(other.request)
  await other.close()
  // 在旧会话中拿到真实摘要，换号后再与旧月响应一起放行。
  const oldSummary = await holdRequest(library, () => secondTab.getByRole('button', { name: '已在书架', exact: true }).click())
  const oldResponse = await oldSummary.fetch({ maxRedirects: 0 })
  assert.equal((await oldResponse.json()).data.readingLog[day], 77)
  await secondTab.goto('/shelf')
  const releaseOld = await holdMonth()
  await secondTab.locator('[aria-label="账号菜单"]').first().click()
  await secondTab.getByRole('menuitem', { name: '退出登录' }).click()
  await card.waitFor({ state: 'detached' })
  await page.locator('.guest-shelf').getByRole('button', { name: '登录 / 注册' }).click()
  await page.locator('#login-name').fill(account.handle)
  await page.locator('#login-password').fill(account.password)
  await page.locator('#login-password').press('Enter')
  await checkRange(7, '0 分钟')
  const [fresh] = await Promise.all([page.waitForResponse(res => stats(new URL(res.url()))), month.click()])
  const currentDay = (await fresh.json()).data.days.at(-1).date
  await checkRange(30, '0 分钟')
  const [late] = await Promise.all([
    page.waitForResponse(res => library(new URL(res.url()))),
    oldSummary.fulfill({ response: oldResponse }),
  ])
  await late.finished()
  await releaseOld({ data })
  await checkRange(30, '0 分钟')
  await week.press('Space')
  await checkRange(7, '0 分钟')
  await checkDay(currentDay, 0)
  await revisitShelf()
  await checkRange(7, '0 分钟')
  await checkDay(currentDay, 0)
  assert.ok(queries.every(query => query === 'GET?days=30'))
  assert.deepEqual(errors, [])
  console.log('书架阅读时长按需加载、跨年与闰日、站内往返、摘要回填、键盘、窄屏、重试、迟到响应与跨标签换号通过')
} finally {
  await browser.close()
}
