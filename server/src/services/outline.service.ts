import { createHash } from 'node:crypto'
import { outlineLabels, outlineLimit, type Outline, type OutlineAction, type OutlineChange, type OutlineChapter } from '../../../shared/contracts/outline.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import type { AuthUser } from '../types.ts'
import { requireDirectPublication } from './publication.service.ts'

export function creatorOutline(actor: AuthUser, bookId: string): Outline {
  const book = get<{ author_id: string }>("SELECT author_id FROM books WHERE id=? AND visibility!='deleted'", bookId)
  if (!book || actor.status !== 'active' || !(actor.role === 'admin' || (actor.role === 'author' && book.author_id === actor.id))) {
    throw new HttpError(403, '没有权限管理这部作品的目录', 'FORBIDDEN')
  }
  const chapters = all<OutlineChapter>(`SELECT id,chapter_index AS "index",title,volume,status,updated_at AS updatedAt FROM chapters
    WHERE book_id=? AND status IN ('published','deleted') ORDER BY chapter_index`, bookId)
  const version = createHash('sha256').update(JSON.stringify([bookId, chapters])).digest('hex')
  return { version, chapters }
}

export function planOutline(actor: AuthUser, bookId: string, raw: unknown) {
  const current = creatorOutline(actor, bookId)
  const invalid = new HttpError(400, '请核对所选章节、操作和目标位置', 'INVALID_OUTLINE')
  if (!raw || typeof raw !== 'object') throw invalid
  const { action, version, ids, volume, beforeId } = raw as Record<string, unknown>
  if (typeof action !== 'string' || !Object.hasOwn(outlineLabels, action) || !Array.isArray(ids) || !ids.length || ids.length > outlineLimit) throw invalid
  if (version !== current.version) throw new HttpError(409, '目录已经变化，请刷新后重新选择', 'OUTLINE_CONFLICT')
  const chosen = new Set<unknown>(ids)
  const selected = current.chapters.filter(chapter => chosen.has(chapter.id))
  if (selected.length !== ids.length || selected.some(chapter => chapter.status !== (action === 'restore' ? 'deleted' : 'published'))) throw invalid
  const change: OutlineChange = { action: action as OutlineAction, version, ids: selected.map(chapter => chapter.id) }
  let destination = ''
  let moves: { id: string; index: number }[] = []
  if (action === 'volume') {
    if (typeof volume !== 'string' || volume.length > 80 || /[\p{Cc}\p{Cf}]/u.test(volume)) throw invalid
    change.volume = volume.trim()
    if (selected.every(chapter => chapter.volume === change.volume)) throw new HttpError(409, '所选章节已经属于这个分卷', 'OUTLINE_UNCHANGED')
    destination = ' → ' + (change.volume || '未分卷')
  } else if (action === 'move') {
    const visible = current.chapters.filter(chapter => chapter.status === 'published')
    const rest = visible.filter(chapter => !chosen.has(chapter.id))
    const position = beforeId === null ? rest.length : rest.findIndex(chapter => chapter.id === beforeId)
    if (position < 0) throw invalid
    change.beforeId = rest[position]?.id ?? null
    destination = rest[position] ? ` → 第 ${rest[position].index + 1} 章「${rest[position].title}」之前` : ' → 末尾'
    rest.splice(position, 0, ...selected)
    moves = rest.flatMap((chapter, index) => chapter.id === visible[index]!.id ? [] : [{ id: chapter.id, index: visible[index]!.index }])
    if (!moves.length) throw new HttpError(409, '章节已经在这个位置', 'OUTLINE_UNCHANGED')
  }
  const title = outlineLabels[change.action] + ' · ' + selected.length + ' 章'
  const content = [title + destination, ...selected.map(chapter => `第 ${chapter.index + 1} 章 · ${chapter.volume || '未分卷'} · ${chapter.title}`)].join('\n')
  return { change, moves, title, content }
}

export function applyOutline(actor: AuthUser, bookId: string, raw: unknown, revisionId?: string) {
  return transaction(() => {
    if (!revisionId) requireDirectPublication()
    else {
      const approved = get<{ payload: string }>(`SELECT o.payload FROM outline_changes o JOIN editorial_submissions s ON s.id=o.submission_id
        WHERE s.id=? AND s.kind='outline' AND s.status='approved' AND s.author_id=? AND s.book_id=?`, revisionId, actor.id, bookId)
      if (!approved) throw new HttpError(409, '目录调整尚未通过复审', 'REVIEW_REQUIRED')
      raw = JSON.parse(approved.payload)
    }
    const { change, moves } = planOutline(actor, bookId, raw)
    const { action, ids } = change
    const selected = JSON.stringify(ids)
    const last = get<{ updated_at: string }>('SELECT updated_at FROM books WHERE id=?', bookId)!
    const now = new Date(Math.max(Date.now(), Date.parse(last.updated_at) + 1 || 0)).toISOString()
    if (action === 'move') {
      const order = JSON.stringify(moves)
      run(`UPDATE chapters SET chapter_index=-1-chapter_index WHERE book_id=? AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?))`, bookId, order)
      run(`UPDATE chapters SET chapter_index=json_extract(item.value,'$.index') FROM json_each(?) item
        WHERE chapters.id=json_extract(item.value,'$.id') AND chapters.book_id=?`, order, bookId)
      for (const relation of ['reading_progress', 'history_items', 'bookmarks', 'notes']) {
        run(`UPDATE ${relation} AS reading SET chapter_index=chapter.chapter_index FROM chapters chapter
          WHERE reading.book_id=? AND chapter.book_id=reading.book_id AND reading.chapter_id=chapter.id AND reading.chapter_index!=chapter.chapter_index`, bookId)
      }
    } else if (action === 'volume') {
      run('UPDATE chapters SET volume=? WHERE book_id=? AND id IN (SELECT value FROM json_each(?))', change.volume, bookId, selected)
    } else {
      const status = action === 'restore' ? 'published' : 'deleted'
      if (action === 'trash') {
        run(`INSERT OR REPLACE INTO recycled_publications(chapter_id,revision_id,published_at,recycled_at)
          SELECT chapter_id,revision_id,published_at,? FROM chapter_publications WHERE chapter_id IN (SELECT value FROM json_each(?))`, now, selected)
      }
      run('UPDATE chapters SET status=?,updated_at=? WHERE book_id=? AND id IN (SELECT value FROM json_each(?))', status, now, bookId, selected)
      if (action === 'restore') {
        run(`INSERT INTO chapter_publications(chapter_id,revision_id,published_at)
          SELECT chapter_id,revision_id,published_at FROM recycled_publications WHERE chapter_id IN (SELECT value FROM json_each(?))`, selected)
        run('DELETE FROM recycled_publications WHERE chapter_id IN (SELECT value FROM json_each(?))', selected)
      }
    }
    run(`UPDATE books SET updated_at=?,(chapters_count,page_count,word_count)=(SELECT COUNT(*),COALESCE(SUM(page_count),0),
      ROUND(COALESCE(SUM(word_count),0)/10000.0,2) FROM chapters WHERE book_id=? AND status='published') WHERE id=?`, now, bookId, bookId)
    audit({ actorId: actor.id, action: 'outline.' + action, targetType: 'book', targetId: bookId, detail: { ids, revisionId } })
    return creatorOutline(actor, bookId)
  })
}

export function trashChapter(actor: AuthUser, chapterId: string) {
  const row = get<{ book_id: string; status: string }>('SELECT book_id,status FROM chapters WHERE id=?', chapterId)
  if (!row) throw new HttpError(404, '章节不存在', 'CHAPTER_NOT_FOUND')
  const outline = creatorOutline(actor, row.book_id)
  if (row.status !== 'deleted') applyOutline(actor, row.book_id, { action: 'trash', version: outline.version, ids: [chapterId] })
  return { deleted: true }
}
