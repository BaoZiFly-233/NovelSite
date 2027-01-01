import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:[1-9]\d{0,4}\/?$/.test(target), '仅允许本机回环预览地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(marker.ok && preview.isolated === true && preview.library === 'fixtures', '仅允许隔离样例库')

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  await context.routeWebSocket(/.*/, socket => socket.close())
  const session = await context.request.post('/api/v1/auth/demo', {
    data: { handle: 'u_a1' }, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
  })
  assert.equal(session.status(), 200)
  assert.equal((await session.json()).data.user.role, 'author')
  const books = await context.request.get('/api/v1/creator/books', { maxRedirects: 0 })
  assert.equal(books.status(), 200)
  const book = (await books.json()).data.find(item => item.format !== 'comic')
  assert.ok(book, '样例作者需要至少一部小说')

  const probe = randomUUID()
  const data = [
    { title: '北岸%_A', status: 'draft' },
    { title: '春日', status: 'scheduled', scheduledAt: '2090-03-01T00:00:00Z' },
    { title: '北岸重访', status: 'failed', error: '样例发布失败' },
    { title: '冬日', status: 'scheduled', scheduledAt: '2090-01-01T00:00:00Z' },
    { title: '后记', status: 'published', chapterId: 'sample' },
  ].map((row, index) => ({ id: 'sample-' + index, bookId: book.id, content: probe, ...row }))
  const page = await context.newPage()
  let loads = 0
  let leaks = 0
  let errors = 0
  page.on('pageerror', () => { errors++ })
  page.on('console', message => { if (message.text().includes(probe)) leaks++ })
  page.on('request', request => {
    if (request.url().includes(probe) || request.postData()?.includes(probe)) leaks++
  })
  await page.route(url => url.origin === base && url.pathname.startsWith('/api/v1/creator/manuscripts/'), route => {
    loads++
    if (route.request().method() !== 'GET') return route.abort()
    return route.fulfill({ json: { data } })
  })
  const url = base + '/creator?tab=write&book=' + encodeURIComponent(book.id)
  await page.goto(url)
  const box = page.getByRole('region', { name: '多章存稿箱' })
  const input = box.getByRole('searchbox', { name: '搜索存稿标题' })
  const schedule = box.locator('#schedule-sample-0')
  const select = async (name, option) => {
    await box.getByRole('combobox', { name }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  const check = async (...indices) => {
    await box.getByText(indices.length ? `显示 ${indices.length} / 5 章` : '没有匹配的存稿', { exact: true }).waitFor()
    const titles = await box.locator('p:visible').filter({ hasText: '·' }).allTextContents()
    assert.deepEqual(titles.map(text => text.split(' ·')[0]), indices.map(index => data[index].title))
  }
  await check(0, 1, 2, 3, 4)
  const initialLoads = loads
  await schedule.fill('2090-02-01T12:30')
  await input.fill('  %_a  ')
  await check(0)
  await input.fill('北岸')
  await select('存稿状态', '发布失败')
  await check(2)
  await select('存稿状态', '待发布')
  await check(0)
  await input.fill('')
  await select('存稿状态', '已发布')
  await check(4)
  await box.getByRole('link', { name: '阅读已发布章节' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await select('存稿状态', '已定时')
  await check(1, 3)
  await select('存稿排序', '定时从早到晚')
  await check(3, 1)
  await select('存稿状态', '全部状态')
  await check(3, 1, 0, 2, 4)
  await input.fill(probe)
  await input.press('Enter')
  await check()
  assert.equal(page.url(), url)
  assert.ok(await page.evaluate(term => [localStorage, sessionStorage, history.state].every(
    value => !JSON.stringify(value).includes(term)), probe))
  await box.getByRole('button', { name: '重置筛选' }).press('Enter')
  await check(0, 1, 2, 3, 4)
  assert.ok(await input.evaluate(el => document.activeElement === el))
  assert.equal(await schedule.inputValue(), '2090-02-01T12:30')
  assert.ok(await box.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.equal(loads, initialLoads)
  await page.route(base + '/api/v1/creator/publishing', route => route.fulfill({ json: { data: { policy: 'double' } } }))
  await page.reload()
  await check(0, 1, 2, 3, 4)
  const submit = box.getByRole('button', { name: '提交审核', exact: true }).first()
  const dialog = page.getByRole('dialog', { name: data[0].title })
  await submit.click()
  await dialog.getByRole('radio', { name: /定时/ }).check()
  const release = dialog.getByLabel('定时发布时间')
  await release.fill('2090-02-02T12:30')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await input.fill('后记')
  await check(4)
  await input.fill('')
  await submit.click()
  await release.waitFor()
  assert.equal(await release.inputValue(), '2090-02-02T12:30')
  assert.equal(leaks, 0)
  assert.equal(errors, 0)
  console.log('存稿箱筛选、排序、键盘重置和定时输入保留检查通过')
} finally {
  await browser.close()
}
