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

async function checkNotes(page, note) {
  const input = page.getByRole('searchbox', { name: '搜索笔记' })
  const row = page.locator(`article[data-note-id="${note.id}"]`)
  const edit = row.getByRole('button', { name: '编辑想法' })
  const dialog = page.getByRole('dialog')
  const draft = dialog.locator('textarea')
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  const updateUrl = base + '/api/v1/me/notes/' + note.id
  const edited = '重读时留意月光和山雾的呼应'
  const changes = []
  const urls = []
  page.on('request', request => {
    urls.push(request.url())
    if (request.url() === updateUrl && request.method() === 'PATCH') changes.push(request.postDataJSON())
  })
  const noOverflow = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= innerWidth &&
    [...document.querySelectorAll('[role="dialog"]')].every(el => el.scrollWidth <= el.clientWidth)), '书架或对话框横向溢出')
  const openNotes = async () => {
    await page.waitForSelector('html[data-hydrated="true"]')
    await page.getByRole('tab', { name: '笔记', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('article[data-note-id]').length === 20)
    await noOverflow()
  }
  const search = async (q, total, pageNumber = 1, action = () => input.fill(q)) => {
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === '/api/v1/me/notes/search' &&
        res.request().method() === 'POST' && res.request().postDataJSON().q === q),
      action(),
    ])
    assert.equal(response.status(), 200)
    assert.match(response.headers()['cache-control'], /no-store/)
    assert.ok(!new URL(response.url()).searchParams.has('q'))
    const { data, meta } = await response.json()
    assert.deepEqual([meta.page, meta.pageSize, meta.total], [pageNumber, 20, total])
    const ids = data.map(item => item.id)
    await page.waitForFunction(expected => {
      const rows = document.querySelectorAll('article[data-note-id]')
      return rows.length === expected.length && expected.every((id, i) => rows[i].dataset.noteId === id)
    }, ids)
    if (total === 0) await page.getByText('没有匹配的笔记', { exact: true }).waitFor()
    return ids
  }

  await page.goto('/shelf')
  await page.getByText(/201 条笔记$/).waitFor()
  assert.ok(!urls.some(url => url.includes('/me/notes')), '打开书架不应预加载私人笔记列表')
  await openNotes()
  const firstPage = await search('山雾随记', 200)
  const turn = name => () => page.getByRole('button', { name, exact: true }).click()
  const secondPage = await search('山雾随记', 200, 2, turn('下一页'))
  assert.equal(new Set([...firstPage, ...secondPage]).size, 40)
  assert.deepEqual(await search('山雾随记', 200, 1, turn('上一页')), firstPage)
  assert.deepEqual(await search(note.thought, 1), [note.id])
  await search('', 201)
  assert.deepEqual(await search(note.text, 1), [note.id])
  await edit.click()
  await draft.fill('取消后不应保存')
  await draft.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await edit.evaluate(button => document.activeElement === button))
  await edit.click()
  assert.equal(await draft.inputValue(), note.thought)
  assert.equal(changes.length, 0)
  await draft.fill('    ')
  assert.ok(await save.isDisabled())
  await draft.fill(edited)
  await page.route(updateUrl, route => route.fulfill({
    status: 503, json: { error: { code: 'UNAVAILABLE', message: '暂时无法保存' } },
  }), { times: 1 })
  const submit = async status => {
    const [response] = await Promise.all([page.waitForResponse(updateUrl), save.click()])
    assert.equal(response.status(), status)
    assert.deepEqual(changes.at(-1), { thought: edited, expectedUpdatedAt: note.updatedAt })
  }
  await submit(503)
  await save.waitFor()
  assert.equal(await draft.inputValue(), edited)
  await submit(200)
  await dialog.waitFor({ state: 'hidden' })
  await row.getByText(edited, { exact: true }).waitFor()
  await page.waitForFunction(() => document.activeElement?.matches('[aria-label="划线与想法"] [role="status"], [data-note-id] button'))
  assert.equal(changes.length, 2)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.evaluate(() => localStorage.setItem('zhiyuan-ui', JSON.stringify({ state: { theme: 'system' }, version: 0 })))
  await page.reload()
  await openNotes()
  await page.waitForSelector('html.dark[data-motion="off"]')
  await search(note.thought, 0)
  assert.deepEqual(await search(edited, 1), [note.id])
  await edit.click()
  assert.equal(await draft.inputValue(), edited)
  await noOverflow()
  // 另一窗口先保存。此时旧窗口不能覆盖新版本，也不能丢失输入。
  const newer = edited + '，还有远处的灯塔。'
  const concurrent = await page.context().request.patch(updateUrl, {
    headers: { origin: base, 'x-session-mode': 'cookie' }, data: { thought: newer }, maxRedirects: 0,
  })
  assert.equal(concurrent.status(), 200)
  await draft.fill('尚未保存的想法')
  const [conflict] = await Promise.all([page.waitForResponse(updateUrl), save.click()])
  assert.equal(conflict.status(), 409)
  await dialog.getByRole('alert').waitFor()
  assert.equal(await draft.inputValue(), '尚未保存的想法')
  await dialog.getByRole('button', { name: '关闭并刷新' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await row.getByText(newer, { exact: true }).waitFor()
  await page.waitForFunction(() => document.activeElement?.matches('[aria-label="划线与想法"] [role="status"], [data-note-id] button'))
  assert.ok([note.text, note.thought, edited, '山雾随记'].every(term =>
    [...urls, page.url()].every(url => !url.includes(encodeURIComponent(term)))), '搜索词不应出现在地址中')
  await row.locator('a[href^="/read/"]').click()
  await page.waitForURL(url => url.pathname === `/read/${note.bookId}/${note.chapterId}` && url.searchParams.get('para') === String(note.paraIndex))
  const mark = page.locator(`[data-reading-body] [data-para="${note.paraIndex}"] mark`)
  assert.equal(await mark.textContent(), note.text)
  await page.waitForFunction(index => {
    const rect = document.querySelector(`[data-reading-body] [data-para="${index}"] mark`)?.getBoundingClientRect()
    return rect && rect.top >= 0 && rect.bottom <= innerHeight
  }, note.paraIndex)
  assert.equal(await page.locator('[data-reader-panel]').count(), 0)

  await page.goBack()
  await openNotes()
  await search(newer, 1)
  const remove = row.getByRole('button', { name: '删除笔记' })
  await remove.click()
  await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click()
  await page.waitForFunction(() => document.activeElement?.matches('button[aria-label="删除笔记"]'))
  await remove.click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await page.getByText('没有匹配的笔记', { exact: true }).waitFor()
  await page.waitForFunction(() => document.activeElement?.matches('[aria-label="划线与想法"] [role="status"]'))
  await page.getByText(/200 条笔记$/).waitFor()
}

async function checkWindows(context, add) {
  const first = await add(2, '')
  const shelf = await context.newPage()
  const other = await context.newPage()
  await shelf.goto('/shelf')
  await other.goto('/book/b1')
  for (const page of [shelf, other]) await page.waitForSelector('html[data-hydrated="true"]')
  const notes = shelf.getByRole('tab', { name: '笔记', exact: true })
  const row = note => shelf.locator(`article[data-note-id="${note.id}"]`)
  const draft = shelf.getByRole('dialog').locator('textarea')
  const jump = async note => {
    await row(note).getByRole('link').click()
    const mark = shelf.locator(`[data-reading-body] [data-para="${note.paraIndex}"] mark`)
    assert.equal(await mark.textContent(), note.text)
  }

  await notes.click()
  await row(first).getByRole('button', { name: '补写想法' }).click()
  await draft.fill('书架刷新后继续补写')
  await shelf.route('**/api/v1/me/library?notes=count&bookmarks=count', route => route.fulfill({
    status: 503, json: { error: { code: 'UNAVAILABLE', message: '暂时无法刷新' } },
  }), { times: 1 })
  await other.getByRole('button', { name: '加入书架', exact: true }).click()
  await shelf.getByText('暂时无法更新书架概览').waitFor({ state: 'attached' })
  assert.equal(await draft.inputValue(), '书架刷新后继续补写')
  await shelf.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click()
  await row(first).getByText('书架刷新后继续补写').waitFor()
  await shelf.getByRole('button', { name: '书架加载失败，重试' }).click()
  await shelf.getByText(/1 本收藏 · 0 个书签 · 1 条笔记/).waitFor()

  // 保持同一页面会话，核对新划线能覆盖先前读取的整书缓存。
  await jump(first)
  const second = await add(17, '另一个窗口添加')
  await shelf.goBack()
  await notes.click()
  await shelf.getByText('共 2 条笔记', { exact: true }).waitFor()
  // 删除已在服务端生效，其他窗口触发的新摘要比删除确认更早返回。
  await shelf.getByRole('searchbox', { name: '搜索笔记' }).fill('书架刷新后继续补写')
  await shelf.getByText('找到 1 条笔记', { exact: true }).waitFor()
  await shelf.route(base + '/api/v1/me/notes/' + first.id, async route => {
    const response = await route.fetch()
    const [summary] = await Promise.all([
      shelf.waitForResponse(base + '/api/v1/me/library?notes=count&bookmarks=count'),
      other.getByRole('button', { name: '已在书架', exact: true }).click(),
    ])
    assert.equal((await summary.json()).data.noteCount, 1)
    await route.fulfill({ response })
  }, { times: 1 })
  await row(first).getByRole('button', { name: '删除笔记' }).click()
  await shelf.getByRole('button', { name: '确认删除' }).click()
  await shelf.getByText('没有匹配的笔记', { exact: true }).waitFor()
  await shelf.getByText('0 本收藏 · 0 个书签 · 1 条笔记', { exact: true }).waitFor()
  await shelf.getByRole('button', { name: '清空搜索' }).click()
  await jump(second)
  const selectText = async () => {
    await shelf.locator('[data-reading-body] [data-para="18"] .reader-para-text').first().evaluate(el => {
      el.scrollIntoView({ behavior: 'instant', block: 'center' })
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()
      const range = document.createRange()
      range.setStart(node, 0)
      range.setEnd(node, Math.min(6, node.length))
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
    })
    await shelf.getByRole('group', { name: '选中文本操作' }).getByRole('button', { name: '写想法' }).click()
  }
  await selectText()
  await draft.fill('仅限当前读者')
  await other.locator('[aria-label="账号菜单"]').first().click()
  await other.getByRole('menuitem', { name: '退出登录' }).click()
  await draft.waitFor({ state: 'detached' })
  await shelf.locator('[data-reading-body] mark').first().waitFor({ state: 'detached' })
  await selectText()
  await shelf.locator('#login-name').waitFor()
}

const browser = await chromium.launch(process.env.BROWSER_PATH
  ? { executablePath: process.env.BROWSER_PATH }
  : { channel: process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') })
async function testReader(check) {
  const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(12_000)
  await context.route(url => url.origin !== base, route => route.abort())
  await check(context, await prepareReader(context.request))
  await context.close()
}
try {
  await testReader(async (context, add) => {
    // 目标划线只出现一次，同时超出旧书架的 200 条和单书的 100 条限制。
    const first = await add(17, '旧笔记里的月光')
    for (let i = 1; i <= 200; i++) await add(0, '山雾随记 ' + i)
    await checkNotes(await context.newPage(), first)
  })
  await testReader(checkWindows)
  console.log('笔记翻页与检索、编辑重试与冲突、窄屏深色与减少动效、原文划线、跨标签页刷新和退出清理通过')
} finally {
  await browser.close()
}
