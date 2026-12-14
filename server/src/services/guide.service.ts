import { guideRoutes, type ReadingGuide, type GuideSubmission, type PendingGuide } from '../../../shared/contracts/guide.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { assertBook, publicGuide } from './catalog.service.ts'
import { pushNotification } from './notification.service.ts'

function owner(bookId: string, authorId: string) {
  const book = assertBook(bookId)
  if (book.author_id !== authorId || book.visibility === 'deleted') throw new HttpError(403, '作品归属或状态不符', 'FORBIDDEN')
}

type StoredGuide = Omit<GuideSubmission, 'guide'> & { guide: string }

export function latestGuide(bookId: string, user: AuthUser): GuideSubmission | null {
  owner(bookId, user.id)
  const latest = get<StoredGuide>(`SELECT guide, authorization, status, note FROM guide_submissions
    WHERE book_id = ? AND author_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, bookId, user.id)
  if (latest) return { ...latest, guide: JSON.parse(latest.guide) }
  const guide = publicGuide(bookId)
  return guide ? { guide, status: 'approved', note: '', authorization: '' } : null
}

function invalid(message: string): never {
  throw new HttpError(400, message, 'INVALID_GUIDE')
}

function text(value: unknown, label: string, limit: number, required = true) {
  const result = typeof value === 'string' ? value.trim() : ''
  if ((required && !result) || result.length > limit) invalid(`请检查${label}，最多 ${limit} 字`)
  return result
}

function parseGuide(bookId: string, input: Record<string, unknown>): ReadingGuide {
  const { source, route, count, cast } = input
  if (source !== '原创' && source !== '授权转载') invalid('请选择作品来源')
  if (typeof route !== 'string' || !guideRoutes.some(item => item === route)) invalid('请选择篇幅与路线')
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || (route === '短篇单女主' ? count !== 1 : count < 2)) invalid('请核对路线与最终人数')
  if (!Array.isArray(cast) || cast.length > count || cast.length > 100) invalid('请核对档案数量')
  const existing = new Set(publicGuide(bookId)?.cast.map(person => person.id))
  const names = new Set<string>()
  const people = cast.map(person => {
    if (!person || !Number.isSafeInteger(person.chapterIndex) || person.chapterIndex < 0) invalid('请填写初登场章序')
    const chapter = get<{id: string}>("SELECT id FROM chapters WHERE book_id = ? AND chapter_index = ? AND status = 'published'", bookId, person.chapterIndex)
    if (!chapter) invalid('人物只能关联本书已发布章节')
    const name = text(person.name, '姓名', 60)
    if (names.has(name)) invalid('人物姓名重复')
    names.add(name)
    if (person.id && !existing.delete(person.id)) invalid('人物档案已变更，请刷新后重试')
    return { id: person.id || '', name, traits: text(person.traits, '人物介绍', 500), chapterIndex: person.chapterIndex, chapterId: chapter.id }
  })
  return { source, route, count, cast: people, pace: text(input.pace, '感情节奏', 500), relations: text(input.relations, '相处方式', 500, count > 1) }
}

export function submitGuide(bookId: string, user: AuthUser, input: Record<string, unknown>) {
  return transaction(() => {
    owner(bookId, user.id)
    if (get("SELECT id FROM guide_submissions WHERE book_id = ? AND status = 'pending'", bookId)) throw new HttpError(409, '已有待核查的资料', 'GUIDE_PENDING')
    const guide = parseGuide(bookId, input)
    const authorization = guide.source === '授权转载' ? text(input.authorization, '原作者及授权说明', 2000) : ''
    run('INSERT INTO guide_submissions(id,book_id,author_id,guide,authorization,created_at) VALUES(?,?,?,?,?,?)',
      uid('guide'), bookId, user.id, JSON.stringify(guide), authorization, nowIso())
    return { status: 'pending' }
  })
}

export function pendingGuides(): PendingGuide[] {
  return all<Omit<PendingGuide, 'guide'> & {guide: string}>(`SELECT s.id, b.title, b.author, s.guide, s.authorization, s.status, s.note
    FROM guide_submissions s JOIN books b ON b.id = s.book_id WHERE s.status = 'pending' ORDER BY s.created_at LIMIT 50`)
    .map(item => ({ ...item, guide: JSON.parse(item.guide) }))
}

function publishGuide(bookId: string, submitted: ReadingGuide) {
  const guide = parseGuide(bookId, { ...submitted })
  if (guide.cast.some((person, index) => person.chapterId !== submitted.cast[index]?.chapterId)) invalid('章节已变更，请退回重新核对')
  run(`INSERT INTO reading_guides(book_id,route,source,heroine_count,pace,relations,checked) VALUES(?,?,?,?,?,?,1)
    ON CONFLICT(book_id) DO UPDATE SET route=excluded.route,source=excluded.source,heroine_count=excluded.heroine_count,
    pace=excluded.pace,relations=excluded.relations,checked=1`, bookId, guide.route, guide.source, guide.count, guide.pace, guide.relations)
  const kept = guide.cast.map(person => person.id).filter(Boolean)
  run(`DELETE FROM guide_characters WHERE book_id=? AND id NOT IN (SELECT value FROM json_each(?))`, bookId, JSON.stringify(kept))
  for (const person of guide.cast) {
    run(`INSERT INTO guide_characters(id,book_id,name,traits,chapter_id) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      name=excluded.name, traits=excluded.traits, chapter_id=excluded.chapter_id`, person.id || uid('character'), bookId, person.name, person.traits, person.chapterId)
  }
}

export function reviewGuide(id: string, actor: AuthUser, input: Record<string, unknown>, ip: string) {
  const { action } = input
  if (action !== 'approve' && action !== 'reject') invalid('请选择通过或退回')
  const note = text(input.note, '审核意见', 500, action === 'reject')
  return transaction(() => {
    const row = get<{ bookId: string; authorId: string; guide: string }>(`SELECT book_id AS bookId, author_id AS authorId, guide FROM guide_submissions WHERE id = ? AND status = 'pending'`, id)
    if (!row) throw new HttpError(409, '申请已处理或不存在', 'ALREADY_REVIEWED')
    if (row.authorId === actor.id) throw new HttpError(403, '不能审核自己的作品', 'FORBIDDEN')
    const status = action === 'approve' ? 'approved' : 'rejected'
    if (action === 'approve') {
      owner(row.bookId, row.authorId)
      publishGuide(row.bookId, JSON.parse(row.guide))
      run('UPDATE guide_submissions SET guide=? WHERE id=?', JSON.stringify(publicGuide(row.bookId)), id)
    }
    run('UPDATE guide_submissions SET status=?,note=?,reviewed_by=?,reviewed_at=? WHERE id=?', status, note, actor.id, nowIso(), id)
    audit({ actorId: actor.id, action: `admin.guide.${action}`, targetType: 'guide_submission', targetId: id, ip })
    pushNotification({ userId: row.authorId, type: 'system', title: action === 'approve' ? '收录资料已通过' : '收录资料已退回', content: note || '作品阅读导引已更新。', link: '/creator' })
    return { id, status }
  })
}
