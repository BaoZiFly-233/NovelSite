import { reviewChecklist, type EditorialList, type ReviewDetail, type ReviewTask } from '../../../shared/contracts/editorial.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { findUserById, publicUser } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { hasDuty, requireDuty } from './staff.service.ts'
import { chapterArt } from './illustration.service.ts'
import { finalizeSubmission, informAuthor, loadSubmission, recordEvent, revisionContent, submissionColumns, submissionTables } from './submission.service.ts'

const leaseDuration = 90_000
const taskSelect = `SELECT ${submissionColumns},s.owner_id AS ownerId,editor.name AS ownerName,s.expires,s.first_reviewer AS firstReviewer
  ${submissionTables} LEFT JOIN users editor ON editor.id=s.owner_id`

function taskInfo(row: ReviewTask, userId: string): ReviewTask {
  const active = !!row.expires && row.expires > Date.now()
  return { ...row, ownerId: active ? row.ownerId : null, ownerName: active ? row.ownerName : null,
    expires: active ? row.expires : null, canClaim: ['initial', 'final'].includes(row.status) && row.firstReviewer !== userId && (!active || row.ownerId === userId) }
}

export function reviewQueue(user: AuthUser, scope: string, query: string, offset: number): EditorialList<ReviewTask> {
  requireDuty(user, 'editor')
  const filters: Record<string, [string, ...unknown[]]> = {
    all: ["s.status IN ('initial','final')"],
    mine: ["s.status IN ('initial','final') AND s.owner_id=? AND s.expires>?", user.id, Date.now()],
    final: ["s.status='final'"],
    handled: ["EXISTS(SELECT 1 FROM editorial_events e WHERE e.submission_id=s.id AND e.actor_id=? AND e.action IN ('approve','return'))", user.id],
  }
  if (!Object.hasOwn(filters, scope)) throw new HttpError(400, '队列类型无效', 'INVALID_SCOPE')
  const [where, ...params] = filters[scope]
  const term = query.trim().slice(0, 100)
  if (term) params.push(term, term, term)
  const tasks = all<ReviewTask>(`${taskSelect} WHERE s.author_id<>? AND b.author_id<>? AND ${where}
    ${term ? 'AND (instr(b.title,?) OR instr(u.name,?) OR instr(r.title,?))' : ''}
    ORDER BY s.created_at,s.id LIMIT 21 OFFSET ?`, user.id, user.id, ...params, offset)
  return { items: tasks.slice(0, 20).map(task => taskInfo(task, user.id)), more: tasks.length > 20 }
}

export function editorialTeam(user: AuthUser) {
  requireDuty(user, 'managing_editor')
  return all<{ id: string; name: string; handle: string }>(`SELECT id,name,handle FROM users u WHERE status='active'
    AND (role='admin' OR EXISTS(SELECT 1 FROM staff_duties d WHERE d.user_id=u.id AND duty IN ('editor','managing_editor')))
    ORDER BY name,id`)
}

function reviewedTask(user: AuthUser, id: string) {
  requireDuty(user, 'editor')
  const task = loadSubmission(id)
  const book = get<{ author_id: string }>('SELECT author_id FROM books WHERE id=?', task.book_id)
  if (task.author_id === user.id || book?.author_id === user.id) throw new HttpError(403, '不能审核自己的作品', 'FORBIDDEN')
  return task
}

export function reviewDetail(user: AuthUser, id: string): ReviewDetail {
  const task = reviewedTask(user, id)
  const handled = get("SELECT 1 FROM editorial_events WHERE submission_id=? AND actor_id=? AND action IN ('approve','return')", id, user.id)
  if (!(task.owner_id === user.id && task.expires && task.expires > Date.now()) && !handled && !hasDuty(user, 'managing_editor')) {
    throw new HttpError(403, '请先领取审核任务', 'CLAIM_REQUIRED')
  }
  const draft = revisionContent(id)
  const current = draft.chapterId ? get<{ title: string; content: string }>(`SELECT c.title,
    COALESCE((SELECT group_concat(content,char(10) ORDER BY para_index) FROM paragraphs WHERE chapter_id=c.id),'') AS content
    FROM chapters c WHERE c.id=?`, draft.chapterId) : null
  const events = all<Omit<ReviewDetail['events'][number], 'checks'> & { checks: string }>(`SELECT u.name,e.action,e.note,e.internal,e.checks,e.created_at AS createdAt
    FROM editorial_events e JOIN users u ON e.actor_id=u.id WHERE e.submission_id=? ORDER BY e.id`, id)
  return { ...taskInfo(get<ReviewTask>(`${taskSelect} WHERE s.id=?`, id)!, user.id), ...draft,
    events: events.map(event => ({ ...event, checks: JSON.parse(event.checks) as string[] })),
    current: current ? { ...current, pages: [], illustrations: chapterArt(draft.chapterId!) } : null }
}

function reviewNote(value: unknown) {
  if (value === undefined) return ''
  if (typeof value !== 'string' || value.trim().length > 1000) throw new HttpError(400, '审核意见不能超过 1000 字', 'INVALID_NOTE')
  return value.trim()
}

export function reviewAction(user: AuthUser, id: string, input: Record<string, unknown>) {
  return transaction(() => {
    const task = reviewedTask(user, id)
    const { action, version } = input
    if (!['initial','final'].includes(task.status) || version !== task.version) throw new HttpError(409, '任务状态已变化，请刷新队列', 'SUBMISSION_CHANGED')
    const now = Date.now()
    const active = task.expires && task.expires > now
    const mine = active && task.owner_id === user.id
    if (action === 'claim' || action === 'assign') {
      let assignee = user
      if (action === 'assign') {
        requireDuty(user, 'managing_editor')
        const row = typeof input.userId === 'string' && findUserById(input.userId)
        if (!row || row.status !== 'active') throw new HttpError(400, '该编辑不可用', 'INVALID_EDITOR')
        assignee = publicUser(row)
        reviewedTask(assignee, id)
      } else if (active && !mine) throw new HttpError(409, '任务已被领取', 'TASK_CLAIMED')
      if (assignee.id === task.first_reviewer) throw new HttpError(403, '复审需要另一位编辑', 'DIFFERENT_REVIEWER_REQUIRED')
      run('UPDATE editorial_submissions SET owner_id=?,expires=?,version=version+1 WHERE id=?', assignee.id, now + leaseDuration, id)
      recordEvent(id, user.id, action, '', action === 'assign' ? '交接给 @' + assignee.handle : '')
    } else {
      if (!mine) throw new HttpError(409, '领取已过期或任务已交接，请重新领取', 'LEASE_EXPIRED')
      if (action === 'renew') {
        run('UPDATE editorial_submissions SET expires=? WHERE id=?', now + leaseDuration, id)
      } else if (action === 'release') {
        run('UPDATE editorial_submissions SET owner_id=NULL,expires=NULL,version=version+1 WHERE id=?', id)
        recordEvent(id, user.id, action)
      } else if (action === 'approve' || action === 'return') {
        if (task.first_reviewer === user.id) throw new HttpError(403, '初审与复审不能是同一人', 'DIFFERENT_REVIEWER_REQUIRED')
        const note = reviewNote(input.note)
        const internal = reviewNote(input.internal)
        if (action === 'return' && !note) throw new HttpError(400, '退修需要向作者说明原因', 'INVALID_NOTE')
        const checks = input.checks
        if (action === 'approve' && (!Array.isArray(checks) || checks.length !== reviewChecklist.length || !checks.every(value => value === true))) {
          throw new HttpError(400, '请完成审核清单', 'CHECKLIST_REQUIRED')
        }
        recordEvent(id, user.id, action, note, internal, reviewChecklist.filter((_, index) => Array.isArray(checks) && checks[index] === true))
        if (action === 'return') {
          run(`UPDATE editorial_submissions SET status='returned',note=?,owner_id=NULL,expires=NULL,updated_at=?,version=version+1 WHERE id=?`, note, nowIso(), id)
          informAuthor(task, '投稿需要修改')
        } else if (task.status === 'initial') {
          run(`UPDATE editorial_submissions SET status='final',first_reviewer=?,note=?,owner_id=NULL,expires=NULL,updated_at=?,version=version+1 WHERE id=?`,
            user.id, note, nowIso(), id)
          informAuthor(task, '投稿已通过初审')
        } else {
          run('UPDATE editorial_submissions SET note=? WHERE id=?', note, id)
          finalizeSubmission(id, user.id)
        }
      } else throw new HttpError(400, '审核操作无效', 'INVALID_ACTION')
    }
    return taskInfo(get<ReviewTask>(`${taskSelect} WHERE s.id=?`, id)!, user.id)
  })
}
