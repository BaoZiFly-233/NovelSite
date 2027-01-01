import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const preview = await (await fetch(base + '/__isolated_preview', { redirect: 'error' })).json()
assert.ok(preview.isolated && preview.library === 'fixtures', '仅允许使用本机隔离样例')
const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })

try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(10_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const page = await context.newPage()
  const errors = []
  const marker = randomUUID()
  let leaked = false
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (request.url().includes(marker) || request.postData()?.includes(marker)) leaked = true
  })
  const panel = page.locator('[data-reader-panel="toc"]')
  const button = name => panel.getByRole('button', { name, exact: true })
  const input = panel.getByRole('searchbox', { name: '查找本章正文' })
  const hits = panel.locator('ol button')
  const clear = button('清空本章查找')
  const located = async (index, text) => {
    await panel.waitFor({ state: 'detached' })
    await page.waitForFunction(({ index, text }) => {
      const marks = [...document.querySelectorAll(`[data-reading-body] [data-para="${index}"] [data-chapter-hit]`)]
      const rect = marks[0]?.getBoundingClientRect()
      return marks.map(mark => mark.textContent).join('') === text && rect?.top > 60 && rect.bottom < innerHeight - 60
    }, { index, text })
    assert.equal(page.url(), base + '/read/b1/b1-c1?entry=start')
  }
  await page.goto('/read/b1/b1-c1?entry=start')
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === 'true')
  await page.keyboard.press('t')
  await button('本章查找').press('Enter')
  await input.fill(marker + '[.*]')
  await panel.getByText('本章没有找到匹配的文字').waitFor()
  assert.ok(await page.evaluate(key => !JSON.stringify([localStorage, sessionStorage, history.state, location.href]).includes(key), marker))
  await clear.click()
  assert.ok(await input.evaluate(el => el === document.activeElement))
  await input.fill('山中一日')
  await panel.getByText('本章没有找到匹配的文字').waitFor()
  await input.dispatchEvent('compositionstart')
  await input.fill('月亮')
  await input.press('Enter')
  await input.dispatchEvent('compositionend')
  await panel.getByText('找到 5 处').waitFor()
  await hits.nth(1).click()
  await located(17, '月亮')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await page.keyboard.press('s')
  await page.getByRole('button', { name: '整屏翻页', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.locator('[data-reader-panel="settings"]').waitFor({ state: 'detached' })
  await page.getByRole('navigation', { name: '整屏翻页' }).waitFor()
  await page.keyboard.press('t')
  await clear.click()
  assert.equal(await page.locator('[data-chapter-hit]').count(), 0)
  await input.fill('。')
  await button('下一页').click()
  await hits.first().getByText(/第 25 处/).waitFor()
  await button('上一页').click()
  await input.fill('青崖山')
  await panel.getByText('找到 2 处').waitFor()
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth))
  await input.press('Enter')
  await located(0, '青崖山')
  await page.locator('.chapter-nav a[rel="next"]').click()
  await page.waitForURL('**/read/b1/b1-c2')
  await page.keyboard.press('t')
  await button('本章查找').click()
  assert.equal(await input.inputValue(), '')
  assert.equal(await page.locator('[data-chapter-hit]').count(), 0)
  assert.equal(leaked, false)
  assert.deepEqual(errors, [])
  console.log('本章查找通过，已检查游客、输入法、清空、请求与存储、滚动及翻页定位、窄屏和切章重置')
} finally {
  await browser.close()
}
