import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import type { AuthUser } from '../src/types.ts'

const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-reader-'))
let database: typeof import('../src/db/client.ts')
let reader: typeof import('../src/services/me.service.ts')
let profiles: typeof import('../src/services/user.service.ts')

before(async () => {
  process.env.DB_FILE = path.join(directory, 'reader.db')
  database = await import('../src/db/client.ts')
  reader = await import('../src/services/me.service.ts')
  profiles = await import('../src/services/user.service.ts')
})

after(() => {
  database?.closeDatabase()
  rmSync(directory, { recursive: true, force: true })
})

test('划线保存精确 UTF-16 区间，拒绝过期选区并级联清理锚点', () => {
    const { run, get } = database
    const { addNote, listNotes, updateNote, removeNote } = reader
    run(`INSERT INTO users(id, name, handle, joined_at, created_at, updated_at) VALUES('reader', '读者', 'reader', '', '', '')`)
    run(`INSERT INTO books(id, title, author, author_id, category, updated_at, created_at) VALUES('book', '作品', '读者', 'reader', '科幻', '', '')`)
    run(`INSERT INTO chapters(id, book_id, chapter_index, title, published_at, updated_at) VALUES('chapter', 'book', 0, '首章', '', '')`)
    const paragraph = '相同文字。🌙相同文字。'
    run('INSERT INTO paragraphs(chapter_id, para_index, content) VALUES(?, ?, ?)', 'chapter', 0, paragraph)
    const user = { id: 'reader' } as AuthUser
    const input = { bookId: 'book', chapterId: 'chapter', paraIndex: 0, text: '相同文字', thought: '' }
    const startOffset = paragraph.lastIndexOf(input.text)
    const note = addNote(user, { ...input, startOffset, endOffset: startOffset + input.text.length })
    assert.equal(note.startOffset, 7)
    assert.equal(note.endOffset, 11)
    assert.equal(listNotes(user.id).items[0]?.startOffset, 7)
    assert.equal(updateNote(user.id, String(note.id), '保留精确位置').startOffset, 7)
    for (const offsets of [
      { startOffset: -1, endOffset: 3 },
      { startOffset: 1, endOffset: 5 },
      { startOffset: 7, endOffset: 100 },
      { startOffset: 7 },
      { startOffset: 7.5, endOffset: 11 },
    ]) assert.throws(() => addNote(user, { ...input, ...offsets }), /划线位置已变化/)
    assert.equal(listNotes(user.id).total, 1)
    const legacy = addNote(user, input)
    assert.equal(legacy.startOffset, null)
    removeNote(user.id, String(note.id))
    assert.equal(get('SELECT * FROM note_anchors WHERE note_id = ?', String(note.id)), undefined)
    assert.equal(listNotes(user.id).total, 1)
})

test('个人主页仅公开白名单横幅和真实公开总数，保留其它设置私密性', () => {
  const { run } = database
  run(`INSERT INTO users(id, name, handle, joined_at, created_at, updated_at, followers_count, following_count) VALUES('profile', '主页', 'profile', '', '', '', 999, 999), ('visitor', '访客', 'visitor', '', '', '', 0, 0)`)
  run(`INSERT INTO books(id, title, author, author_id, category, updated_at, created_at, visibility) VALUES('public', '作品', '主页', 'profile', '科幻', '', '', 'public'), ('private', '私稿', '主页', 'profile', '科幻', '', '', 'private')`)
  run(`INSERT INTO booklists(id, title, creator_id, created_at, updated_at, status) VALUES('visible-list', '书单', 'profile', '', '', 'visible'), ('hidden-list', '隐藏', 'profile', '', '', 'deleted')`)
  run(`INSERT INTO reviews(id, book_id, author_id, title, content, rating, created_at, updated_at, likes, status) VALUES('visible-review', 'public', 'profile', '书评', '内容', 5, '', '', 3, 'visible'), ('hidden-review', 'public', 'profile', '隐藏', '内容', 5, '', '', 900, 'deleted')`)
  run(`INSERT INTO posts(id, author_id, content, created_at, updated_at, likes, status) VALUES('visible-post', 'profile', '帖子', '', '', 4, 'visible'), ('hidden-post', 'profile', '隐藏', '', '', 900, 'deleted')`)
  run(`INSERT INTO comments(id, target_type, target_id, author_id, content, created_at, updated_at, likes, status) VALUES('visible-comment', 'post', 'visible-post', 'profile', '评论', '', '', 5, 'visible'), ('hidden-comment', 'post', 'visible-post', 'profile', '隐藏', '', '', 900, 'deleted')`)
  run(`INSERT INTO follows(follower_id, following_id, created_at) VALUES('visitor', 'profile', ''), ('profile', 'visitor', '')`)
  const { getUser } = profiles
  for (const banner of ['coast', 'summer', 'cafe', 'books']) {
    reader.updateSettings('profile', { ui: { profileBanner: banner, secret: 'private-setting', notifications: { email: true } }, reader: { fontSize: 24 } })
    const profile = getUser('profile')
    assert.equal(profile.profileBanner, banner)
    assert.equal(profile.followers, 1)
    assert.equal(profile.following, 1)
    assert.deepEqual(profile.stats, { books: 1, booklists: 1, comments: 1, posts: 1, reviews: 1, likesReceived: 12 })
    assert.equal(JSON.stringify(profile).includes('private-setting'), false)
    assert.equal('ui' in profile || 'reader' in profile || 'settings' in profile, false)
    assert.equal(reader.getSettings('profile').ui.secret, 'private-setting')
  }
  for (const banner of ['../../outside', '/breeze/coast.webp', { secret: true }, null, 42]) {
    reader.updateSettings('profile', { ui: { profileBanner: banner } })
    assert.equal(getUser('profile').profileBanner, 'coast')
  }
  run('UPDATE user_settings SET ui_settings = ? WHERE user_id = ?', '{invalid', 'profile')
  assert.equal(getUser('profile').profileBanner, 'coast')
  assert.equal(getUser('visitor').profileBanner, 'coast')
})

test('阅读足迹限制异常天数、按用户隔离并用单次查询计算连续阅读', async () => {
  const { run } = database
  const { dayKey } = await import('../src/lib/utils.ts')
  const { metricsSnapshot } = await import('../src/lib/metrics.ts')
  const today = new Date()
  const dateAt = (offset: number) => { const date = new Date(today); date.setDate(date.getDate() - offset); return dayKey(date) }
  run(`INSERT INTO users(id, name, handle, joined_at, created_at, updated_at) VALUES('footprint', '足迹', 'footprint', '', '', ''), ('empty', '空白', 'empty', '', '', '')`)
  for (let index = 0; index < 3; index++) run('INSERT INTO reading_logs(user_id, day, minutes) VALUES(?, ?, ?)', 'footprint', dateAt(index), 10 + index)
  for (const offset of [-1, 401]) run('INSERT INTO reading_logs(user_id, day, minutes) VALUES(?, ?, ?)', 'footprint', dateAt(offset), 999)
  const beforeQueries = Number(metricsSnapshot().business.dbQueries ?? 0)
  const result = reader.readingStats('footprint', 5)
  assert.equal(Number(metricsSnapshot().business.dbQueries ?? 0) - beforeQueries, 1)
  assert.deepEqual(result, { days: [4, 3, 2, 1, 0].map(offset => ({ date: dateAt(offset), minutes: offset < 3 ? 10 + offset : 0 })), total: 33, average: 6.6, best: 12, streak: 3, openedChapters: 0, openedWords: 0 })
  for (const [days, length] of [[NaN, 30], [Infinity, 30], [-Infinity, 30], [-2, 1], [0, 1], [2.9, 2], [1000000, 400]]) {
    const stats = reader.readingStats('footprint', days)
    assert.equal(stats.days.length, length)
    assert.equal(Number.isFinite(stats.average), true)
  }
  assert.equal(reader.readingStats('empty', 7).total, 0)
  assert.equal(reader.readingStats('empty', 7).streak, 0)
  run('DELETE FROM reading_logs WHERE user_id = ? AND day = ?', 'footprint', dateAt(0))
  assert.equal(reader.readingStats('footprint').streak, 2)
  run('DELETE FROM reading_logs WHERE user_id = ? AND day = ?', 'footprint', dateAt(1))
  assert.equal(reader.readingStats('footprint').streak, 0)
  for (let offset = 0; offset < 400; offset++) run('INSERT OR REPLACE INTO reading_logs(user_id, day, minutes) VALUES(?, ?, ?)', 'footprint', dateAt(offset), 1)
  const beforeLongStreak = Number(metricsSnapshot().business.dbQueries ?? 0)
  assert.equal(reader.readingStats('footprint', 400).streak, 400)
  assert.equal(Number(metricsSnapshot().business.dbQueries ?? 0) - beforeLongStreak, 1)
})
