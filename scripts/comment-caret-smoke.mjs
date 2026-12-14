import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

if (typeof globalThis.useTaskSpace !== 'function') {
  const base = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:6034')
  assert.equal(base.hostname, '127.0.0.1')
  const run = `await (await import('${import.meta.url}')).checkCaret('${base.origin}')`
  const result = spawnSync('ego-browser', ['nodejs', '-e', run], { encoding: 'utf8' })
  if (result.error) throw result.error
  const output = result.stdout + result.stderr
  assert.equal(result.status, 0, output)
  const captures = output.split(/\r?\n/).filter(line => line.startsWith('caret:')).map(line => JSON.parse(line.slice(6)))
  assert.equal(captures.length, 10, output)
  const { default: sharp } = await import('sharp')
  const gaps = []
  for (const { path, label, left, top, width, height, reference, images } of captures) {
    const pixels = await sharp(path).extract({ left, top, width, height }).removeAlpha().raw().toBuffer()
    const rows = new Set()
    const columns = new Set()
    const yellow = new Set()
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const offset = (row * width + column) * 3
        const [red, green, blue] = pixels.subarray(offset, offset + 3)
        if (red > 190 && green < 75 && blue > 190) {
          rows.add(row)
          columns.add(column + left)
        }
        if (red > 200 && green > 120 && blue < 135) yellow.add(column + left)
      }
    }
    const first = Math.min(...rows)
    const [caret] = columns
    assert.equal(columns.size, 1, `${label}: expected one caret column`)
    assert.ok(Math.abs(first - reference.top) <= 1 && Math.abs(rows.size - reference.height) <= 1, label)
    for (const image of images) {
      assert.equal(image.right - image.left, 30, `${label}: main comment face size`)
      const visible = [...yellow].filter(column => column >= Math.floor(image.left) && column < Math.ceil(image.right))
      assert.ok(visible.length > 10, `${label}: missing face`)
      const gap = image.after ? caret - image.right : image.left - caret - 1
      const paintedGap = image.after ? caret - Math.max(...visible) - 1 : Math.min(...visible) - caret - 1
      console.log(label, { top: first, height: rows.size, gap, paintedGap })
      assert.ok(gap >= 1.5 && gap <= 3.5 && paintedGap >= 2, `${label}: caret spacing`)
      gaps.push(gap)
    }
  }
  assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, 'asymmetric caret gaps')
}

export async function checkCaret(base) {
  assert.equal((await (await fetch(`${base}/__isolated_preview`, { redirect: 'error' })).json()).isolated, true)
  const name = 'NovelSite comment media'
  const exists = (await listTaskSpaces()).some(space => space.name === name)
  const task = exists ? await globalThis.useTaskSpace(name) : await createTaskSpace(name)
  const page = task.page('p1')
  await page.goto(base)
  const login = await page.fetch('/api/v1/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-session-mode': 'cookie' },
    body: JSON.stringify({ login: 'banzhan', password: 'demo1234' }),
  })
  assert.equal(login.status, 200)
  const field = '.reader-composer .comment-editor'
  for (const mobile of [false, true]) {
    if (mobile) await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    else await page.cdp('Emulation.clearDeviceMetricsOverride')
    await page.goto(`${base}/read/b1/b1-c1?p=${mobile ? 3 : 4}`)
    await page.waitForSelector(field)
    await page.snapshot()
    await page.click(field)
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText('测试')
    await page.keyboard.press('ArrowLeft')
    const reference = await page.evaluate(selector => {
      const caret = getSelection().getRangeAt(0).getBoundingClientRect()
      const line = document.querySelector(selector + ' p').getBoundingClientRect()
      const style = document.createElement('style')
      style.textContent = '.comment-editor [data-face-caret]::after { background-color: magenta !important; animation: none !important }'
      document.head.append(style)
      return { top: Math.round(caret.top - line.top), height: caret.height }
    }, field)
    assert.ok(reference.height > 0)
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
    async function insertFace(label) {
      await page.snapshot()
      await page.click('.reader-composer button[aria-label="插入表情"]')
      await page.waitForSelector('.comment-faces img')
      await page.snapshot()
      await page.click(`.comment-faces button[aria-label="${label}"]`)
      await page.waitForFunction(() => !document.querySelector('.comment-faces'))
    }
    await insertFace('可爱')
    for (const scenario of ['after', 'before', 'mixed', 'pair-end', 'between']) {
      const side = ['before', 'mixed'].includes(scenario) ? 'before' : 'after'
      if (scenario === 'before' || scenario === 'between') await page.keyboard.press('ArrowLeft')
      if (scenario === 'mixed') await page.keyboard.insertText('测试')
      if (scenario === 'pair-end') {
        await page.keyboard.press('ArrowRight')
        await insertFace('滑稽')
      }
      await page.waitForSelector(`${field}:focus [data-face-caret="${side}"]`)
      const region = await page.evaluate(async selector => {
        const line = document.querySelector(selector + ' p').getBoundingClientRect()
        const face = document.querySelector(selector + ' [data-face-caret]')
        const anchors = [face]
        const sibling = face.nextSibling
        const next = sibling?.matches?.('.ProseMirror-separator') ? sibling.nextSibling : sibling
        if (face.dataset.faceCaret === 'after' && next?.matches?.('.comment-face-anchor')) anchors.push(next)
        const images = await Promise.all(anchors.map(async anchor => {
          const image = anchor.querySelector('img')
          await image.decode()
          const { left, right } = image.getBoundingClientRect()
          return { left, right, after: anchor.dataset.faceCaret === 'after' }
        }))
        return { left: Math.round(line.left) - 2, top: Math.round(line.top), width: Math.round(line.width) + 4, height: Math.round(line.height), images }
      }, field)
      assert.equal(region.images.length, scenario === 'between' ? 2 : 1, scenario)
      const path = await page.screenshot()
      console.log(`caret:${JSON.stringify({ label: `${mobile ? 'mobile' : 'desktop'}-${scenario}`, path, ...region, reference })}`)
    }
    await page.keyboard.press('Shift+ArrowRight')
    await page.waitForSelector(`${field} [data-face-caret]`, { state: 'hidden' })
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
  }
  await page.cdp('Emulation.clearDeviceMetricsOverride')
}
