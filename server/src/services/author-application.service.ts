import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import { accountRole, type AuthUser } from '../types.ts'
import { pushNotification } from './notification.service.ts'
import { authorStatementError } from '../../../shared/contracts/content-rules.ts'

interface Application {
  id: string
  statement: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  reviewedAt: string | null
  note: string
}

export function latestApplication(userId: string) {
  return get<Application>(
    `SELECT id, statement, status, created_at AS createdAt, reviewed_at AS reviewedAt, note
     FROM author_applications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, userId,
  ) ?? null
}

export function applyForAuthor(user: AuthUser, value: unknown) {
  if (user.role !== 'reader') throw new HttpError(409, '当前账号已有创作权限', 'ALREADY_CREATOR')
  const statement = typeof value === 'string' ? value.trim() : ''
  const message = authorStatementError(statement)
  if (message) throw new HttpError(400, message, 'INVALID_STATEMENT')
  return transaction(() => {
    if (latestApplication(user.id)?.status === 'pending') {
      throw new HttpError(409, '已有待审核的申请', 'APPLICATION_PENDING')
    }
    run('INSERT INTO author_applications(id, user_id, statement, created_at) VALUES(?, ?, ?, ?)',
      uid('aa'), user.id, statement, nowIso())
    return latestApplication(user.id)!
  })
}

export function pendingApplications() {
  return all<Pick<Application, 'id' | 'statement' | 'createdAt'> & { name: string; handle: string }>(
    `SELECT a.id, a.statement, a.created_at AS createdAt, u.name, u.handle
     FROM author_applications a JOIN users u ON u.id = a.user_id
     WHERE a.status = 'pending' ORDER BY a.created_at, a.rowid LIMIT 50`,
  )
}

export function reviewApplication(actor: AuthUser, id: string, input: Record<string, unknown>, ip?: string) {
  const { action } = input
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (action !== 'approve' && action !== 'reject') throw new HttpError(400, '请选择审核结果', 'INVALID_ACTION')
  if ((action === 'reject' && !note) || note.length > 500) throw new HttpError(400, '请填写审核意见，最多 500 字', 'INVALID_NOTE')
  return transaction(() => {
    const row = get<{ userId: string; status: string; role: string; accountStatus: string }>(
      `SELECT a.user_id AS userId, a.status, u.role, u.status AS accountStatus
       FROM author_applications a JOIN users u ON u.id = a.user_id WHERE a.id = ?`, id,
    )
    if (!row) throw new HttpError(404, '未找到申请', 'APPLICATION_NOT_FOUND')
    if (row.status !== 'pending') throw new HttpError(409, '申请已处理', 'ALREADY_REVIEWED')
    if (row.userId === actor.id) throw new HttpError(403, '不能审核本人的申请', 'FORBIDDEN')
    const approved = action === 'approve'
    const status = approved ? 'approved' : 'rejected'
    const now = nowIso()
    if (approved) {
      if (accountRole(row.role) !== 'reader' || row.accountStatus !== 'active') {
        throw new HttpError(409, '申请人已不是正常状态的读者', 'ACCOUNT_CHANGED')
      }
      run("UPDATE users SET role = 'author', updated_at = ? WHERE id = ?", now, row.userId)
      run("INSERT OR IGNORE INTO growth_tasks(user_id, task_key, created_at) VALUES(?, 'author', ?)", row.userId, now)
    }
    run('UPDATE author_applications SET status = ?, reviewed_by = ?, reviewed_at = ?, note = ? WHERE id = ?',
      status, actor.id, now, note, id)
    audit({ actorId: actor.id, action: 'admin.author.' + action, targetType: 'author_application', targetId: id, ip })
    pushNotification({
      userId: row.userId, type: 'system', link: '/creator',
      title: approved ? '作者认证已通过' : '作者申请已退回',
      content: note || '欢迎投稿，期待你的第一部作品。',
    })
    return { id, status }
  })
}
