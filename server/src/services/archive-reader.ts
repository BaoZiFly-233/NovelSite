import { posix } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { Unzip, UnzipInflate } from 'fflate'
import { SaxesParser, type SaxesTagPlain } from 'saxes'
import type { Illustration } from '../../../shared/contracts/reader.ts'

interface Entry { title: string; content: string; illustrations?: Illustration[] }
const files = new Map<string, Uint8Array>()
const source = new Uint8Array(workerData.buffer)
const images = new Map<string, Uint8Array>()
const limit = 24 * 1024 * 1024
let total = 0
let count = 0

function invalid(): never { throw new Error('INVALID_ARCHIVE') }
function local(name: string) {
  if (!name || name.length > 512 || /[\\:\p{Cc}]/u.test(name) || name.startsWith('/') || name.split('/').includes('..')) invalid()
  return posix.normalize(name)
}
function resolve(base: string, href: string) {
  const path = decodeURIComponent(href.split('#')[0]!)
  if (!path || path.startsWith('/')) invalid()
  return local(posix.join(posix.dirname(base), path))
}

const unzip = new Unzip(file => {
  const name = local(file.name)
  if (++count > 1600 || files.has(name) || (file.originalSize ?? 0) > limit || ![0,8].includes(file.compression)) invalid()
  const chunks: Uint8Array[] = []
  let length = 0
  file.ondata = (error, chunk, last) => {
    if (error) invalid()
    total += chunk.length
    length += chunk.length
    if (total > limit || length > 8 * 1024 * 1024) invalid()
    chunks.push(chunk)
    if (last && !name.endsWith('/')) {
      if (file.originalSize !== undefined && length !== file.originalSize) invalid()
      files.set(name, Buffer.concat(chunks))
    }
  }
  file.start()
})
unzip.register(UnzipInflate)
for (let offset = 0; offset < source.length; offset += 4096) unzip.push(source.subarray(offset, offset + 4096), offset + 4096 >= source.length)

function text(name: string) {
  const bytes = files.get(name)
  if (!bytes) invalid()
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

function image(path: string) {
  const bytes = files.get(path)
  if (!bytes || !/\.(webp|png|jpe?g)$/i.test(path) || !bytes.length) invalid()
  images.set(path, bytes)
  if (images.size > 120) invalid()
  return path
}

function tagName(tag: SaxesTagPlain) { return tag.name.split(':').at(-1)!.toLowerCase() }
function xml(path: string, open: (name: string, attrs: Record<string, string>) => void, close?: (name: string) => void, append?: (value: string) => void) {
  const parser = new SaxesParser({ xmlns: false })
  let depth = 0
  parser.on('doctype', value => { if (value.trim().toLowerCase() !== 'html') invalid() })
  parser.on('opentag', tag => { if (++depth > 120) invalid(); open(tagName(tag), tag.attributes) })
  parser.on('closetag', tag => { depth--; close?.(tagName(tag)) })
  if (append) { parser.on('text', append); parser.on('cdata', append) }
  parser.write(text(path)).close()
}

function xhtml(path: string, ordinal: number): Entry | null {
  const lines: string[] = []
  const illustrations: Illustration[] = []
  let body = false
  let hidden = 0
  let title = ''
  let line = ''
  let heading = false
  let capture = false
  let fallback = ''
  const flush = () => {
    const value = line.replace(/\s+/g, ' ').trim()
    if (value) {
      if (heading && !title) title = value
      else lines.push(value)
    }
    line = ''
  }
  const block = /^(p|br|h[1-6]|div|li|blockquote|section|article|figure)$/
  xml(path, (name, attrs) => {
    if (name === 'title') capture = true
    if (name === 'body') body = true
    if (!body) return
    if (hidden || /^(script|style|nav|figcaption|noscript)$/.test(name)) { hidden++; return }
    if (block.test(name)) flush()
    if (/^h[1-6]$/.test(name)) heading = true
    if (name === 'img' || name === 'image') {
      flush()
      const url = image(resolve(path, attrs.src ?? attrs['xlink:href'] ?? attrs.href ?? ''))
      const before = lines.length === 0 || attrs['data-position'] === 'before'
      const anchor = before ? lines.length : lines.length - 1
      const align = attrs['data-align'] === 'left' || attrs['data-align'] === 'right' ? attrs['data-align'] : 'center'
      const rawWidth = Number(attrs['data-width'])
      const sizePercent = Number.isFinite(rawWidth) && rawWidth > 0 ? Math.min(100, Math.max(10, Math.round(rawWidth))) : 100
      illustrations.push({ url, anchor, align, sizePercent, position: before ? 'before' : 'after',
        caption: (attrs.alt ?? '').slice(0, 160), width: 0, height: 0 })
    }
  }, name => {
    if (name === 'title') capture = false
    if (hidden) { hidden--; return }
    if (body && block.test(name)) flush()
    if (/^h[1-6]$/.test(name)) heading = false
    if (name === 'body') { flush(); body = false }
  }, value => {
    if (capture) fallback += value
    if (body && !hidden) line += value
  })
  if (lines.length) {
    for (const item of illustrations) {
      if (item.anchor >= lines.length) {
        item.anchor = lines.length - 1
        item.position = 'after'
      } else if (item.anchor < 0) {
        item.anchor = 0
        item.position = 'before'
      }
    }
  } else {
    illustrations.length = 0
  }
  if (!lines.length) {
    if (illustrations.length) invalid()
    return null
  }
  return { title: title || fallback.trim() || '第 ' + ordinal + ' 章', content: lines.join('\n'), illustrations }
}

function epub(): Entry[] {
  let packageFile = ''
  xml('META-INF/container.xml', (name, attrs) => { if (name === 'rootfile' && !packageFile) packageFile = local(attrs['full-path']!) })
  const chapters = new Map<string, string>()
  const order: string[] = []
  xml(packageFile, (name, attrs) => {
    if (name === 'item' && attrs['media-type'] === 'application/xhtml+xml' && !attrs.properties?.split(/\s+/).includes('nav')) chapters.set(attrs.id!, resolve(packageFile, attrs.href!))
    if (name === 'itemref' && attrs.linear !== 'no') order.push(attrs.idref!)
  })
  if (order.length > 510 || new Set(order).size !== order.length) invalid()
  return order.flatMap((id, index) => {
    const filename = chapters.get(id)
    const section = filename && xhtml(filename, index + 1)
    return section ? [section] : []
  })
}

function backup(): Entry[] {
  const data = JSON.parse(text('book.json'))
  if (data?.version !== 1 || !Array.isArray(data.chapters) || data.book?.format === 'comic' || data.chapters.length > 500) invalid()
  return data.chapters.map((row: Entry) => ({ title: row.title, content: row.content,
    illustrations: (row.illustrations ?? []).map(item => ({ ...item, url: image(local(item.url)) })) }))
}

const chapters = workerData.epub || files.has('META-INF/container.xml') ? epub() : files.has('book.json') ? backup() : []
const documents = !chapters.length && !workerData.epub && !files.has('book.json') ? [...files.keys()]
  .filter(name => /\.(txt|md)$/i.test(name) && !name.startsWith('__MACOSX/')).sort((left, right) => left.localeCompare(right, 'zh-CN', { numeric: true }))
  .map(name => ({ name: posix.basename(name), bytes: files.get(name) })) : []
if (chapters.length + documents.length > 500 || !chapters.length && !documents.length) invalid()
parentPort?.postMessage({ chapters, images, documents })
