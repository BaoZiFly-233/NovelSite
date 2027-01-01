import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:\d+\/?$/.test(target), '仅允许本机回环地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(marker.ok && preview.isolated === true && preview.library === 'fixtures', '仅允许内置隔离样例')

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const options = { headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0 }
  const login = await context.request.post('/api/v1/auth/demo', { ...options, data: { handle: 'u_a1' } })
  assert.equal(login.status(), 200)
  const { user } = (await login.json()).data
  assert.equal(user.role, 'author')
  const books = await context.request.get('/api/v1/creator/books', options)
  assert.equal(books.status(), 200)
  const book = (await books.json()).data.find(item => item.format !== 'comic')
  assert.ok(book, '隔离作者需要一本小说')
  const id = encodeURIComponent(book.id)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  // 只在此标签页模拟本章，避免覆盖其他隔离用例的草稿。
  let draft = { title: '样例', content: '风 雪\n夜', illustrations: [], updatedAt: new Date().toISOString() }
  let writes = 0
  await page.route(url => url.origin === base && url.pathname === '/api/v1/creator/drafts/' + id, route => {
    const request = route.request()
    if (request.method() !== 'GET') {
      writes++
      assert.equal(request.method(), 'PUT')
      const data = request.postDataJSON()
      assert.deepEqual(Object.keys(data).sort(), ['baseVersion', 'content', 'illustrations', 'title'])
      draft = { ...data, updatedAt: new Date().toISOString() }
    }
    return route.fulfill({ json: { data: draft } })
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const text = name => page.getByText(name, { exact: true }).waitFor()
  const input = page.getByLabel('目标字数', { exact: true })
  const dialog = page.getByRole('dialog', { name: '本章写作目标' })
  const meter = page.getByRole('meter', { name: '本章写作进度' })
  const body = page.getByPlaceholder('在这里写作')
  const saved = () => page.evaluate(key => localStorage.getItem(key), 'zhiyuan-draft:' + user.id + ':' + book.id)
  async function apply(value) {
    await input.fill(value)
    await input.press('Enter')
    await dialog.waitFor({ state: 'hidden' })
  }
  await page.goto('/creator?tab=write&book=' + id)
  await text('已与云端同步')
  assert.equal(await meter.count(), 0)
  const before = await saved()
  await button('写作目标').press('Enter')
  for (const value of ['', '0', '-1', '2.5', '1e3', '1000000']) {
    await input.fill(value)
    await input.press('Enter')
    await dialog.getByRole('alert').waitFor()
    assert.equal(await input.getAttribute('aria-invalid'), 'true')
  }
  await apply('6')
  await text('3 / 6 字 · 还差 3 字')
  assert.equal(await meter.getAttribute('aria-valuenow'), '3')
  await button('修改目标').click()
  await input.fill('8')
  await input.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await button('修改目标').click()
  assert.equal(await input.inputValue(), '6')
  await apply('4')
  await text('3 / 4 字 · 还差 1 字')
  await page.waitForTimeout(1800)
  assert.equal(writes, 0)
  assert.ok(before === await saved(), '目标操作不应改写本机草稿')
  await body.fill('风 雪\n夜。')
  await text('4 / 4 字 · 已达标')
  await body.fill('风雪夜归人')
  await text('5 / 4 字 · 已达标')
  assert.equal(await meter.getAttribute('aria-valuenow'), '4')
  await body.fill('风')
  await text('1 / 4 字 · 还差 3 字')
  await text('已与云端同步')
  assert.ok(writes > 0)
  await page.reload()
  await text('已与云端同步')
  await button('写作目标').waitFor()
  assert.equal(await meter.count(), 0)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/creator/write/' + id)
  await text('已与云端同步')
  assert.equal(new URL(page.url()).pathname, '/creator/write/' + id)
  await button('写作目标').click()
  assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1))
  await apply('999999')
  await text('1 / 999999 字 · 还差 999998 字')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await button('修改目标').click()
  await button('取消目标').click()
  await button('写作目标').waitFor()
  assert.equal(await meter.count(), 0)
  assert.deepEqual(errors, [])
  console.log('写作目标检查通过')
} finally {
  await browser.close()
}
