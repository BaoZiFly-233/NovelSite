import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import type { ReviewTask, Submission } from '../../shared/contracts/editorial.ts'
import type { AuthUser } from '../src/types.ts'

test('编辑工作台：岗位与双审、锁定交接、修订隔离、排期和作品状态', async context => {
  const root = mkdtempSync(path.join(tmpdir(), 'novelsite-review-'))
  Object.assign(process.env, { DB_FILE: path.join(root, 'review.db'), UPLOAD_DIR: path.join(root, 'uploads'),
    AUTO_SEED: 'false', NODE_ENV: 'test', MAIL_FROM: '', RESEND_API_KEY: '', EMAIL_VERIFICATION_REQUIRED: '' })
  const { closeDatabase, get, run, transaction, afterCommit } = await import('../src/db/client.ts')
  context.after(() => { closeDatabase(); rmSync(root, { recursive: true, force: true }) })
  const { findUserById, publicUser } = await import('../src/lib/auth.ts')
  const { setPublicationPolicy } = await import('../src/services/publication.service.ts')
  const { createBook, editableChapter, updateChapter, updateBook, deleteChapter, deleteBook } = await import('../src/services/creator.service.ts')
  const { publishChapter } = await import('../src/services/social.service.ts')
  const { assertChapter, getChapter, listChapters } = await import('../src/services/catalog.service.ts')
  const { listShelf, listHistory } = await import('../src/services/me.service.ts')
  const { submitRevision, authorAction, authorSubmissions, revisionContent, submissionInfo, processApprovedSubmissions } = await import('../src/services/submission.service.ts')
  const { reviewAction, reviewQueue, reviewDetail } = await import('../src/services/editorial.service.ts')
  const person = (name: string, role: string) => {
    run('INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)', name, name, name, role, '', '', '')
    return publicUser(findUserById(name)!)
  }
  const author = person('writer', 'author')
  const editor = person('editor', 'reader')
  const chief = person('chief', 'reader')
  const admin = person('admin', 'admin')
  const reader = person('reader', 'reader')
  run(`INSERT INTO staff_duties(user_id,duty,granted_at) VALUES ('editor','editor',''),('chief','managing_editor',''),('writer','editor','')`)
  const book = createBook(author, { title: '夏日来信', category: '科幻', synopsis: '在无人接听的静默频率里，她收到了来自另一个星系的夏日来信。' })
  const old = publishChapter(author, book.id, { title: '原稿', content: '原文' }).chapter
  run("INSERT INTO shelf_items(user_id,book_id,added_at) VALUES('reader',?,'')", book.id)
  const base = editableChapter(author, old.id)
  const submission = (change: Record<string, unknown> = {}) => submitRevision(author, book.id, { requestId: randomUUID(), kind: 'chapter', title: '第二章', content: '新章节', ...change })
  const act = (actor: AuthUser, item: Submission, action: string, extra: Record<string, unknown> = {}) => reviewAction(actor, item.id, { action, version: item.version, ...extra })
  const approve = (actor: AuthUser, item: ReviewTask) => act(actor, item, 'approve', { checks: [true,true,true], note: '确认通过', internal: '内部记录' })
  const pass = (item: Submission) => {
    const first = approve(editor, act(editor, item, 'claim'))
    return approve(chief, act(chief, first, 'claim'))
  }
  setPublicationPolicy(admin, { policy: 'double', previous: 'direct' }, '')
  for (const attempt of [() => publishChapter(author, book.id, { title: '新章', content: '正文' }),
    () => updateChapter(author, base.id, { title: '覆盖' }), () => deleteChapter(author, base.id),
    () => updateBook(author, book.id, { status: 'done' }), () => deleteBook(author, book.id)]) {
    assert.throws(attempt, { code: 'REVIEW_REQUIRED' })
  }
  const requestId = randomUUID()
  const item = submission({ requestId })
  assert.equal(submission({ requestId }).id, item.id)
  assert.throws(() => submission({ requestId, title: '另一章' }), { code: 'SUBMISSION_CONFLICT' })
  assert.throws(() => submission(), { code: 'SUBMISSION_PENDING' })
  assert.throws(() => reviewQueue(reader, 'all', '', 0), { code: 'FORBIDDEN' })
  assert.equal(reviewQueue(editor, 'all', '来信', 0).items.length, 1)
  assert.equal(reviewQueue(author, 'all', '', 0).items.length, 0)
  assert.throws(() => act(author, item, 'claim'), { code: 'FORBIDDEN' })
  assert.throws(() => reviewDetail(editor, item.id), { code: 'CLAIM_REQUIRED' })
  const claimed = act(editor, item, 'claim')
  assert.throws(() => act(chief, claimed, 'claim'), { code: 'TASK_CLAIMED' })
  assert.equal(act(editor, claimed, 'renew').version, claimed.version)
  assert.equal(reviewDetail(editor, item.id).content, '新章节')
  const assigned = act(chief, claimed, 'assign', { userId: chief.id })
  assert.throws(() => approve(editor, claimed), { code: 'SUBMISSION_CHANGED' })
  assert.throws(() => act(chief, assigned, 'approve'), { code: 'CHECKLIST_REQUIRED' })
  assert.throws(() => act(chief, assigned, 'return'), { code: 'INVALID_NOTE' })
  const returned = act(chief, assigned, 'return', { note: '请核对标题', internal: '内部记录' })
  assert.equal(returned.status, 'returned')
  const history = authorSubmissions(author, book.id, 0)
  assert.doesNotMatch(JSON.stringify(history), /内部记录/)
  assert.equal(history.items[0].note, '请核对标题')
  assert.equal(revisionContent(item.id).title, '第二章')
  assert.throws(() => run('UPDATE chapter_revisions SET content=? WHERE id=?', '新正文', item.id))
  const revised = submission({ kind: 'revise', title: '修订', chapterId: old.id, baseVersion: base.updatedAt, content: '新文' })
  const first = approve(editor, act(editor, revised, 'claim'))
  assert.equal(first.status, 'final')
  assert.equal(getChapter(old.id).chapter.paragraphs[0], '原文')
  assert.throws(() => act(editor, first, 'claim'), { code: 'DIFFERENT_REVIEWER_REQUIRED' })
  const locked = act(chief, first, 'claim')
  run('UPDATE editorial_submissions SET expires=0 WHERE id=?', first.id)
  assert.throws(() => approve(chief, locked), { code: 'LEASE_EXPIRED' })
  assert.equal(approve(chief, act(chief, locked, 'claim')).status, 'published')
  assert.equal(getChapter(old.id).chapter.paragraphs[0], '新文')
  assert.equal(get('SELECT revision_id FROM chapter_publications WHERE chapter_id=?', old.id)?.revision_id, revised.id)
  assert.throws(() => submission({ kind: 'revise', chapterId: old.id, baseVersion: base.updatedAt }), { code: 'CHAPTER_CONFLICT' })
  const held = pass(submission({ mode: 'hold' }))
  assert.equal(held.status, 'approved')
  assert.equal(get('SELECT chapters_count FROM books')?.chapters_count, 1)
  const scheduled = authorAction(author, held.id, { action: 'schedule', version: held.version, scheduledAt: new Date(Date.now() + 60000).toISOString() })
  assert.equal(processApprovedSubmissions(), 0)
  const later = new Date(Date.now() + 120000).toISOString()
  assert.equal(processApprovedSubmissions(later), 1)
  assert.equal(processApprovedSubmissions(later), 0)
  const published = authorAction(author, scheduled.id, { action: 'publish', version: scheduled.version })
  assert.equal(published.publishedChapterId, submissionInfo(held.id).publishedChapterId)
  assert.equal(get("SELECT COUNT(*) AS n FROM notifications WHERE type='update'")?.n, 1)
  const cancelled = submission({ title: '撤回请求' })
  assert.equal(authorAction(author, cancelled.id, { version: cancelled.version, action: 'withdraw' }).status, 'withdrawn')
  assert.throws(() => act(editor, cancelled, 'claim'), { code: 'SUBMISSION_CHANGED' })
  for (const kind of ['unlist','list','pause','resume','complete','resume']) {
    assert.equal(pass(submission({ kind, content: '作品状态申请' })).status, 'published')
    const row = get('SELECT visibility, status FROM books')!
    assert.equal(row.visibility, kind === 'unlist' ? 'private' : 'public')
    assert.equal(row.status, kind === 'complete' ? 'done' : 'serial')
    const page = { page: 1, pageSize: 10, offset: 0 }
    if (kind === 'unlist') {
      assert.throws(() => getChapter(old.id), { code: 'CHAPTER_NOT_FOUND' })
      assert.throws(() => assertChapter(old.id), { code: 'CHAPTER_NOT_FOUND' })
      assert.throws(() => listChapters(book.id, page), { code: 'BOOK_NOT_FOUND' })
      assert.equal(listShelf(reader.id, reader, page).items.length, 0)
      assert.equal(listHistory(reader.id, reader, page).items.length, 0)
    } else assert.equal(listShelf(reader.id, reader, page).items.length, 1)
  }
  const { processImage, cleanupUploads } = await import('../src/services/upload.service.ts')
  const { readChapterArt } = await import('../src/services/illustration.service.ts')
  const { saveDraft, draftVersion, draftVersions, restoreChapterVersion, chapterVersions } = await import('../src/services/creator.service.ts')
  const { saveManuscript, publishManuscript } = await import('../src/services/manuscript.service.ts')
  const image = await sharp({ create: { width: 96, height: 70, channels: 3, background: 'teal' } }).png().toBuffer()
  const upload = await processImage(image, author.id, 'comic')
  const hash = upload.url.split('/').at(-1)!
  const art = { anchor: 1, position: 'before', url: upload.url, width: 999, height: 10, caption: '星河', align: 'left', sizePercent: 70 } as const
  const content = '山林\n\n星光'
  const checkHidden = (person: AuthUser | null) => assert.rejects(readChapterArt(person, hash), { code: 'ART_NOT_FOUND' })
  await checkHidden(reader)
  await checkHidden(editor)
  await checkHidden(null)
  const draft = saveDraft(author, book.id, '长夜', content, null, [art])!
  const saved = draft.illustrations![0]!
  assert.deepEqual(saved, { ...art, width: 96, height: 70 })
  for (const invalid of [{ anchor: 2 }, { sizePercent: 101 }, { align: 'end' }, { url: 'https://invalid.example/image' }, { caption: '字'.repeat(161) }]) {
    assert.throws(() => submission({ content, illustrations: [{ ...art, ...invalid }] }), { code: 'INVALID_ILLUSTRATION' })
  }
  const shifted = saveDraft(author, book.id, '长夜', '海面\n' + content, draft.updatedAt)!
  assert.equal(shifted.illustrations![0]!.anchor, 2)
  assert.throws(() => saveDraft(author, book.id, '长夜', content, draft.updatedAt, []), { code: 'DRAFT_CONFLICT' })
  const historicalDraft = draftVersion(author, book.id, draftVersions(author, book.id)[0]!.id)
  assert.deepEqual(historicalDraft.illustrations, [saved])
  await cleanupUploads(new Date(Date.now() + 14 * 86400_000))
  assert.ok((await readChapterArt(author, hash)).length)
  const illustrated = submission({ title: '长夜', content, illustrations: [art] })
  await checkHidden(editor)
  const firstReview = act(editor, illustrated, 'claim')
  assert.deepEqual(reviewDetail(editor, illustrated.id).illustrations, [saved])
  assert.ok((await readChapterArt(editor, hash)).length)
  const handoff = act(editor, firstReview, 'release')
  await checkHidden(editor)
  const finalReview = approve(editor, act(editor, handoff, 'claim'))
  await checkHidden(null)
  const approved = approve(chief, act(chief, finalReview, 'claim'))
  const illustratedId = approved.publishedChapterId!
  assert.ok((await readChapterArt(null, hash)).length)
  const chapter = editableChapter(author, illustratedId)
  assert.deepEqual(chapter.illustrations, [saved])
  assert.equal(getChapter(illustratedId).chapter.pageCount ?? 0, 0)
  const removing = submission({ kind: 'revise', title: chapter.title, chapterId: illustratedId, content, illustrations: [], baseVersion: chapter.updatedAt })
  assert.deepEqual(editableChapter(author, illustratedId).illustrations, [saved])
  pass(removing)
  await checkHidden(null)
  setPublicationPolicy(admin, { policy: 'direct', previous: 'double' }, '')
  const prior = chapterVersions(author, illustratedId)[0]!
  const restored = restoreChapterVersion(author, illustratedId, prior.id, editableChapter(author, illustratedId).updatedAt)
  assert.deepEqual(restored.illustrations, [saved])
  assert.ok((await readChapterArt(null, hash)).length)
  const payload = { title: '远方', content, illustrations: [art], requestId: randomUUID() }
  const copy = saveManuscript(author, book.id, payload)
  assert.deepEqual(copy.illustrations, [saved])
  assert.throws(() => saveManuscript(author, book.id, { ...payload, illustrations: [] }), { code: 'MANUSCRIPT_CONFLICT' })
  assert.deepEqual(publishManuscript(author, copy.id).chapter.illustrations, [saved])
  assert.throws(() => publishChapter(author, book.id, { ...payload, requestId: 'approved-' + randomUUID() }), { code: 'INVALID_REQUEST_ID' })
  const { creatorOutline, applyOutline } = await import('../src/services/outline.service.ts')
  const outline = () => creatorOutline(author, book.id)
  const initial = outline()
  assert.equal(initial.chapters.length, 4)
  for (const other of [reader, editor, person('other', 'author')]) {
    assert.throws(() => creatorOutline(other, book.id), { code: 'FORBIDDEN' })
  }
  const otherBook = createBook(author, { title: '秋季回信', category: '科幻', synopsis: '在无人接听的静默频率里，她收到了来自另一个星系的秋季回信。' })
  const unrelated = publishChapter(author, otherBook.id, { title: '回信', content: '秋天' }).chapter
  const change = (action: string, ids: string[], extra: Record<string, unknown> = {}) => applyOutline(author, book.id, { version: outline().version, action, ids, ...extra })
  for (const ids of [[], [old.id, old.id], [old.id, unrelated.id], Array(1001).fill(old.id)]) {
    assert.throws(() => change('trash', ids), { code: 'INVALID_OUTLINE' })
  }
  assert.throws(() => change('move', [old.id], { beforeId: old.id }), { code: 'INVALID_OUTLINE' })
  const pairs = [illustratedId, old.id]
  change('volume', pairs, { volume: '  星河  ' })
  assert.throws(() => change('trash', pairs, { version: initial.version }), { code: 'OUTLINE_CONFLICT' })
  run(`INSERT INTO reading_progress VALUES('reader',?,?,2,0.6,'')`, book.id, illustratedId)
  run(`INSERT INTO reading_anchors VALUES('reader',?,?,1,0.42)`, book.id, illustratedId)
  run(`INSERT INTO history_items VALUES('reader',?,?,2,'长夜','')`, book.id, illustratedId)
  run(`INSERT INTO bookmarks VALUES('mark','reader',?,?,2,'长夜','星光','')`, book.id, illustratedId)
  run(`INSERT INTO notes VALUES('note','reader',?,?,2,'长夜',1,'星光','想法','','')`, book.id, illustratedId)
  const moved = change('move', [illustratedId], { beforeId: old.id })
  assert.equal(moved.chapters[0]!.id, illustratedId)
  assert.equal(moved.chapters[0]!.volume, '星河')
  for (const table of ['reading_progress', 'history_items', 'bookmarks', 'notes']) {
    assert.equal(get(`SELECT chapter_index FROM ${table} WHERE chapter_id=?`, illustratedId)?.chapter_index, 0)
  }
  assert.deepEqual(change('move', [old.id, illustratedId], { beforeId: null }).chapters.slice(-2).map(entry => entry.id), pairs)
  assert.equal(get('SELECT percent FROM reading_progress')?.percent, 0.6)
  assert.equal(get('SELECT para_index FROM reading_anchors')?.para_index, 1)
  assert.equal(get('SELECT para_offset FROM reading_anchors')?.para_offset, 0.42)
  const previous = get('SELECT * FROM chapter_publications WHERE chapter_id=?', illustratedId)
  const count = get('SELECT COUNT(*) AS n FROM chapter_revisions')?.n
  assert.ok(previous)
  change('trash', initial.chapters.map(entry => entry.id))
  assert.equal(get('SELECT chapters_count FROM books WHERE id=?', book.id)?.chapters_count, 0)
  assert.equal(get('SELECT * FROM chapter_publications WHERE chapter_id=?', illustratedId), undefined)
  assert.throws(() => getChapter(illustratedId), { code: 'CHAPTER_NOT_FOUND' })
  await checkHidden(null)
  change('restore', initial.chapters.map(entry => entry.id))
  assert.deepEqual(get('SELECT * FROM chapter_publications WHERE chapter_id=?', illustratedId), previous)
  assert.equal(get('SELECT COUNT(*) AS n FROM chapter_revisions')?.n, count)
  assert.equal(get('SELECT chapters_count FROM books WHERE id=?', book.id)?.chapters_count, 4)
  assert.equal(getChapter(illustratedId).chapter.paragraphs[1], '星光')
  assert.ok((await readChapterArt(null, hash)).length)
  setPublicationPolicy(admin, { policy: 'double', previous: 'direct' }, '')
  assert.throws(() => change('trash', pairs), { code: 'REVIEW_REQUIRED' })
  const adjust = (volume: string) => submission({ kind: 'outline', outline: { version: outline().version, action: 'volume', volume, ids: pairs } })
  const request = adjust('启程')
  assert.match(revisionContent(request.id).content, /星河 · 长夜/)
  assert.throws(() => run('UPDATE outline_changes SET payload=? WHERE submission_id=?', '{}', request.id))
  const accepted = approve(editor, act(editor, request, 'claim'))
  assert.equal(outline().chapters.at(-1)!.volume, '星河')
  assert.equal(approve(chief, act(chief, accepted, 'claim')).status, 'published')
  assert.equal(outline().chapters.at(-1)!.volume, '启程')
  assert.equal(get(`SELECT count(*) AS n FROM editorial_events WHERE submission_id=? AND action='approve' AND json_array_length(checks)=3`, request.id)?.n, 2)
  const stale = act(chief, approve(editor, act(editor, adjust('其他卷'), 'claim')), 'claim')
  pass(submission({ title: '新章改变目录' }))
  assert.throws(() => approve(chief, stale), { code: 'OUTLINE_CONFLICT' })
  assert.equal(submissionInfo(stale.id).status, 'final')
  assert.equal(get(`SELECT count(*) AS n FROM editorial_events WHERE submission_id=? AND action='approve'`, stale.id)?.n, 1)
  let emitted = 0
  assert.throws(() => transaction(() => {
    transaction(() => afterCommit(() => emitted++))
    throw new Error('rollback')
  }))
  assert.equal(emitted, 0)
  assert.equal(get('PRAGMA foreign_key_check'), undefined)
})
