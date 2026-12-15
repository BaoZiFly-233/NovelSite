import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const origin = 'https://haifengtuan.com'
const httpTimeoutMs = Math.max(1000, Number(process.env.HF_HTTP_TIMEOUT_MS) || 45000)
const directory = process.argv[2] ? path.resolve(process.argv[2]) : await mkdtemp(path.join(tmpdir(), 'haifeng-public-'))
console.log(directory)
const cache = path.join(directory, 'pages')
const uploads = path.join(directory, 'uploads')
await mkdir(cache, { recursive: true })
await mkdir(uploads, { recursive: true })
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const uuid = value => /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(value)

async function download(route) {
  const destination = path.join(cache, hash(route))
  try { return await readFile(destination) } catch (error) { if (error.code !== 'ENOENT') throw error }
  const response = await fetch(new URL(route, origin), { redirect: 'error', signal: AbortSignal.timeout(httpTimeoutMs) })
  assert.equal(response.status, 200, `${route}: ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  await writeFile(destination, bytes)
  return bytes
}

async function image(route) {
  const bytes = await download(route)
  const result = await sharp(bytes, { limitInputPixels: 60000000 }).rotate().webp({ quality: 92 }).toBuffer({ resolveWithObject: true })
  const digest = hash(result.data)
  await mkdir(path.join(uploads, digest.slice(0, 2)), { recursive: true })
  const key = `${digest.slice(0, 2)}/${digest}.webp`
  await writeFile(path.join(uploads, key), result.data)
  return { url: `/uploads/${key}`, width: result.info.width, height: result.info.height }
}

function streamFromPage(html) {
  return [...html.matchAll(/self\.__next_f\.push\((\[1,.*?\])\)<\/script>/gs)].map(match => JSON.parse(match[1])[1]).join('')
}

function dataFromPage(html, field, id) {
  const stream = streamFromPage(html)
  let result
  for (const line of stream.split('\n')) {
    if (!line.includes(`"${field}":{`)) continue
    JSON.parse(line.slice(line.indexOf(':') + 1), (key, value) => {
      if (key === field && value?.id === id) result = value
      return value
    })
  }
  assert.ok(result, `Missing ${field} ${id}`)
  return result
}

async function chapter(id, workId) {
  assert.ok(uuid(id))
  const row = dataFromPage((await download(`/read/${id}`)).toString(), 'content', id)
  assert.equal(row.workId, workId)
  assert.ok(row.paragraphs.length && !row.paused)
  for (const paragraph of row.paragraphs) {
    assert.ok(typeof paragraph.text === 'string' && !/^\$[a-f\d]+$/.test(paragraph.text), `Unresolved paragraph in ${id}`)
  }
  for (const picture of row.illustrations ?? []) {
    assert.ok(uuid(picture.assetId))
    Object.assign(picture, await image(`/api/v1/assets/${picture.assetId}`))
  }
  return row
}

async function work(id, updated) {
  assert.ok(uuid(id))
  const html = (await download(`/works/${id}`)).toString()
  const book = dataFromPage(html, 'work', id)
  assert.ok(uuid(book.authorId) && !book.offline && !book.paused && !book.isSuspended && book.status === 'published')
  const author = JSON.parse((await download(`/api/v1/authors/${book.authorId}`)).toString())
  assert.equal(author.name, book.authorName)
  assert.ok(author.works.some(item => item.id === id))
  assert.ok(author.bio == null || typeof author.bio === 'string')
  const ids = [...new Set([...html.matchAll(/href="\/read\/([a-f\d-]+)"/g)].map(match => match[1]))]
  assert.equal(ids.length, book.chapterCount, book.title)
  const chapters = []
  for (const chapterId of ids) chapters.push(await chapter(chapterId, id))
  chapters.sort((left, right) => left.sequence - right.sequence)
  assert.equal(new Set(chapters.map(item => item.sequence)).size, chapters.length)
  const cover = book.coverUrl ? await image(`/api/v1/works/${id}/cover`) : null
  console.log(book.title, book.categoryName, chapters.length, chapters.flatMap(item => item.illustrations ?? []).length)
  const guide = book.readingGuide
  const readingGuide = guide && {
    ...guide, cast: guide.cast.filter(person => chapters.some(item => item.sequence === person.debut)),
  }
  const guideChecked = !!guide && html.replace(/<!--.*?-->/gs, '').includes('收录资料已核查')
  return { ...book, readingGuide, guideChecked, authorBio: author.bio ?? '', updated, chapters, cover }
}

const home = (await download('/')).toString()
const cards = [...streamFromPage(home).matchAll(/"href":"\/works\/([a-f\d-]+)","className":"book-info"(.*?)"dateTime":"([^"]+)"/gs)]
const total = Number(home.replace(/<!--.*?-->/gs, '').match(/找到\s*(\d+)\s*部公开作品/)?.[1])
assert.ok(total && cards.length === total, `Expected ${total} public works, found ${cards.length}`)
const books = []
for (const [, id, , date] of cards) {
  const updated = new Date(date).toISOString()
  books.push(await work(id, updated))
}
assert.equal(new Set(books.map(item => item.id)).size, total)
await writeFile(path.join(directory, 'catalog.json'), JSON.stringify({ origin, books }))
console.log('Saved', books.length, 'books')
