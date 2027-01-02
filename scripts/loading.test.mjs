import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveTurn } from '../src/lib/reader-turn.ts'
import { createReadPool, observeRequest } from '../src/lib/inflight.ts'

test('相同的公开读请求只在下载期间合并，取消其中一个订阅仍可读取其余结果', async () => {
  const read = createReadPool()
  const controller = new AbortController()
  const download = Promise.withResolvers()
  let requests = 0
  let shared
  const start = signal => {
    requests++
    shared = signal
    return download.promise
  }
  const first = read('/books?page=1', start, controller.signal)
  const second = read('/books?page=1', start)
  controller.abort()
  await assert.rejects(first, { name: 'AbortError' })
  assert.equal(requests, 1)
  assert.equal(shared.aborted, false)
  assert.equal(await read('/books?page=2', async () => 'other'), 'other')
  download.resolve('published')
  assert.equal(await second, 'published')
  assert.equal(await read('/books?page=1', async () => 'updated'), 'updated')
})

test('最后一个读者取消时中止请求；过期请求的清理不能删除替代请求', async () => {
  const read = createReadPool()
  const controller = new AbortController()
  const old = Promise.withResolvers()
  const current = Promise.withResolvers()
  let signal
  const request = read('catalog', source => { signal = source; return old.promise }, controller.signal)
  controller.abort()
  await assert.rejects(request, { name: 'AbortError' })
  assert.equal(signal.aborted, true)
  const next = read('catalog', () => current.promise)
  old.resolve('old')
  await old.promise
  const joined = read('catalog', () => assert.fail('不应第三次发起下载'))
  current.resolve('new')
  assert.deepEqual(await Promise.all([next, joined]), ['new', 'new'])
})

test('已取消的请求不下载，错误不缓存，重试读取最新值', async () => {
  const read = createReadPool()
  await assert.rejects(read('chapter', () => assert.fail('请求已经取消'), AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(read('chapter', async () => { throw new Error('offline') }), /offline/)
  assert.equal(await read('chapter', async () => 'recovered'), 'recovered')
})

test('取消一次翻章只取消等待，不打断已经发出的预取', async () => {
  const prefetch = Promise.withResolvers()
  const controller = new AbortController()
  const first = observeRequest(prefetch.promise, controller.signal)
  controller.abort()
  await assert.rejects(first, { name: 'AbortError' })
  const second = observeRequest(prefetch.promise)
  prefetch.resolve('next')
  assert.equal(await second, 'next')
})

function library(counts) {
  const chapters = counts.map((count, index) => ({ id: `chapter-${index}`, bookId: 'same-book', index: index * 3,
    illustrations: Array.from({ length: count }, () => ({})) }))
  const get = index => ({ chapter: chapters[index], book: { id: 'same-book' }, page: 0,
    navigation: { prev: chapters[index - 1], next: chapters[index + 1], total: chapters.length } })
  const reads = []
  const fetch = async id => {
    reads.push(id)
    return get(chapters.findIndex(chapter => chapter.id === id))
  }
  return { chapters, reads, get, fetch }
}

test('漫画跨话从末张进入首张，反向从首张退到末张，超出范围时停在实际边界', async () => {
  const { get, fetch } = library([3, 1, 5])
  const start = { ...get(0), page: 2 }
  const step = (from, offset) => resolveTurn(from, { pages: true, offset }, fetch, new AbortController().signal)
  const middle = await step(start, 1)
  assert.equal(middle.chapter.id, 'chapter-1')
  assert.equal(middle.page, 0)
  const last = await step(start, 20)
  assert.equal(last.chapter.id, 'chapter-2')
  assert.equal(last.page, 4)
  const previous = await step(last, -6)
  assert.deepEqual([previous.chapter.id, previous.page], ['chapter-0', 2])
  const first = await step(previous, -20)
  assert.deepEqual([first.chapter.id, first.page], ['chapter-0', 0])
})

test('同话跳页和正反按键抵消无需请求正文', async () => {
  const { get, reads, fetch } = library([5])
  const start = { ...get(0), page: 1 }
  const signal = new AbortController().signal
  assert.equal((await resolveTurn(start, { pages: true, offset: 0 }, fetch, signal)).page, 1)
  assert.equal((await resolveTurn(start, { pages: true, index: 4, offset: -1 }, fetch, signal)).page, 3)
  assert.deepEqual(reads, [])
})

test('小说跨目录页连翻只取落点正文，有缺号或退到开头也按已发布顺序定位', async () => {
  const { chapters, get, reads, fetch } = library(Array(230).fill(0))
  const pages = []
  const directory = async (book, anchor) => {
    assert.equal(book, 'same-book')
    const page = typeof anchor === 'number' ? anchor : Math.floor(chapters.findIndex(item => item.id === anchor) / 100) + 1
    pages.push(page)
    return { data: chapters.slice((page - 1) * 100, page * 100), meta: { total: chapters.length, page } }
  }
  const signal = new AbortController().signal
  const forward = await resolveTurn(get(92), { pages: false, offset: 20 }, fetch, signal, directory)
  assert.deepEqual(pages, [1, 2])
  assert.equal(forward.chapter.id, 'chapter-112')
  const first = await resolveTurn(forward, { pages: false, offset: -200 }, fetch, signal, directory)
  assert.equal(first.chapter.id, 'chapter-0')
  assert.deepEqual(reads, ['chapter-112', 'chapter-0'])
})

test('旧翻页取消后不能继续追读，跨作品和错章响应不能进入阅读器', async () => {
  const { get } = library([2, 3, 1])
  const controller = new AbortController()
  const step = { pages: false, offset: 2 }
  await assert.rejects(resolveTurn(get(0), step, async id => {
    assert.equal(id, 'chapter-1')
    controller.abort()
    return get(1)
  }, controller.signal), { name: 'AbortError' })
  await assert.rejects(resolveTurn(get(0), step, () => assert.fail('已取消'), controller.signal), { name: 'AbortError' })
  for (const response of [get(2), { ...get(1), book: { id: 'other' } }, { ...get(1), chapter: { ...get(1).chapter, bookId: 'other' } }]) {
    await assert.rejects(resolveTurn(get(0), step, async () => response, new AbortController().signal), /不匹配/)
  }
})
