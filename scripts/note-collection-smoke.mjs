import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

// 仅针对 preview:isolated 的内置测试库。注册前先拒绝远端、重定向和迁移文库。
const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:\d+\/?$/.test(target), '需要带端口的本机隔离预览地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
assert.equal(marker.status, 200)
const preview = await marker.json()
assert.ok(preview.isolated === true && preview.library === 'fixtures', '只允许使用隔离测试样例')

async function prepareReader(request) {
  const post = async (path, data) => {
    const response = await request.post('/api/v1/' + path, {
      data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
    })
    assert.equal(response.status(), 200, path)
    return (await response.json()).data
  }
  const suffix = randomUUID().slice(0, 8)
  const { user } = await post('auth/register', { handle: 'notes_' + suffix, name: '笔记测试' + suffix, password: randomUUID() })
  assert.equal(user.role, 'reader')
  const response = await request.get('/api/v1/chapters/b1-c1?track=false', { maxRedirects: 0 })
  assert.equal(response.status(), 200)
  const { data: { chapter } } = await response.json()
  return (paraIndex, thought) => post('me/notes', {
    bookId: chapter.bookId, chapterId: chapter.id, paraIndex, thought,
    startOffset: 0, endOffset: 8, text: chapter.paragraphs[paraIndex].slice(0, 8),
  })
}

async function checkCollection(page) {
  // 屏蔽系统剪贴板及旧式复制路径，只在本测试页面内记录写入。
  await page.addInitScript(() => {
    window.writes = []
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(value) {
        if (window.denyCopy) throw new DOMException('Denied', 'NotAllowedError')
        window.writes.push(value)
      },
    } })
    document.execCommand = () => false
  })
  const writes = () => page.evaluate(() => window.writes)
  const panel = page.getByRole('region', { name: '划线与想法' })
  const button = name => panel.getByRole('button', { name, exact: true })
  const begin = button('整理摘抄')
  const copy = button('复制为纯文本')
  const rows = panel.locator('article[data-note-id]')
  const boxes = rows.getByRole('checkbox')
  const reset = async () => {
    await begin.waitFor()
    assert.equal(await boxes.count(), 0)
    assert.equal(await copy.count(), 0)
  }
  const query = async action => {
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === '/api/v1/me/notes/search'),
      action(),
    ])
    assert.equal(response.status(), 200)
    const { data } = await response.json()
    await reset()
    assert.equal(await rows.count(), data.length)
    return data
  }
  await page.goto('/shelf')
  await page.waitForSelector('html[data-hydrated="true"]')
  const data = await query(() => page.getByRole('tab', { name: '笔记', exact: true }).click())
  assert.equal(data.length, 20)
  await begin.press('Enter')
  assert.ok(await copy.isDisabled())
  const first = data[0]
  const third = data[2]
  assert.ok(!first.thought && third.thought)
  await boxes.nth(2).press('Space')
  await boxes.first().check()
  await boxes.nth(1).check()
  await boxes.nth(1).uncheck()
  await panel.getByText('本页已选 2 / 20 条', { exact: true }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(await writes(), [])
  await page.evaluate(() => { window.denyCopy = true })
  await copy.click()
  await page.getByText(/复制失败，请检查浏览器剪贴板权限/).first().waitFor()
  assert.deepEqual(await writes(), [])
  await page.evaluate(() => { window.denyCopy = false })
  await copy.press('Enter')
  const expected = [
    `1. 《${first.bookTitle}》`, `章节：${first.chapterTitle}`, `划线：${first.text}`, '',
    `2. 《${third.bookTitle}》`, `章节：${third.chapterTitle}`, `划线：${third.text}`, `想法：${third.thought}`,
  ].join('\n')
  assert.deepEqual(await writes(), [expected])
  await button('退出整理').click()
  await reset()
  const selectFirst = async () => {
    await begin.click()
    assert.ok(await copy.isDisabled())
    await boxes.first().check()
  }
  await selectFirst()
  await query(() => button('下一页').click())
  await selectFirst()
  await query(() => panel.getByRole('searchbox').fill(third.thought))
  assert.equal(await rows.count(), 1)
  await selectFirst()
  await query(() => button('清空搜索').click())
  await selectFirst()
  await button('补写想法').click()
  const dialog = page.getByRole('dialog')
  const thought = '补写后\n再读'
  await dialog.locator('textarea').fill(thought)
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await reset()
  await selectFirst()
  await copy.click()
  assert.deepEqual(await writes(), [expected, expected.split('\n\n')[0] + '\n想法：' + thought])
  await rows.first().getByRole('button', { name: '删除笔记' }).click()
  await query(() => page.getByRole('button', { name: '确认删除' }).click())
  await selectFirst()
  const other = await page.context().newPage()
  await other.goto('/book/b1')
  await other.waitForSelector('html[data-hydrated="true"]')
  await other.locator('[aria-label="账号菜单"]').first().click()
  await other.getByRole('menuitem', { name: '退出登录' }).click()
  await panel.waitFor({ state: 'detached' })
  assert.equal(await boxes.count(), 0)
  assert.equal((await writes()).length, 2)
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({
    baseURL: base, serviceWorkers: 'block', viewport: { width: 390, height: 844 },
    colorScheme: 'dark', reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const add = await prepareReader(context.request)
  for (let i = 0; i < 20; i++) await add(0, `摘抄第 ${i} 条`)
  await add(17, '')
  await checkCollection(await context.newPage())
  console.log('笔记整理、模拟复制与失败重试、窄屏键盘、翻页筛选和编辑删除退出清理通过')
} finally {
  await browser.close()
}
