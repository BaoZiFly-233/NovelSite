import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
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

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const title = page => page.getByLabel('章节标题', { exact: true })
const content = page => page.getByPlaceholder('在这里写作')
const text = (scope, value) => scope.getByText(value, { exact: true }).waitFor()

async function checkFullText(scope, label, expected) {
  const toggle = scope.getByText('查看完整' + label + '正文', { exact: true })
  const body = scope.getByRole('region', { name: label + '完整正文' })
  assert.equal(await scope.locator('pre').count(), 0)
  await toggle.press('Enter')
  await body.waitFor()
  assert.equal(await scope.locator('pre').count(), 1)
  assert.ok(await body.textContent() === expected, label + '应包含从首段到末段的全部正文')
  await body.press('End')
  await scope.page().waitForFunction(node => node.scrollTop > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 1, await body.elementHandle())
  await toggle.press('Space')
  await scope.locator('pre').waitFor({ state: 'detached' })
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
let clearOwnDraft
try {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  const { user } = await api(context, 'auth/demo', 'POST', { handle: 'u_a1' })
  assert.equal(user.role, 'author')
  const existing = await api(context, 'creator/drafts')
  const books = await api(context, 'creator/books')
  const book = books.find(item => item.format !== 'comic' && item.chapters > 0 && !existing.some(draft => draft.bookId === item.id))
  assert.ok(book, '隔离作者需要一本没有草稿且有已发布章节的小说')
  const id = encodeURIComponent(book.id)
  const path = 'creator/drafts/' + id
  const key = 'zhiyuan-draft:' + user.id + ':' + book.id
  const matches = url => url.origin === base && url.pathname === '/api/v1/' + path
  const suffix = randomUUID().slice(0, 8)
  const cloud = { title: '云端草稿' + suffix, content: '序章\n云端的灯塔\n尾声' }
  const local = { title: '本机草稿' + suffix, content: '序章\n本机的小船\n尾声' }
  const errors = []
  let writes = 0
  context.on('request', request => {
    if (matches(new URL(request.url())) && request.method() !== 'GET') writes++
  })
  async function openEditor() {
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.name))
    await page.goto('/creator/write/' + id)
    await text(page, '已与云端同步')
    assert.equal(new URL(page.url()).pathname, '/creator/write/' + id)
    return page
  }
  async function edit(page, draft, expected) {
    const pending = page.waitForResponse(response => matches(new URL(response.url())) && response.request().method() === 'PUT')
    await title(page).fill(draft.title)
    await content(page).fill(draft.content)
    const response = await pending
    assert.equal(response.status(), expected)
    if (expected === 409) assert.equal((await response.json()).error.code, 'DRAFT_CONFLICT')
    await text(page, expected === 409 ? '版本冲突' : '已与云端同步')
  }
  async function snapshot(page) {
    const saved = await api(context, path)
    const copy = await page.evaluate(name => localStorage.getItem(name), key)
    return { writes, version: saved.updatedAt, copy, title: await title(page).inputValue(), body: await content(page).inputValue() }
  }
  async function assertUnchanged(page, previous) {
    // 覆盖编辑器 800 ms 的本机保存和 1600 ms 的云端保存窗口。
    await page.waitForTimeout(1800)
    const now = await snapshot(page)
    assert.equal(now.writes, previous.writes)
    assert.equal(now.version, previous.version)
    assert.ok(now.copy === previous.copy && now.title === previous.title && now.body === previous.body, '对照或取消不应改动本机副本或编辑区')
  }
  async function compare(page) {
    const trigger = button(page, '对照草稿')
    await trigger.press('Enter')
    const dialog = page.getByRole('dialog', { name: '草稿冲突对照' })
    await text(dialog, '云端 → 本机')
    assert.ok((await dialog.ariaSnapshot()).includes('取消对照'))
    assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    return dialog
  }
  async function checkPublishedHistory() {
    const { chapters } = await api(context, 'creator/books/' + id + '/outline')
    const chapter = chapters.findLast(item => item.status === 'published')
    assert.ok(chapter)
    const middle = '未改动的段落\n'.repeat(1_098)
    const historical = '历史开头\n' + middle + '历史末段'
    const current = '当前开头\n' + middle + '当前末段'
    const version = { id: 'history-' + suffix, title: '历史修订' + suffix, updatedAt: '2024-01-01T00:00:00.000Z' }
    const chapterPath = '/api/v1/creator/chapters/' + encodeURIComponent(chapter.id)
    const responses = new Map([
      [chapterPath, { id: chapter.id, title: chapter.title, updatedAt: chapter.updatedAt, content: current }],
      [chapterPath + '/versions', [{ ...version, size: historical.length }]],
      [chapterPath + '/versions/' + version.id, { title: version.title, updatedAt: version.updatedAt, content: historical }],
    ])
    // 只替换此页选中章节的三个 GET，拦截稿件写请求，不影响通知流等后台请求。
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.name))
    let attemptedWrites = 0
    await page.route(url => url.origin === base && /^\/api\/v1\/(creator|chapters|books)(\/|$)/.test(url.pathname), route => {
      const request = route.request()
      if (request.method() !== 'GET') { attemptedWrites++; return route.abort() }
      const data = responses.get(new URL(request.url()).pathname)
      return data ? route.fulfill({ json: { data } }) : route.fallback()
    })
    await page.goto('/creator?tab=write&book=' + id)
    await text(page, '已与云端同步')
    const before = await snapshot(page)
    await button(page, '对比').press('Enter')
    const comparison = page.getByRole('region', { name: '稿件对照' })
    await comparison.getByText(/已简化比较/).waitFor()
    assert.ok(!/历史末段|当前末段/.test(await comparison.textContent()))
    await checkFullText(comparison, '历史修订', historical)
    await checkFullText(comparison, '当前章节', current)
    assert.equal(await page.getByRole('alertdialog').count(), 0)
    assert.equal(await page.getByLabel('修改章节正文').count(), 0)
    await assertUnchanged(page, before)
    await page.close()
    assert.equal(attemptedWrites, 0)
  }

  const first = await openEditor()
  const second = await openEditor()
  clearOwnDraft = async () => {
    const draft = await api(context, path)
    if (draft?.title.endsWith(suffix)) await api(context, path, 'DELETE')
  }
  await edit(first, cloud, 200)

  // 冲突与回读均经真实隔离服务，仅在这次 GET 的返回副本上附加站内图例。
  const addPictures = async route => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch({ maxRedirects: 0 })
    assert.equal(response.status(), 200)
    const json = await response.json()
    json.data.illustrations = Array.from({ length: 5 }, (_, index) => ({
      url: '/favicon.svg', width: 64, height: 64, anchor: 1, position: 'before',
      align: 'left', sizePercent: 65, caption: '云端图例' + (index + 1),
    }))
    await route.fulfill({ response, json })
  }
  await second.route(matches, addPictures)
  await edit(second, local, 409)
  await second.unroute(matches, addPictures)
  const conflict = await snapshot(second)
  const dialog = await compare(second)
  await text(dialog, cloud.title)
  await text(dialog, local.title)
  const differences = dialog.getByRole('region', { name: '正文差异' })
  await differences.getByText('云端的灯塔').waitFor()
  await differences.getByText('本机的小船').waitFor()
  await button(dialog, '显示相同段落').click()
  await text(differences, '序章')
  await text(dialog, '云端插画 · 5 张')
  await text(dialog, '本机插画 · 0 张')
  assert.equal(await dialog.getByRole('img').count(), 4)
  await button(dialog, '显示更多插画').click()
  const picture = dialog.getByRole('img', { name: '云端图例5' })
  await picture.scrollIntoViewIfNeeded()
  await picture.evaluate(image => image.decode())
  assert.ok((await dialog.locator('figcaption').first().textContent()).includes('第 2 段前 · 65% · 靠左'))
  await second.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await second.waitForFunction(element => document.activeElement === element, await button(second, '对照草稿').elementHandle())
  await compare(second)
  await button(dialog, '取消对照').click()
  await button(second, '放弃本机修改').click()
  const discard = second.getByRole('alertdialog', { name: '放弃本机修改？' })
  await button(discard, '取消').press('Enter')
  await assertUnchanged(second, conflict)
  await button(second, '保留本机并同步').click()
  await text(second, '已与云端同步')
  assert.equal((await api(context, path)).title, local.title)

  const history = second.getByRole('dialog', { name: '历史版本' })
  await button(second, '历史版本').click()
  await history.getByRole('button', { name: new RegExp(cloud.title) }).click()
  await text(history, '编辑区 → 历史草稿')
  await text(history, cloud.title)
  await text(history, local.title)
  await button(history, '阅读历史稿').click()
  await text(history.locator('article'), '云端的灯塔')
  await button(history, '对照编辑区').click()
  const saved = await snapshot(second)
  await button(history, '恢复到编辑区').click()
  const restore = second.getByRole('alertdialog', { name: '恢复历史草稿？' })
  await button(restore, '取消').click()
  await assertUnchanged(second, saved)
  await button(history, '恢复到编辑区').click()
  await button(restore, '恢复草稿').click()
  await history.waitFor({ state: 'detached' })
  await text(second, '已与云端同步')
  assert.equal(await title(second).inputValue(), cloud.title)
  assert.equal((await api(context, path)).content, cloud.content)

  await checkPublishedHistory()

  const prefix = '潮'.repeat(599)
  const long = prefix + '🌊\n' + '相同段落\n'.repeat(1_099)
  await edit(second, { title: '云端长稿' + suffix, content: long + '云端末段' }, 200)
  await first.setViewportSize({ width: 390, height: 844 })
  await first.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await edit(first, { title: '本机长稿' + suffix, content: long + '本机末段' }, 409)
  await text(first, prefix + '…')
  const previewDialog = await compare(first)
  await previewDialog.getByText(/已简化比较/).waitFor()
  await previewDialog.getByText(/云端末段/).waitFor()
  await previewDialog.getByText(/本机末段/).waitFor()
  assert.equal(await previewDialog.getByRole('region', { name: '正文差异' }).count(), 0)
  await checkFullText(previewDialog, '云端', long + '云端末段')
  await button(previewDialog, '取消对照').press('Enter')
  const beforeAdopt = writes
  await button(first, '放弃本机修改').click()
  await button(first.getByRole('alertdialog'), '放弃修改').click()
  await text(first, '已与云端同步')
  assert.equal(await content(first).inputValue(), long + '云端末段')
  assert.equal(writes, beforeAdopt)

  await edit(first, cloud, 200)
  await edit(second, local, 409)
  await compare(second)
  // 只清理由本用例写入的草稿，再通过另一窗口换号，检查未关闭的对照框。
  assert.equal((await api(context, path)).title, cloud.title)
  await clearOwnDraft()
  clearOwnDraft = undefined
  const reader = await browser.newContext({ baseURL: base })
  const account = { handle: 'draft_' + suffix, name: '对照读者' + suffix, password: randomUUID() }
  await api(reader, 'auth/register', 'POST', account)
  await reader.close()
  await first.setViewportSize({ width: 1440, height: 900 })
  await first.locator('[aria-label="账号菜单"]').first().click()
  await Promise.all([
    first.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/logout'),
    first.getByRole('menuitem', { name: '退出登录' }).click(),
  ])
  await first.waitForURL(base + '/')
  await first.goto('/login')
  await first.locator('#login-name').fill(account.handle)
  await first.locator('#login-password').fill(account.password)
  await first.locator('#login-password').press('Enter')
  await text(second, '申请成为作者')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await second.getByText(cloud.title, { exact: true }).count(), 0)
  assert.equal(await second.getByText(local.title, { exact: true }).count(), 0)
  assert.equal(await title(second).count(), 0)
  assert.deepEqual(errors, [])
  console.log('双窗口真实冲突、只读对照、取消、两种决议、恢复、插画、长稿、已发布修订全文与换号通过，草稿写请求数', writes)
} finally {
  try { await clearOwnDraft?.() } finally { await browser.close() }
}
