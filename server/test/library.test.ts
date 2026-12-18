import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import type { ChapterRow } from '../src/types.ts'

test('阅读与发现：旧收藏、分组、单本静音、跨用户隔离、真实修订、回收和清除历史', async context => {
  const root = mkdtempSync(path.join(tmpdir(), 'novel-library-'))
  Object.assign(process.env, { DB_FILE: path.join(root, 'test.db'), UPLOAD_DIR: path.join(root, 'uploads'), AUTO_SEED: 'false', NODE_ENV: 'test' })
  const { closeDatabase, run, get, count } = await import('../src/db/client.ts')
  context.after(() => { closeDatabase(); rmSync(root, { recursive: true, force: true }) })
  const { publicUser, findUserById } = await import('../src/lib/auth.ts')
  const { trackChapterView } = await import('../src/services/catalog.service.ts')
  const { publishChapter } = await import('../src/services/social.service.ts')
  const { updateChapter, editableChapter } = await import('../src/services/creator.service.ts')
  const { bootstrap, setShelf, updateShelf, library, libraryBooks, readingStats, personalDiscovery, clearHistory, listHistory } = await import('../src/services/me.service.ts')
  run(`INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES
    ('author','作者','author','author','','',''),('reader','读者','reader','reader','','',''),('other','他人','other','reader','','','')`)
  const author = publicUser(findUserById('author')!)
  const reader = publicUser(findUserById('reader')!)
  const other = publicUser(findUserById('other')!)
  for (const id of ['book','recommend','private']) {
    run(`INSERT INTO books(id,title,author,author_id,category,updated_at,created_at) VALUES(?,?,'作者','author','幻想','','')`, id, id)
    publishChapter(author,id,{ title:'第一章', content:'这是第一章' })
  }
  run("UPDATE books SET visibility='private' WHERE id='private'")
  run("INSERT INTO shelf_items(user_id,book_id,added_at) VALUES('reader','book','')")
  run("INSERT INTO book_tags(book_id,tag) VALUES('book','幻想')")
  run("INSERT INTO follows(follower_id,following_id,created_at) VALUES('reader','author',''),('other','author','')")
  assert.equal(bootstrap(reader.id).shelf[0]!.readingState,'planned')
  assert.equal(bootstrap(reader.id).shelf[0]!.notify,true)
  assert.throws(() => updateShelf(other,'book',{notify:false}),{code:'SHELF_ITEM_NOT_FOUND'})
  for (const bad of [{groupName:'x'.repeat(25)}, {notify:'false'}, {readingState:'completed'}, {userId:'other'}, {}]) {
    assert.throws(() => updateShelf(reader,'book',bad), {code:'INVALID_SHELF_PREFS'})
  }
  updateShelf(reader,'book',{groupName:' 睡前 ',notify:false})
  updateShelf(reader,'book',{readingState:'finished'})
  assert.equal(setShelf(reader,'book',true).item!.notify,false)
  assert.equal(bootstrap(reader.id).shelf[0]!.groupName,'睡前')
  assert.deepEqual(libraryBooks(reader.id)[0]!.tags,['幻想'])
  publishChapter(author,'book',{title:'第二章',content:'这是第二章'})
  const notifications = (user:string) => count("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND type='update'",user)
  assert.equal(notifications(reader.id),0)
  assert.equal(notifications(other.id),1)
  updateShelf(reader,'book',{notify:true})
  publishChapter(author,'book',{title:'第三章',content:'这是第三章'})
  assert.equal(notifications(reader.id),1)
  const chapter = () => get<ChapterRow>("SELECT * FROM chapters WHERE book_id='book' AND chapter_index=0")!
  trackChapterView(chapter(),reader)
  trackChapterView(chapter(),reader)
  const shelfItem = () => library(reader.id).shelf[0]!
  assert.equal(shelfItem().unread,2)
  assert.equal(shelfItem().readingState,'finished')
  assert.equal(readingStats(reader.id).openedChapters,1)
  assert.equal(readingStats(reader.id).openedWords,5)
  assert.equal(personalDiscovery(reader.id).resume!.chapterId,chapter().id)
  assert.deepEqual(personalDiscovery(reader.id).picks.map(entry => entry.id), ['recommend'])
  assert.deepEqual(personalDiscovery(other.id),{resume:null,picks:[]})
  const current = editableChapter(author,chapter().id)
  updateChapter(author,chapter().id,{title:'第一章',content:'这是修订内容',baseVersion:current.updatedAt})
  assert.equal(shelfItem().revised,1)
  assert.equal(shelfItem().revisedChapterId,chapter().id)
  trackChapterView(chapter(),reader)
  assert.equal(shelfItem().revised,0)
  run("UPDATE chapters SET status='recycled' WHERE id=?",chapter().id)
  assert.equal(listHistory(reader.id,reader,{page:1,pageSize:20,offset:0}).items[0]!.chapterId,null)
  assert.equal(library(reader.id).progress.length,0)
  assert.equal(personalDiscovery(reader.id).resume,null)
  run("UPDATE chapters SET status='published' WHERE id=?",chapter().id)
  assert.equal(clearHistory(reader.id).deleted,1)
  assert.equal(readingStats(reader.id).openedChapters,0)
  assert.equal(library(reader.id).progress.length,1)
  assert.equal(personalDiscovery(reader.id).resume,null)
  setShelf(reader,'book',false)
  assert.equal(count('SELECT COUNT(*) AS n FROM shelf_preferences'),0)
  assert.equal(get('PRAGMA foreign_key_check'),undefined)
})
