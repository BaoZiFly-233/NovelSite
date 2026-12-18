import assert from 'node:assert/strict'

export async function checkComicTurns(page, chapter) {
  const route = new URL(chapter)
  assert.match(route.origin, /^http:\/\/hf-motion-[a-z0-9-]+\.localhost:\d+$/)
  assert.match(route.pathname, /^\/read\/[^/]+\/[^/]+$/)
  route.search = '?entry=start'
  const media = value => page.cdp('Emulation.setEmulatedMedia', {
    features: value ? [{ name: 'prefers-reduced-motion', value }] : [],
  })
  const wait = (predicate, param) => page.waitForFunction(predicate, param, { timeout: 7000 })
  const landed = index => wait(value => {
    const slide = document.querySelector('.comic-track figure:not([inert])')
    return Number(slide?.dataset.para) === value && slide.querySelector('img').naturalWidth > 0
  }, index)
  const next = async () => {
    await page.snapshot({ scope: 'full_page' })
    await page.click('loc=role:button[name="下一页"]')
  }
  const hold = async (index, fail = false) => page.evaluate(({ index, fail }) => {
    const group = document.querySelector('.comic-track')
    const images = [...group.querySelectorAll('img')]
    const source = group.querySelector('figure:not([inert]) img')
    const target = images[index]
    const decode = target.decode.bind(target)
    const trace = window.turnTrace = { rows: [], started: false, released: false, decoded: false }
    const gate = new Promise((resolve, reject) => {
      trace.release = () => {
        trace.released = true
        if (fail) reject(new Error('测试图片解码失败'))
        else resolve()
      }
    })
    target.decode = async () => {
      trace.started = true
      await gate
      await decode()
      trace.decoded = true
    }
    trace.reset = () => { trace.stop = true; delete target.decode }
    function sample() {
      const box = group.getBoundingClientRect()
      const frame = group.parentElement.getBoundingClientRect()
      const coverage = images.reduce((width, image) => {
        if (!image.naturalWidth || !image.hasAttribute('src') || Number(getComputedStyle(image).opacity) === 0) return width
        const rect = image.getBoundingClientRect()
        return width + Math.max(0, Math.min(frame.right, rect.right) - Math.max(frame.left, rect.left))
      }, 0)
      const active = group.querySelector('figure:not([inert])')
      trace.rows.push({
        x: box.x, height: box.height, y: scrollY, active: active?.dataset.para, original: !!source.naturalWidth,
        blank: coverage < frame.width - 1, decoded: trace.decoded, busy: !!document.querySelector('.chapter-nav [aria-busy="true"]'),
      })
      if (!trace.stop && trace.rows.length < 2000) requestAnimationFrame(sample)
    }
    sample()
  }, { index, fail })
  const report = () => page.evaluate(() => {
    const { rows, reset } = window.turnTrace
    reset()
    const waiting = rows.filter(row => !row.decoded)
    return {
      before: waiting.length,
      stable: waiting.every(row => row.x === rows[0].x && row.y === rows[0].y && row.height === rows[0].height
        && row.active === rows[0].active && row.original),
      blank: rows.filter(row => row.blank).length,
      offsets: new Set(rows.map(row => Math.round(row.x))).size,
      pending: waiting.some(row => row.busy),
    }
  })

  try {
    await media('no-preference')
    await page.goto(route.href)
    await wait(() => document.documentElement.dataset.hydrated === 'true' && document.documentElement.dataset.motion === 'full')
    await page.snapshot({ scope: 'full_page' })
    await landed(0)
    assert.ok(await page.evaluate(() => document.querySelectorAll('.comic-pages[data-mode=single] figure').length >= 3),
      '请使用至少包含三页的公开漫画章节和独立的预览域名')
    await hold(1)
    await next()
    await wait(() => window.turnTrace.started && window.turnTrace.rows.filter(row => row.busy).length >= 3)
    await page.evaluate(() => window.turnTrace.release())
    await landed(1)
    const slow = await report()
    assert.equal(slow.stable, true, '解码前画面、滚动位置、高度和页码必须稳定')
    assert.ok(slow.pending && slow.offsets > 2, '长等待需显示进度，随后平滑滑入')
    assert.equal(slow.blank, 0)
    await hold(2, true)
    await next()
    await wait(() => window.turnTrace.started)
    await page.evaluate(() => window.turnTrace.release())
    await wait(() => document.body.innerText.includes('已保留当前页'))
    await landed(1)
    const failed = await report()
    assert.ok(failed.stable && !failed.blank)
    await page.snapshot()
    await page.click('loc=role:button[name="重试"]')
    await landed(2)
    await hold(1)
    await page.keyboard.press('ArrowLeft')
    await wait(() => window.turnTrace.started)
    await page.keyboard.press('ArrowRight')
    await page.evaluate(() => window.turnTrace.release())
    await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    const cancelled = await report()
    assert.equal(cancelled.offsets, 1)
    assert.equal(cancelled.blank, 0)
    await media('reduce')
    await wait(() => document.documentElement.dataset.motion === 'off')
    await hold(1)
    await page.keyboard.press('ArrowLeft')
    await wait(() => window.turnTrace.started)
    await page.evaluate(() => window.turnTrace.release())
    await landed(1)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
    const reduced = await report()
    assert.ok(reduced.stable && reduced.offsets <= 2 && !reduced.blank, '关闭动效仍应等待解码并直接切换')
    console.log('漫画原页保留、延迟提示、失败重试、反向取消和减少动态效果通过', { slow, reduced })

    await media('no-preference')
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await page.goto(route.href)
    await wait(() => document.documentElement.dataset.hydrated === 'true' && document.querySelector('.comic-track')?.style.height)
    await landed(0)
    await page.snapshot({ scope: 'full_page' })
    assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth]), [390, 844, 390])
    const touch = async (horizontal, vertical) => {
      const point = await page.evaluate(() => {
        const image = document.querySelector('.comic-track figure:not([inert]) img')
        const rect = image.getBoundingClientRect()
        const x = Math.round(rect.left + rect.width * .76)
        const y = Math.round((Math.max(rect.top, 0) + Math.min(rect.bottom, innerHeight)) / 2)
        return { x, y, visible: document.elementFromPoint(x, y) === image }
      })
      assert.ok(point.visible, '触摸起点必须落在当前画页上，不能被评论面板遮挡')
      const dispatch = (type, fraction) => page.cdp('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x: point.x + horizontal * fraction, y: point.y + vertical * fraction, id: 1 }],
      })
      await dispatch('touchStart', 0)
      if (horizontal || vertical) {
        await dispatch('touchMove', .4)
        await dispatch('touchMove', 1)
      }
      await dispatch('touchEnd', 1)
    }
    await hold(1)
    await touch(-150, 0)
    await wait(() => window.turnTrace.started && window.turnTrace.rows.some(row => row.busy))
    await page.evaluate(() => window.turnTrace.release())
    await landed(1)
    const swipe = await report()
    assert.ok(swipe.stable && swipe.offsets > 2 && swipe.pending && !swipe.blank, '手机横滑也必须在解码完成后才平滑翻页')
    assert.equal(await page.evaluate(() => !!document.querySelector('.pswp')), false, '横滑不能误开图库')
    await wait(() => JSON.parse(localStorage.getItem('zhiyuan-guest-progress') ?? '{}')[location.pathname.split('/')[2]]?.paraIndex === 1)
    await page.goto(route.origin + route.pathname)
    await wait(() => document.documentElement.dataset.hydrated === 'true' && document.querySelector('.comic-track')?.style.height)
    await landed(1)
    await page.snapshot({ scope: 'full_page' })
    await touch(0, 0)
    await wait(() => document.activeElement?.closest('.pswp--open'))
    await page.snapshot()
    await page.click('loc=role:button[name="切换缩放"]')
    await wait(() => document.querySelector('.pswp--zoomed-in'))
    await page.snapshot()
    await page.keyboard.press('Escape')
    await wait(() => !document.querySelector('.pswp'))
    await landed(1)
    await page.snapshot({ scope: 'full_page' })
    const scrollable = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 4)
    await touch(0, -115)
    if (scrollable) await wait(() => scrollY > 0)
    await landed(1)
    assert.equal(await page.evaluate(() => !!document.querySelector('.pswp')), false, '纵向滑动不能误开图库')
    console.log('手机横滑、纵向滚动、等待、点击放大、缩放与恢复进度通过', swipe)
  } finally {
    await page.evaluate(() => window.turnTrace?.reset())
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false })
    await page.cdp('Emulation.clearDeviceMetricsOverride')
    await media(null)
  }
}
