import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:[1-9]\d{0,4}\/?$/.test(target), '仅允许本机回环预览地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
assert.equal(marker.status, 200, '缺少隔离预览标记')
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用隔离样例库')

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
  assert.equal(session.status(), 200, '样例作者登录失败')
  const { data: { user } } = await session.json()
  assert.ok(user.id && user.role === 'author', '需要已拥有小说的隔离样例作者')

  const page = await context.newPage()
  const chapters = Array.from({ length: 172 }, (_, index) => ({
    id: 'ch-' + index, index, title: '章节' + (index + 1), volume: index % 2 ? '远航' : '归来',
    status: index < 121 ? 'published' : 'deleted', updatedAt: '2026-01-01T00:00:00Z',
  }))
  let reads = 0
  let writes = 0
  let errors = 0
  page.on('pageerror', () => { errors++ })
  await page.route(url => url.origin === base && url.pathname.startsWith('/api/v1/creator/'), route => {
    if (route.request().method() !== 'GET') {
      writes++
      return route.abort()
    }
    if (!new URL(route.request().url()).pathname.endsWith('/outline')) return route.fallback()
    reads++
    return route.fulfill({ json: { data: { chapters, version: 'test-outline' } } })
  })

  await page.goto('/creator?tab=outline')
  const panel = page.getByRole('tabpanel', { name: '卷章管理' })
  const field = panel.getByRole('textbox', { name: '目录页码' })
  const selected = panel.getByRole('list', { name: '已选章节' })
  const toggle = panel.getByRole('button', { name: /^仅看已选/ })
  /** @param {number} n */
  const chapter = n => panel.getByRole('checkbox', { name: '选择章节 章节' + n, exact: true })
  /** @param {number} n */
  const locate = n => panel.getByRole('button', { name: '定位章节 章节' + n, exact: true })
  /** @param {number} n */
  const jump = async n => {
    await field.fill(String(n))
    await field.press('Enter')
  }
  /** @param {number} n */
  const focused = async n => {
    assert.ok(await chapter(n).evaluate(el => document.activeElement === el))
  }
  await chapter(1).waitFor()
  for (const value of ['', '0', '-1', '1.5', '2e0', '4', 'abc']) {
    await field.fill(value)
    await field.press('Enter')
    assert.equal(await field.evaluate(el => el.matches(':invalid')), true)
    assert.ok(await chapter(1).isVisible())
  }

  await jump(3)
  await chapter(121).check()
  await field.fill('1')
  await panel.getByRole('button', { name: '跳转' }).click()
  await chapter(2).press('Space')
  await toggle.press('Enter')
  assert.deepEqual(await selected.getByRole('checkbox').evaluateAll(nodes => nodes.map(el => el.getAttribute('aria-label'))),
    ['选择章节 章节2', '选择章节 章节121'])
  assert.equal(await field.count(), 0)
  await chapter(2).press('Space')
  await focused(121)
  await locate(121).press('Enter')
  await focused(121)
  assert.ok(await chapter(121).isChecked())
  assert.equal(await chapter(2).count(), 0)
  await toggle.click()
  await chapter(121).uncheck()
  await focused(121)
  assert.ok(await toggle.isDisabled())

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await chapter(121).check()
  await panel.getByRole('textbox', { name: '搜索卷章' }).fill('远航')
  await chapter(2).waitFor()
  assert.ok(await toggle.isDisabled())
  await jump(2)
  await chapter(120).check()
  await panel.getByRole('button', { name: '上一页目录' }).click()
  await panel.getByRole('checkbox', { name: '本页全选' }).check()
  await toggle.click()
  assert.match(await selected.ariaSnapshot(), /checkbox "选择章节 章节100" \[checked\]/)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await jump(2)
  await chapter(120).press('Space')
  await focused(100)
  assert.equal(await field.count(), 0)
  await locate(100).click()
  await focused(100)
  assert.ok(await chapter(2).isVisible())

  await panel.getByRole('button', { name: /^回收站/ }).click()
  await chapter(122).check()
  await jump(2)
  await chapter(172).check()
  await toggle.click()
  assert.equal(await selected.getByRole('checkbox').count(), 2)
  await locate(122).click()
  await focused(122)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(page.url(), base + '/creator?tab=outline')
  assert.equal(reads, 1)
  assert.equal(writes, 0)
  assert.equal(errors, 0)
  console.log('卷章页码校验、跨页预览与定位、筛选顺序、取消误选、回收站及窄屏键盘操作通过')
} finally {
  await browser.close()
}
