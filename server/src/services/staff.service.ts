import { canWork, isDuty, type StaffDuty } from '../../../shared/contracts/staff.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

export function dutiesFor(userId: string) {
  return all<{ duty: StaffDuty }>('SELECT duty FROM staff_duties WHERE user_id=? ORDER BY duty', userId).map(row => row.duty)
}

export function hasDuty(actor: AuthUser, duty: StaffDuty) {
  return actor.role === 'admin' || canWork({ role: actor.role, duties: dutiesFor(actor.id) }, duty)
}

export function requireDuty(actor: AuthUser, duty: StaffDuty) {
  if (!hasDuty(actor, duty)) throw new HttpError(403, '没有该岗位权限', 'FORBIDDEN')
}

function validateDuties(value: unknown) {
  if (!Array.isArray(value) || !value.every(isDuty) || new Set(value).size !== value.length) {
    throw new HttpError(400, '岗位列表无效', 'INVALID_DUTIES')
  }
  return value.slice().sort() as StaffDuty[]
}

export function setDuties(actor: AuthUser, userId: string, input: Record<string, unknown>, ip: string) {
  if (actor.role !== 'admin' || actor.id === userId) throw new HttpError(403, '无权分配岗位', 'FORBIDDEN')
  const duties = validateDuties(input.duties)
  const expected = validateDuties(input.previous)
  return transaction(() => {
    const target = get<{ status: string; role: string; hasPassword: number }>(
      'SELECT status, role, password_hash IS NOT NULL AS hasPassword FROM users WHERE id=?', userId)
    if (!target) throw new HttpError(404, '找不到账号', 'USER_NOT_FOUND')
    if (duties.length && (!target.hasPassword || target.status !== 'active' || target.role === 'admin')) {
      throw new HttpError(409, '只能为可登录的正常读者或作者分配岗位', 'ACCOUNT_CHANGED')
    }
    const previous = dutiesFor(userId)
    if (duties.join() === previous.join()) return { duties }
    if (previous.join() !== expected.join()) throw new HttpError(409, '岗位已有变更，请刷新后重试', 'DUTIES_CHANGED')
    for (const duty of previous) {
      if (!duties.includes(duty)) run('DELETE FROM staff_duties WHERE user_id=? AND duty=?', userId, duty)
    }
    for (const duty of duties) {
      if (!previous.includes(duty)) run('INSERT INTO staff_duties(user_id,duty,granted_by,granted_at) VALUES(?,?,?,?)', userId, duty, actor.id, nowIso())
    }
    audit({ actorId: actor.id, action: 'admin.staff.update', targetType: 'user', targetId: userId, detail: { previous, duties }, ip })
    return { duties }
  })
}
