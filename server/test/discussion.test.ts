import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import type { AuthUser } from '../src/types.ts'

const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-discussion-'))
let database: typeof import('../src/db/client.ts')
let social: typeof import('../src/services/social.service.ts')
let creator: typeof import('../src/services/creator.service.ts')

before(async () => {
  process.env.DB_FILE = path.join(directory, 'discussion.db')
  database = await import('../src/db/client.ts')
  social = await import('../src/services/social.service.ts')
  creator = await import('../src/services/creator.service.ts')
  database.db.exec(`
    INSERT INTO users(id, name, handle, role, joined_at, created_at, updated_at) VALUES('writer', '作者', 'writer', 'author', '', '', '');
    INSERT INTO books(id, title, author, author_id, category, updated_at, created_at) VALUES('book', '作品', '作者', 'writer', '轻小说', '', '');
    INSERT INTO chapters(id, book_id, chapter_index, title, published_at, updated_at) VALUES('chapter', 'book', 1, '第一章', '', '');
    INSERT INTO paragraphs(chapter_id, para_index, content) VALUES('chapter',0,'海风'),('chapter',1,'入夜'),('chapter',2,'灯火');
  `)
})

after(() => {
  database?.closeDatabase()
  rmSync(directory, { recursive: true, force: true })
})

test('书库的小说筛选包含插画小说，漫画单独计数', async () => {
  const { listBooks } = await import('../src/services/catalog.service.ts')
  const { db } = database
  db.exec(`INSERT INTO books(id,title,author,author_id,category,updated_at,created_at,format) VALUES
    ('art','插画作品','作者','writer','轻小说','','','illustrated'),
    ('comic','漫画作品','作者','writer','轻小说','','','comic')`)
  const page = { page: 1, pageSize: 10, offset: 0, limit: 10 }
  const novels = listBooks({ page, format: 'novel' })
  assert.deepEqual(novels.items.map(book => book.id).sort(), ['art', 'book'])
  assert.equal(novels.total, 2)
  assert.deepEqual(listBooks({ page, format: 'comic' }).items.map(book => book.id), ['comic'])
})

test('一万条直属回复只取两条预览，逐页读取，通知只补齐祖先', () => {
  database.db.exec(`
    INSERT INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at, chapter_id)
      VALUES('root','chapter','chapter','writer','主评','2026','2026','chapter');
    WITH RECURSIVE seq(num) AS (SELECT 1 UNION ALL SELECT num+1 FROM seq WHERE num < 10000)
    INSERT INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at, chapter_id, reply_to_id)
      SELECT printf('child%05d',num),'chapter','chapter','writer','回复','2026','2026','chapter','root' FROM seq;
  `)
  const options = { sort: 'hot' as const, limit: 10, offset: 0 }
  const first = social.discussionPage('chapter', 'chapter', null, options)
  assert.equal(first.total, 10001)
  assert.equal(first.items[0].replyCount, 10000)
  assert.deepEqual(first.previews.map(item => item.id), ['child00001', 'child00002'])
  assert.ok(JSON.stringify(first).length < 4096)
  const second = social.discussionPage('chapter', 'chapter', null, { ...options, parent: 'root', offset: 10 })
  assert.equal(second.items.length, 10)
  assert.equal(second.items[0].id, 'child00011')
  assert.equal(second.hasMore, true)
  const last = social.discussionPage('chapter', 'chapter', null, { ...options, parent: 'root', offset: 9990 })
  assert.equal(last.hasMore, false)
  const focus = social.discussionPage('chapter', 'chapter', null, { ...options, focus: 'child10000' })
  assert.deepEqual(focus.path.map(item => item.id), ['root', 'child10000'])
})

test('章节改稿时移动段评、回复、置顶和通知，原段删除后保留讨论并支持恢复', () => {
  const { db, get } = database
  const author = { id: 'writer', role: 'author', status: 'active' } as AuthUser
  const edit = (content: string) => creator.updateChapter(author, 'chapter', { content })
  db.exec(`
    INSERT INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at, book_id, chapter_id, para_index, reply_to_id)
      VALUES('para','paragraph','chapter:1','writer','主评','','','book','chapter',1,NULL),
            ('reply','paragraph','chapter:1','writer','回复','','','book','chapter',1,'para'),
            ('light','paragraph','chapter:2','writer','灯火','','','book','chapter',2,NULL);
    INSERT INTO paragraph_comment_pins(chapter_id, para_index, comment_id) VALUES('chapter',1,'para'),('chapter',2,'light');
    INSERT INTO notifications(id,user_id,type,title,link,book_id,created_at) VALUES('notice','writer','comment','通知','/read/book/chapter?p=1&comment=reply','book','');
  `)
  const link = () => get("SELECT link FROM notifications WHERE id = 'notice'")?.link
  edit('海风\n灯火\n入夜')
  assert.equal(link(), '/read/book/chapter?p=2&comment=reply')
  assert.equal(get("SELECT para_index FROM paragraph_comment_pins WHERE comment_id = 'para'")?.para_index, 2)
  assert.equal(get("SELECT target_id FROM comments WHERE id = 'light'")?.target_id, 'chapter:1')
  edit('海风\n灯火')
  assert.equal(link(), '/read/book/chapter?comment=reply')
  const moved = social.discussionPage('chapter', 'chapter', null, { sort: 'new', offset: 0, limit: 5, focus: 'reply' })
  assert.deepEqual(moved.path.map(item => item.originalParagraph), [2, 2])
  edit('入夜\n海风\n灯火')
  assert.equal(link(), '/read/book/chapter?p=0&comment=reply')
  assert.equal(get("SELECT COUNT(*) AS n FROM comments WHERE target_id = 'chapter:0'")?.n, 2)
  edit('海风\n入夜\n海风\n入夜\n海风')
  assert.equal(get("SELECT target_type FROM comments WHERE id = 'para'")?.target_type, 'chapter')
})
