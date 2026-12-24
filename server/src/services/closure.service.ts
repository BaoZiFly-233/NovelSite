import { randomUUID } from 'node:crypto'
import type { ClosureQueueItem, ClosureRequest } from '../../../shared/contracts/security.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { closeUserStreams } from '../lib/sse.ts'
import { storage } from '../lib/storage.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { confirmPassword } from './auth.service.ts'
import { checkFactor } from './factor.service.ts'
import { pushNotification } from './notification.service.ts'

const fields = 'r.id,r.works,r.status,r.created_at AS createdAt,r.reviewed_at AS reviewedAt,r.note'
const changed = () => new HttpError(409,'申请已处理或账号状态已变化，请刷新','CLOSURE_CHANGED')

export function latestClosure(user: AuthUser) {
  return get<ClosureRequest>(`SELECT ${fields} FROM closure_requests r WHERE r.user_id=? ORDER BY r.created_at DESC,r.rowid DESC LIMIT 1`,user.id) ?? null
}

export async function requestClosure(user: AuthUser, session: string, input: Record<string,unknown>, ip: string) {
  if (user.role === 'admin') throw new HttpError(403,'请先交接管理员权限','FORBIDDEN')
  if (input.works !== 'keep' && input.works !== 'unlist') throw new HttpError(400,'请选择是否下架公开作品','INVALID_WORKS')
  const assertCurrent = await confirmPassword(user,input.password)
  return transaction(() => {
    assertCurrent(session)
    if (latestClosure(user)?.status === 'pending') throw changed()
    checkFactor(user.id,input.factorCode)
    const id = randomUUID()
    run('INSERT INTO closure_requests(id,user_id,works,created_at) VALUES(?,?,?,?)',id,user.id,input.works,nowIso())
    audit({ actorId:user.id,action:'auth.closure.request',targetType:'closure',targetId:id,ip })
    return latestClosure(user)!
  })
}

export function withdrawClosure(user: AuthUser,id: string,ip: string) {
  return transaction(() => {
    if (!run(`UPDATE closure_requests SET status='withdrawn',reviewed_at=? WHERE id=? AND user_id=? AND status='pending'`,nowIso(),id,user.id).changes) throw changed()
    audit({ actorId:user.id,action:'auth.closure.withdraw',targetType:'closure',targetId:id,ip })
    return latestClosure(user)!
  })
}

function admin(user: AuthUser) {
  if (user.role !== 'admin' || user.status !== 'active') throw new HttpError(403,'需要管理员权限','FORBIDDEN')
}

export function closureQueue(user: AuthUser) {
  admin(user)
  return all<ClosureQueueItem>(`SELECT ${fields},u.name,u.handle,(SELECT COUNT(*) FROM books WHERE author_id=u.id AND visibility='public') AS books
    FROM closure_requests r JOIN users u ON u.id=r.user_id WHERE r.status='pending' ORDER BY r.created_at LIMIT 50`)
}

export function reviewClosure(user: AuthUser, id: string, input: Record<string,unknown>, ip: string) {
  admin(user)
  const { action } = input
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if ((action !== 'approve' && action !== 'reject') || note.length > 500 || action === 'reject' && !note) throw new HttpError(400,'请核对处理方式和退回理由','INVALID_REVIEW')
  let orphanProofKeys: string[] = []
  let closedUserId: string | null = null
  const result = transaction(() => {
    const request = get<{ user_id: string; works: string }>(`SELECT user_id,works FROM closure_requests WHERE status='pending' AND id=?`,id)
    if (!request || request.user_id === user.id) throw changed()
    const target = request.user_id
    const now = nowIso()
    const status = action === 'approve' ? 'approved' : 'rejected'
    if (action === 'approve') {
      if (!get(`SELECT 1 FROM users WHERE id=? AND role!='admin' AND status='active'`,target)) throw changed()
      const candidateKeys = all<{ image_key: string }>(
        'SELECT DISTINCT p.image_key FROM tieba_review_proofs p JOIN tieba_reviews r ON r.id = p.review_id WHERE r.user_id = ? AND p.image_key IS NOT NULL',
        target,
      ).map((row) => row.image_key)
      run(`DELETE FROM email_challenges WHERE email=(SELECT email FROM users WHERE id=?)`,target)
      for (const table of ['verified_emails','account_factors','staff_duties','profile_banners','sessions','tieba_reviews']) run(`DELETE FROM ${table} WHERE user_id=?`,target)
      orphanProofKeys = candidateKeys.filter((key) => !get('SELECT 1 FROM tieba_review_proofs WHERE image_key = ? LIMIT 1', key))
      closedUserId = target
      run('DELETE FROM reader_invitations WHERE inviter_id=?',target)
      run(`UPDATE users SET status='deleted',name='已注销用户',handle=?,role='reader',email=NULL,password_hash=NULL,password_salt=NULL,
        avatar_url=NULL,bio='',badges='[]',location=NULL,updated_at=? WHERE id=?`,'closed_' + randomUUID(),now,target)
      run(`UPDATE books SET author='已注销用户',visibility=CASE WHEN visibility='public' AND ?='unlist' THEN 'private' ELSE visibility END,
        updated_at=? WHERE author_id=?`,request.works,now,target)
      run(`UPDATE editorial_submissions SET status='withdrawn',version=version+1,owner_id=NULL,expires=NULL,updated_at=?
        WHERE author_id=? AND status IN ('initial','final','approved','scheduled','failed')`,now,target)
      run(`UPDATE editorial_submissions SET owner_id=NULL,expires=NULL,version=version+1 WHERE owner_id=?`,target)
      run(`UPDATE creator_manuscripts SET status='draft',scheduled_at=NULL,updated_at=? WHERE user_id=? AND status='scheduled'`,now,target)
      run(`UPDATE author_applications SET status='rejected',reviewed_at=?,reviewed_by=?,note='账号注销' WHERE user_id=? AND status='pending'`,now,user.id,target)
    } else pushNotification({ userId: target, type:'management',title:'注销申请已退回',content:note,link:'/settings' })
    run('UPDATE closure_requests SET reviewer_id=?,reviewed_at=?,note=?,status=? WHERE id=?',user.id,now,note,status,id)
    audit({ actorId:user.id,action:'admin.closure.' + action,targetType:'closure',targetId:id,detail:{ works:request.works },ip })
    return { id,status }
  })
  if (closedUserId) closeUserStreams(closedUserId)
  for (const key of orphanProofKeys) void storage.remove(key).catch(() => {})
  return result
}
