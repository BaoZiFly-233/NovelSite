import { randomUUID } from 'node:crypto'
import type { PublicationOptions, ReviewPolicy } from '../../../shared/contracts/editorial.ts'
import { get, getMeta, run, setMeta, transaction } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { audit } from '../lib/audit.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

export function publicationOptions(): PublicationOptions {
  const policy = getMeta('editorial.policy')
  return { policy: policy === undefined || policy === 'direct' ? 'direct' : 'double' }
}

export function setPublicationPolicy(actor: AuthUser, input: Record<string, unknown>, ip: string) {
  if (actor.role !== 'admin') throw new HttpError(403, '需要管理员权限', 'FORBIDDEN')
  const { policy, previous } = input
  if (policy !== 'direct' && policy !== 'double') throw new HttpError(400, '无效的发布方式', 'INVALID_POLICY')
  return transaction(() => {
    const current = publicationOptions().policy
    if (policy === current) return publicationOptions()
    if (current !== previous) throw new HttpError(409, '发布策略已变更，请刷新后重试', 'POLICY_CHANGED')
    if (policy === 'double' && get("SELECT 1 FROM creator_manuscripts WHERE status='scheduled' LIMIT 1")) {
      throw new HttpError(409, '还有未经审核的定时存稿，请先处理发布计划', 'PENDING_SCHEDULES')
    }
    setMeta('editorial.policy', policy satisfies ReviewPolicy)
    audit({ actorId: actor.id, action: 'admin.publishing.update', detail: { previous, policy }, ip })
    return publicationOptions()
  })
}

export function requireDirectPublication() {
  if (publicationOptions().policy !== 'direct') throw new HttpError(409, '已启用双审，请先提交审核', 'REVIEW_REQUIRED')
}

export function checkPublication(bookId: string, revisionId?: string) {
  if (!revisionId) requireDirectPublication()
  else if (!get("SELECT 1 FROM editorial_submissions WHERE id=? AND book_id=? AND status IN ('approved','scheduled','failed')", revisionId, bookId)) {
    throw new HttpError(409, '该修订尚未获准发布', 'REVIEW_REQUIRED')
  }
  if (get('SELECT 1 FROM paused_books WHERE book_id=?', bookId)) throw new HttpError(409, '作品已暂停更新，请先恢复连载', 'BOOK_PAUSED')
}

export function recordPublication(chapterId: string, revisionId?: string) {
  const now = nowIso()
  const id = revisionId ?? randomUUID()
  if (!revisionId) {
    run(`INSERT INTO chapter_revisions(id,book_id,author_id,chapter_id,title,content,pages,illustrations,created_at)
      SELECT ?, c.book_id,b.author_id,c.id,c.title,
        COALESCE((SELECT group_concat(content,char(10) ORDER BY para_index) FROM paragraphs WHERE chapter_id=c.id),''),
        CASE WHEN c.page_count>0 THEN (SELECT json_group_array(json_extract(value,'$.url')) FROM json_each(a.pictures)) ELSE '[]' END,
        CASE WHEN c.page_count=0 THEN COALESCE(a.pictures,'[]') ELSE '[]' END,?
      FROM chapters c JOIN books b ON c.book_id=b.id LEFT JOIN chapter_art a ON a.chapter_id=c.id WHERE c.id=?`, id, now, chapterId)
  }
  run(`INSERT INTO chapter_publications(chapter_id,revision_id,published_at) VALUES(?,?,?)
    ON CONFLICT(chapter_id) DO UPDATE SET revision_id=excluded.revision_id,published_at=excluded.published_at`, chapterId, id, now)
}
