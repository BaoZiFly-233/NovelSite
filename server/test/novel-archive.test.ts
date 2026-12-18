import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { unzipSync, zipSync } from 'fflate'

test('图文导入导出：公开稿隔离，图注、段落、私有插画和重复确认', async context => {
  const root = mkdtempSync(path.join(tmpdir(), 'novel-files-'))
  Object.assign(process.env, { DB_FILE: path.join(root, 'test.db'), UPLOAD_DIR: path.join(root, 'uploads'), AUTO_SEED: 'false', NODE_ENV: 'test' })
  const { closeDatabase, run, get } = await import('../src/db/client.ts')
  context.after(() => { closeDatabase(); rmSync(root, { recursive: true, force: true }) })
  const { publicUser, findUserById } = await import('../src/lib/auth.ts')
  const { saveDraft } = await import('../src/services/creator.service.ts')
  const { publishChapter } = await import('../src/services/social.service.ts')
  const { processImage } = await import('../src/services/upload.service.ts')
  const { exportNovel } = await import('../src/services/novel-export.service.ts')
  const { previewNovel, confirmNovel } = await import('../src/services/novel-import.service.ts')
  const { listManuscripts } = await import('../src/services/manuscript.service.ts')
  for (const name of ['writer','other','admin']) {
    run(`INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES(?,?,?,?,'','','')`, name, name, name, name === 'admin' ? 'admin' : 'author')
    run(`INSERT INTO books(id,title,author,author_id,category,updated_at,created_at) VALUES(?,'潮汐 & 星光',?,?,'科幻','','')`, name, name, name)
  }
  const author = publicUser(findUserById('writer')!)
  const admin = publicUser(findUserById('admin')!)
  const other = publicUser(findUserById('other')!)
  const image = await sharp({ create: { width: 80, height: 50, channels: 3, background: 'teal' } }).png().toBuffer()
  const asset = await processImage(image, author.id, 'comic')
  const illustration = { anchor: 1, position: 'before', url: asset.url, caption: '茶 & 海 <3', align: 'left', sizePercent: 70 }
  const content = '星星闪烁\n海风吹拂 <小镇>'
  publishChapter(author, 'writer', { title: '夏日', content, illustrations: [illustration] })
  saveDraft(author, 'writer', '未公开稿', '秘密正文', null, [])
  for (const unauthorized of [other, admin]) await assert.rejects(exportNovel(unauthorized, 'writer', 'zip'), { code: 'FORBIDDEN' })
  await assert.rejects(exportNovel(author, 'writer', 'exe'), { code: 'INVALID_FORMAT' })
  for (const format of ['txt', 'json']) {
    const text = Buffer.from((await exportNovel(author, 'writer', format)).data).toString()
    assert.match(text, /海风吹拂/)
    assert.doesNotMatch(text, /秘密正文/)
  }
  const file = (value: Uint8Array, name: string) => new File([Uint8Array.from(value)], name)
  const epub = (await exportNovel(author, 'writer', 'epub')).data
  assert.equal(Buffer.from(epub).subarray(30, 38).toString(), 'mimetype')
  assert.equal(Buffer.from(epub).readUInt16LE(8), 0)
  const book = file(epub, '小说.epub')
  assert.deepEqual(await previewNovel(book), [{ title: '夏日', content, imageCount: 1 }])
  assert.equal(get('SELECT COUNT(*) AS n FROM creator_manuscripts')?.n, 0)
  const request = { bookId: 'other', owner: 'other', file: book }
  await assert.rejects(confirmNovel(author, request, ''), { code: 'FORBIDDEN' })
  assert.deepEqual(await confirmNovel(admin, request, ''), { added: 1, skipped: 0 })
  assert.deepEqual(await confirmNovel(admin, request, ''), { added: 0, skipped: 1 })
  const restored = listManuscripts(other, 'other')[0]!.illustrations![0]!
  assert.notEqual(restored.url, asset.url)
  assert.deepEqual(restored, { ...illustration, url: restored.url, width: 80, height: 50 })
  const archive = (await exportNovel(author, 'writer', 'zip')).data
  assert.ok(unzipSync(archive)['images/0.webp']?.byteLength)
  const backup = file(archive, '备份.zip')
  assert.equal((await previewNovel(backup))[1]?.content, '秘密正文')
  assert.deepEqual(await confirmNovel(admin, { ...request, file: backup }, ''), { added: 1, skipped: 1 })
  assert.equal(get("SELECT COUNT(*) AS n FROM chapters WHERE book_id='other'")?.n, 0)
  const docs = zipSync({ '10.txt': Buffer.from('末章'), '2.md': Buffer.from('# 早晨\n日出') })
  assert.equal((await previewNovel(file(docs, '卷.zip')))[0]?.content, '日出')
  for (const data of [zipSync({ '../outside.txt': Buffer.from('正文') }), zipSync({ 'empty.bin': new Uint8Array() }), Buffer.from('invalid')]) {
    await assert.rejects(previewNovel(file(data, '文稿.zip')), { code: 'INVALID_ARCHIVE' })
  }
  run(`WITH RECURSIVE sequence(num) AS (VALUES(1) UNION ALL SELECT num+1 FROM sequence WHERE num<5001)
    INSERT INTO chapters(id,book_id,chapter_index,title,published_at,updated_at)
    SELECT 'chapter-'||num,'other',num,'长篇','','' FROM sequence`)
  await assert.rejects(exportNovel(other,'other','txt'),{code:'EXPORT_TOO_LARGE'})
})
