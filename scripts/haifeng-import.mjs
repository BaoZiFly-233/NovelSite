import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync, copyFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { SCHEMA } from '../server/src/db/schema.ts'

const args = process.argv.slice(2)
const sourceArg = args.find((value, index) => !value.startsWith('--') && args[index - 1] !== '--out')
const outIndex = args.indexOf('--out')
const outDir = outIndex >= 0 ? args[outIndex + 1] : undefined
if (!sourceArg) throw new Error('缺少快照目录参数')
const source = path.resolve(sourceArg)
const { origin, books } = JSON.parse(readFileSync(path.join(source, 'catalog.json'), 'utf8'))
assert.equal(origin, 'https://haifengtuan.com')
assert.ok(books.length)
const directory = outDir ? path.resolve(outDir) : mkdtempSync(path.join(tmpdir(), 'haifeng-library-'))
if (outDir) mkdirSync(directory, { recursive: true })
const db = new DatabaseSync(path.join(directory, 'library.db'))
db.exec(SCHEMA)

// 封面缩略图必须和全图一起进入快照；封面 DTO 的 coverThumbUrl 依赖
// <hash>-480.webp 存在，否则客户端会先请求 404 再回退，转场快照也会空白。
for (const url of new Set(books.flatMap(book => book.cover?.url ? [book.cover.url] : []))) {
  const match = /^\/uploads\/([a-f0-9]{2})\/([a-f0-9]{64})\.webp$/.exec(url)
  assert.ok(match && match[2].startsWith(match[1]))
  const bytes = readFileSync(path.join(source, url))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), match[2])
  const thumbnail = await sharp(bytes, { limitInputPixels: 60000000 }).rotate()
    .resize({ width: 480, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()
  mkdirSync(path.join(directory, 'uploads', match[1]), { recursive: true })
  writeFileSync(path.join(directory, url.replace(/\.webp$/, '-480.webp')), thumbnail)
}
const authors = new Map()
const photos = new Set()
const insert = (sql, ...args) => db.prepare(sql).run(...args)

function asset(url) {
  if (!url) return null
  const match = /^\/uploads\/([a-f0-9]{2})\/([a-f0-9]{64})\.webp$/.exec(url)
  assert.ok(match && match[2].startsWith(match[1]))
  if (!photos.has(url)) {
    const file = path.join(source, url)
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), match[2])
    mkdirSync(path.join(directory, 'uploads', match[1]), { recursive: true })
    copyFileSync(file, path.join(directory, url))
    photos.add(url)
  }
  return url
}

db.exec('BEGIN IMMEDIATE')
try {
  for (const book of books) {
    const { id, title, authorId, authorName, categoryName, updated, chapters } = book
    assert.equal(chapters.length, book.chapterCount)
    if (!authors.has(authorId)) {
      insert(`INSERT INTO users(id,name,handle,role,bio,joined_at,created_at,updated_at) VALUES(?,?,?,'author',?,?,?,?)`,
        authorId, authorName, `hf_${authorId.slice(0, 12)}`, book.authorBio ?? '', updated, updated, updated)
      authors.set(authorId, authorName)
    }
    assert.equal(authors.get(authorId), authorName)
    const comic = book.type === 'comic' || id === 'a7965e07-5931-43b1-9181-31bef7023c36'
    const images = chapters.reduce((total, chapter) => total + (chapter.illustrations?.length ?? 0), 0)
    const format = comic ? 'comic' : images ? 'illustrated' : 'novel'
    const words = comic ? 0 : chapters.reduce((total, chapter) => total + chapter.wordCount, 0)
    insert(`INSERT INTO books(id,title,author,author_id,category,status,word_count,chapters_count,synopsis,updated_at,created_at,cover_url)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, id, title, authorName, authorId, categoryName ?? '未分类',
      book.serialState === 'completed' ? 'done' : 'serial', words / 10000, chapters.length, book.synopsis, updated, updated, asset(book.cover?.url))
    insert('UPDATE books SET format = ?, page_count = ? WHERE id = ?', format, comic ? images : 0, id)
    for (const tag of new Set(book.tags)) {
      insert('INSERT INTO book_tags(book_id,tag) VALUES(?,?)', id, tag)
    }
    for (const [index, chapter] of chapters.entries()) {
      assert.equal(chapter.workId, id)
      const { paragraphs, illustrations = [] } = chapter
      const pictures = illustrations.map(picture => {
        const anchor = paragraphs.findIndex(item => item.id === picture.anchorId)
        assert.ok(anchor >= 0 && ['before', 'after'].includes(picture.position))
        return { anchor, position: picture.position, url: asset(picture.url), caption: picture.caption,
          width: picture.width, height: picture.height, sizePercent: picture.sizePercent, align: picture.align }
      })
      if (comic) {
        pictures.sort((left, right) => left.anchor - right.anchor)
        assert.ok(pictures.length && pictures.length === paragraphs.length && pictures.every((picture, offset) => picture.anchor === offset), chapter.title)
      }
      insert(`INSERT INTO chapters(id,book_id,chapter_index,title,volume,word_count,page_count,published_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`,
        chapter.id, id, index, chapter.title, chapter.volume?.trim() ?? '', comic ? 0 : chapter.wordCount, comic ? pictures.length : 0, updated, updated)
      if (pictures.length) insert('INSERT INTO chapter_art(chapter_id, pictures) VALUES(?,?)', chapter.id, JSON.stringify(pictures))
      const paragraph = db.prepare('INSERT INTO paragraphs(chapter_id,para_index,content) VALUES(?,?,?)')
      paragraphs.forEach((item, offset) => paragraph.run(chapter.id, offset, item.text))
    }
    const guide = book.readingGuide
    if (guide) {
      assert.ok(Number.isInteger(guide.count) && guide.count >= guide.cast.length, title)
      insert(`INSERT INTO reading_guides(book_id,route,source,heroine_count,pace,relations,checked) VALUES(?,?,?,?,?,?,?)`,
        id, guide.route, guide.source, guide.count, guide.pace ?? '', guide.relations ?? '', book.guideChecked === true ? 1 : 0)
      for (const person of guide.cast) {
        const debut = chapters.find(item => item.sequence === person.debut)
        if (!debut) continue
        const personId = createHash('sha256').update(JSON.stringify([id, person.name, debut.id])).digest('hex')
        insert('INSERT INTO guide_characters(id,book_id,name,traits,chapter_id) VALUES(?,?,?,?,?)',
          personId, id, person.name, person.traits ?? '', debut.id)
      }
    }
  }
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  db.exec('COMMIT')
} catch (error) {
  db.exec('ROLLBACK')
  throw error
} finally { db.close() }
console.log(directory, books.length, 'works', authors.size, 'authors', photos.size, 'assets')
