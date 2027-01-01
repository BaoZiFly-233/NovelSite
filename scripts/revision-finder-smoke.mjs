import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const target = process.env.BASE_URL ?? 'http://127.0.0.1:5724'
assert.ok(/^http:\/\/127\.0\.0\.[12]:\d+\/?$/.test(target), '仅允许本机回环地址')
const base = new URL(target).origin
const marker = await fetch(base + '/__isolated_preview', { redirect: 'error', signal: AbortSignal.timeout(5000) })
const preview = await marker.json()
assert.ok(marker.ok && preview.isolated === true && preview.library === 'fixtures', '仅允许内置隔离样例')

async function api(context, path, method = 'GET', data) {
  const response = await context.request.fetch('/api/v1/' + path, {
    method, data, headers: { origin: base, 'x-session-mode': 'cookie' }, maxRedirects: 0,
  })
  assert.equal(response.status(), 200, method + ' ' + path)
  return (await response.json()).data
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const { user } = await api(context, 'auth/demo', 'POST', { handle: 'u_a1' })
  assert.equal(user.role, 'author')
  const book = (await api(context, 'creator/books')).find(item => item.format !== 'comic' && item.chapters > 0)
  assert.ok(book)
  const id = encodeURIComponent(book.id)
  const path = '/creator?tab=write&book=' + id
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.name))
  const chapters = [
    { id: 'west', volume: '西卷', title: 'Echo [1]' },
    { id: 'east', volume: '东卷', title: 'Echo [1]' },
    { id: 'last', volume: '', title: '终章' + 'A'.repeat(70) },
    { id: 'trash', volume: '西卷', title: '已删除' },
  ].map((item, index) => ({ ...item, index, updatedAt: '2025-01-01T00:00:00.000Z', status: index === 3 ? 'deleted' : 'published' }))
  let outline = chapters
  let wrongChapter = true
  let writes = 0
  const reads = []
  await page.route(url => url.origin === base && /^\/api\/v1\/(creator|chapters|books)(\/|$)/.test(url.pathname), route => {
    const request = route.request()
    if (request.method() !== 'GET') { writes++; return route.abort() }
    const { pathname } = new URL(request.url())
    if (pathname === '/api/v1/creator/books/' + id + '/outline') {
      reads.push('outline')
      return route.fulfill({ json: { data: { version: 'test', chapters: outline } } })
    }
    const match = pathname.match(/^\/api\/v1\/creator\/chapters\/([^/]+)(\/versions)?$/)
    if (!match) return route.fallback()
    reads.push(match[1] + (match[2] ?? ''))
    const chapter = chapters.find(item => item.id === match[1])
    const data = match[2] ? [] : { ...chapter, id: wrongChapter && chapter.id === 'west' ? 'east' : chapter.id, content: chapter.id }
    return route.fulfill({ json: { data } })
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const search = page.getByRole('searchbox', { name: '搜索已发布章节' })
  const select = page.getByLabel('选择已发布章节')
  const edit = page.getByLabel('修改章节正文')
  const dialog = page.getByRole('alertdialog', { name: '放弃未保存的修改？' })
  await page.goto(path)
  await button('编辑已发布章节').press('Enter')
  await edit.fill('未保存的修改')
  assert.deepEqual(await select.locator('option').evaluateAll(nodes => nodes.map(node => node.value)), ['last', 'east', 'west'])
  const initial = [...reads]
  await search.fill('  eChO [1]  ')
  await page.getByText('匹配 2 / 3 章', { exact: false }).waitFor()
  assert.equal(await select.inputValue(), '')
  await search.fill('已删除')
  await page.getByText(/没有匹配的章节，仍选中「第 3 章/).waitFor()
  assert.ok(await select.isDisabled())
  await button('清除章节搜索').press('Enter')
  assert.ok(await search.evaluate(node => document.activeElement === node))
  assert.equal(await select.inputValue(), 'last')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await search.fill('西卷 echo')
  await page.getByText(/匹配 1 \/ 3 章/).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(page.url(), base + path)
  assert.equal(await dialog.count(), 0)
  await select.selectOption('west')
  await dialog.getByRole('button', { name: '取消' }).press('Enter')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await edit.inputValue(), '未保存的修改')
  assert.deepEqual(reads, initial)
  async function switchChapter() {
    await select.selectOption('west')
    await dialog.getByRole('button', { name: '切换章节' }).press('Enter')
    await dialog.waitFor({ state: 'detached' })
  }
  await switchChapter()
  await page.getByText('章节与选择不符，请重新读取').waitFor()
  assert.equal(await edit.inputValue(), '未保存的修改')
  assert.equal(await page.getByRole('link', { name: '查看章节', exact: true }).getAttribute('href'), '/read/' + book.id + '/last')
  wrongChapter = false
  await switchChapter()
  await button('编辑已发布章节').press('Enter')
  assert.equal(await edit.inputValue(), 'west')
  assert.equal(await select.inputValue(), 'west')
  assert.ok((await select.ariaSnapshot()).includes('西卷'))
  outline = chapters.slice(2)
  await page.goto(path)
  await button('编辑已发布章节').waitFor()
  assert.equal(await search.count(), 0)
  assert.equal(await select.inputValue(), 'last')
  outline = []
  const before = reads.length
  await page.goto(path)
  await page.getByText('暂无已发布章节', { exact: true }).waitFor()
  assert.deepEqual(reads.slice(before), ['outline'])
  assert.equal(await search.count(), 0)
  assert.equal(await select.count(), 0)
  assert.equal(writes, 0)
  assert.deepEqual(errors, [])
  console.log('章节修订检索、清除、窄屏、取消切换、错章保护、单章和空目录通过')
} finally {
  await browser.close()
}
