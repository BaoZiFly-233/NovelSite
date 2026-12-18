import assert from 'node:assert/strict'

export async function checkHomeReveal({ page, visit, wait, observe }, mode) {
  await visit('/browse')
  await wait(() => document.querySelector('[data-site-tabs] a[href="/"]'))
  await observe()
  await page.evaluate(async () => {
    await document.fonts.ready
    const frame = document.querySelector('main')
    const trace = window.homeFrames = { width: frame.offsetWidth, widths: [], positions: [], reveals: [], blank: 0, done: false }
    const original = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      if (options?.id === 'hf-reveal' && this.matches('.book-face')) {
        trace.reveals.push([options.delay, frames.some(key => key.translate || key.scale || key.transform)])
      }
      return original.call(this, frames, options)
    }
    function sample() {
      const library = document.querySelector('#library')
      const featured = document.querySelector('.breeze-discovery')
      if (library && featured) {
        trace.widths.push(frame.offsetWidth)
        trace.positions.push([library, featured].map(section => Math.round(section.getBoundingClientRect().top + scrollY)))
        const card = featured.querySelector('.library-book')
        if (card && Number(getComputedStyle(card.querySelector('.book-face')).opacity) < .1 && Number(getComputedStyle(card, '::before').opacity) < .1) trace.blank++
        if (trace.positions.length > 3 && !document.activeViewTransition && !frame.getAnimations().length && !featured.querySelector('[data-book-fade]')) {
          trace.done = true
          Element.prototype.animate = original
          return
        }
      }
      requestAnimationFrame(sample)
    }
    document.querySelector('[data-site-tabs] a[href="/"]').click()
    requestAnimationFrame(sample)
  })
  await wait(() => window.homeFrames?.done)
  const trace = await page.evaluate(() => window.homeFrames)
  assert.ok(trace.widths.every(width => width === trace.width), '切回首页时外层容器宽度变化')
  assert.equal(new Set(trace.positions.map(position => position.join(','))).size, 1, '首页分类或精选位置跳动')
  assert.equal(trace.blank, 0, '骨架消失时书卡尚不可见')
  if (mode === 'off') assert.deepEqual(trace.reveals, [])
  else {
    assert.ok(trace.reveals.length >= 2 && trace.reveals.some(([delay]) => delay > 0))
    assert.ok(trace.reveals.every(([delay, moved]) => delay <= 180 && !moved), '书卡应在原位逐个渐入')
  }
  console.log('首页骨架、固定布局与渐入通过', mode, trace.positions.length)
}

export async function checkPersonalLayout({ page, wait, observe }) {
  await observe()
  await page.evaluate(() => {
    const original = window.fetch
    const gate = window.personalGate = {}
    const pending = new Promise(resolve => { gate.release = resolve })
    window.fetch = async (url, options) => {
      const response = await original(url, options)
      if (new URL(response.url).pathname === '/api/v1/me/discovery') {
        gate.ready = true
        await pending
      }
      return response
    }
    gate.restore = () => { window.fetch = original; gate.release() }
    document.querySelector('[data-site-tabs] a[href="/"]').click()
  })
  const layout = () => page.evaluate(() => {
    const shelf = document.querySelector('[aria-label="我的阅读"]')
    const library = document.querySelector('#library')
    const position = section => Math.round(section.getBoundingClientRect().top + scrollY)
    return [shelf.offsetHeight, position(library), position(document.querySelector('.breeze-discovery')), position(shelf) < position(library)]
  })
  let before
  try {
    await wait(() => window.personalGate.ready && !document.activeViewTransition && document.querySelector('[aria-label="我的阅读"][aria-busy="true"] [data-slot="skeleton"]'))
    before = await layout()
  } finally {
    await page.evaluate(() => window.personalGate.restore())
  }
  await wait(() => document.querySelector('[aria-label="我的阅读"] a[href^="/read/"]'))
  assert.equal(before[3], true)
  assert.deepEqual(await layout(), before, '续读数据到达后不能推开分类和精选')
  console.log('个人阅读区慢响应位置保持通过')
}

export async function checkNavigation({ page, visit, wait, observe }, mode) {
  await visit('/')
  await wait(expected => document.documentElement.dataset.motion === expected, mode === 'off' ? 'off' : 'full')
  await observe()
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo({ top: 180, behavior: 'instant' })
    const trace = window.slideProbe = { slides: [], lines: 0, layouts: [], errors: [], requests: performance.now() }
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      if (this.matches('[data-site-tabs] .selection-line')) trace.lines++
      if (this.matches('main')) trace.slides.push(['WAAPI', frames[0].transform, options.duration])
      return animate.call(this, frames, options)
    }
    if (!document.startViewTransition) return
    const native = document.startViewTransition.bind(document)
    document.startViewTransition = (...args) => {
      const source = document.querySelector('main').getBoundingClientRect()
      const transition = native(...args)
      void transition.ready.then(() => {
        for (const item of document.getAnimations()) {
          const { pseudoElement } = item.effect
          if (!pseudoElement?.startsWith('::view-transition')) continue
          if (pseudoElement.includes('(site-header)') || pseudoElement.includes('(root)')) trace.errors.push(pseudoElement)
          if (item.animationName === 'page-in') trace.slides.push(['native', item.effect.getKeyframes()[0].transform, item.effect.getTiming().duration])
          if (item.animationName !== 'page-out') continue
          const style = getComputedStyle(document.documentElement, pseudoElement.replace('-old(', '-group('))
          const matrix = new DOMMatrixReadOnly(style.transform)
          const offset = Math.max(Math.abs(matrix.m41 - source.x), Math.abs(matrix.m42 - source.y), Math.abs(parseFloat(style.width) - source.width))
          trace.layouts.push(Math.round(offset))
        }
      }, () => trace.errors.push('skipped'))
      return transition
    }
  })
  async function settled(path) {
    await wait(target => {
      const active = document.querySelector('[data-site-tabs] a[aria-current="page"]')
      const line = document.querySelector('[data-site-tabs] .selection-line')
      const main = document.querySelector('main')
      if (location.pathname !== target || active?.pathname !== target || !main || !line || line.hidden || document.activeViewTransition) return false
      if (line.getAnimations().length || main.getAnimations().length || document.documentElement.style.getPropertyValue('--route-time')) return false
      const mark = line.getBoundingClientRect()
      const item = active.getBoundingClientRect()
      return mark.width >= 24 && Math.abs(mark.x + mark.width / 2 - item.x - item.width / 2) < 1.5
    }, path)
  }
  for (const [path, action] of [['/browse'], ['/circle'], ['/browse', 'back'], ['/circle', 'forward']]) {
    await observe()
    await page.evaluate(([target, method]) => {
      if (method) history[method]()
      else document.querySelector('[data-site-tabs] a[href="' + target + '"]').click()
    }, [path, action])
    await settled(path)
  }
  const probe = await page.evaluate(() => ({ ...window.slideProbe, width: innerWidth }))
  const distance = Math.min(128, Math.max(32, probe.width * .1))
  assert.deepEqual(probe.errors, [], '顶栏和背景应当保持静止，转场不能被跳过')
  assert.equal(probe.lines, mode === 'off' ? 0 : 4)
  assert.deepEqual(probe.slides, mode === 'off' ? [] : [1, 1, -1, 1].map(direction => [
    mode, 'translateX(' + direction * distance + 'px)', direction === 1 ? 280 : 260,
  ]))
  if (mode === 'native') {
    assert.equal(probe.layouts.length, 4)
    assert.ok(probe.layouts.every(delta => delta <= 1), '旧画面位置或尺寸跳动：' + probe.layouts)
  }
  await observe()
  const previous = await page.evaluate(() => {
    const key = history.state.key
    document.querySelector('[data-site-tabs] a[aria-current]').click()
    return key
  })
  await wait(key => history.state.key !== key && !document.activeViewTransition, previous)
  assert.deepEqual(await page.evaluate(() => window.slideProbe.slides), probe.slides, '重复点击当前页不应重播')
  if (mode !== 'off') {
    await observe()
    await page.evaluate(async () => {
      window.slideProbe.requests = performance.now()
      for (const path of ['/shelf', '/creator', '/', '/browse', '/circle', '/shelf', '/creator', '/', '/browse', '/shelf']) {
        document.querySelector('[data-site-tabs] a[href="' + path + '"]').click()
        await new Promise(requestAnimationFrame)
      }
    })
    await settled('/shelf')
    const report = await page.evaluate(() => ({
      requests: performance.getEntriesByType('resource').filter(entry => entry.startTime >= window.slideProbe.requests && new URL(entry.name).pathname.endsWith('.data')).length,
      stale: document.querySelectorAll('[data-cover-return], [data-cover-transition], [data-cover-flight], [data-cover-target]').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }))
    assert.equal(report.stale, 0)
    assert.ok(report.overflow <= 0)
    assert.ok(report.requests <= 10, '切页时出现重复请求')
    console.log('连续十次切换后选中书架', mode, report)
  }
  console.log('方向、往返、同页和指示线通过', mode, probe.width)
}
