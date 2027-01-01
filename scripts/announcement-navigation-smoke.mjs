import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.match(target, /^http:\/\/127\.0\.0\.[12]:\d+\/?$/)
const base = new URL(target).origin
const preview = await (await fetch(base + '/__isolated_preview', { redirect: 'error' })).json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '仅允许使用本机隔离样例')
const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })

try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const page = await context.newPage()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const input = page.getByRole('searchbox', { name: '公告关键词' })
  await page.goto('/announcements')
  await page.waitForSelector('html[data-hydrated="true"]')
  const term = '站务+%_&更新'
  const next = term + ' 新输入'
  let release
  const held = new Promise(resolve => { release = resolve })
  await page.route(url => url.pathname === '/announcements.data' && url.searchParams.get('q') === term, async route => {
    await held
    await route.continue()
  }, { times: 1 })
  const sent = page.waitForRequest(req => new URL(req.url()).searchParams.get('q') === term)
  await input.fill(term)
  await input.press('Enter')
  await sent
  await input.fill(next)
  const tag = page.getByRole('combobox', { name: '公告标签' })
  const firstTag = await tag.locator('option').nth(1).getAttribute('value')
  await tag.selectOption(firstTag)
  release()
  await page.getByText('没有匹配的公告', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('q'), term)
  assert.equal(await input.inputValue(), next)
  assert.equal(await tag.inputValue(), firstTag)
  await input.press('Enter')
  await page.waitForURL(url => url.searchParams.get('q') === next && url.searchParams.get('tag') === firstTag)
  await page.getByRole('link', { name: '重置', exact: true }).click()
  await page.waitForURL(url => url.pathname === '/announcements' && !url.search)
  await page.waitForFunction(() => document.querySelector('input[name="q"]')?.value === '')
  await page.goBack()
  await page.waitForFunction(value => document.querySelector('input[name="q"]')?.value === value, next)
  assert.equal(await tag.inputValue(), firstTag)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('公告窄屏搜索、慢网下继续输入并修改标签、重置和返回通过')
} finally {
  await browser.close()
}
