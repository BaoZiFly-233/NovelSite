import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

test('书库运营：分类与标签兼容、并发保护、精选公约与站务权限', async context => {
  const root = mkdtempSync(path.join(tmpdir(), 'novel-curation-'))
  Object.assign(process.env, { DB_FILE: path.join(root,'test.db'),UPLOAD_DIR: path.join(root,'uploads'),AUTO_SEED:'false', NODE_ENV:'test' })
  const { run, closeDatabase } = await import('../src/db/client.ts')
  context.after(() => { closeDatabase(); rmSync(root, { recursive: true, force: true }) })
  const { findUserById, publicUser } = await import('../src/lib/auth.ts')
  const { curation, updateCuration, editions, tagCounts } = await import('../src/services/curation.service.ts')
  const { createBook } = await import('../src/services/creator.service.ts')
  const { listBooks, homeFeedNormalized, bookTags } = await import('../src/services/catalog.service.ts')
  run(`INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES ('author','写手','author','author','','',''),('ops','运营','ops','reader','','','')`)
  run(`INSERT INTO staff_duties(user_id,duty,granted_at) VALUES('ops','operations','')`)
  const ops = publicUser(findUserById('ops')!)
  const author = publicUser(findUserById('author')!)
  assert.throws(() => curation(author), { code: 'FORBIDDEN' })
  const save = (input: Record<string,unknown>) => updateCuration(ops, { revision: curation(ops).revision, ...input }, '')
  const category = { kind: 'category', id: '太空歌剧', parent: '科幻', enabled: true, position: 1 }
  save(category)
  assert.throws(() => save({ ...category, revision: 0 }), { code: 'CURATION_CHANGED' })
  assert.throws(() => save({ ...category, id: '科幻', parent: '太空歌剧' }), { code: 'INVALID_CURATION' })
  const work = { title: '星光未眠', category: category.id, tags: ['星际','星海'], synopsis: '来自异乡的少女乘坐太空飞船穿越漫长星海，追寻心中故事的结尾。' }
  const book = createBook(author, work)
  save({ ...category,enabled: false })
  assert.throws(() => createBook(author, work), { code: 'INVALID_CATEGORY' })
  const page = { page: 1, pageSize: 10, offset: 0 }
  assert.equal(listBooks({ page, category: '科幻' }).total, 1)
  save({ kind: 'tag', tag: '星海', aliases: ['星际','远星'], groupName: '舞台' })
  assert.equal(tagCounts().find(row => row.tag === '星海')?.count, 1)
  assert.ok(!bookTags(book.id).includes('星际'))
  assert.equal(listBooks({ page, tags: ['远星','星际'] }).total, 1)
  assert.equal(listBooks({ page, excludeTags: ['远星'] }).total, 0)
  assert.throws(() => save({ kind: 'tag', tag: '星际', aliases: ['星海'] }), { code: 'INVALID_CURATION' })
  save({ kind: 'tag', tag: '星海', aliases: [] })
  assert.ok(bookTags(book.id).includes('星际'))
  const standard = { kind: 'standard',version:'V2',content:'第一条' }
  save(standard)
  assert.throws(() => save(standard), { code: 'INVALID_CURATION' })
  assert.deepEqual(editions().map(item => item.version), ['V2','V1.3'])
  run(`INSERT INTO booklists(id,title,creator_id,created_at,updated_at) VALUES('list','漫游星海','author','','')`)
  const pick = { kind: 'list', id: 'list', reason: '值得一读',position: 10 }
  assert.throws(() => save(pick), { code: 'INVALID_CURATION' })
  run(`INSERT INTO booklist_items(list_id,book_id) VALUES('list',?)`, book.id)
  save(pick)
  assert.equal(homeFeedNormalized().selections[0]?.title,'漫游星海')
  run(`UPDATE books SET visibility='private' WHERE id=?`, book.id)
  assert.equal(homeFeedNormalized().selections.length,0)
  assert.equal(curation(ops).selections.length,1)
  run(`DELETE FROM staff_duties WHERE user_id='ops'`)
  assert.throws(() => updateCuration(ops, pick, ''), { code: 'FORBIDDEN' })
})
