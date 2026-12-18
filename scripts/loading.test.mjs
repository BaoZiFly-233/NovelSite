import assert from 'node:assert/strict'
import { test } from 'node:test'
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
