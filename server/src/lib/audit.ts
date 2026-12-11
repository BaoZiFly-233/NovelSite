import { run } from '../db/client.ts'
import { nowIso, uid } from './utils.ts'

/** 写审计日志；审核、封禁、内容处置等敏感操作都应调用。 */
export function audit(input: {
  actorId?: string | null
  action: string
  targetType?: string | null
  targetId?: string | null
  detail?: unknown
  ip?: string | null
}): void {
  run(
    'INSERT INTO audit_logs(id, actor_id, action, target_type, target_id, detail, ip, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
    uid('audit'),
    input.actorId ?? null,
    input.action,
    input.targetType ?? null,
    input.targetId ?? null,
    input.detail === undefined ? null : JSON.stringify(input.detail),
    input.ip ?? null,
    nowIso(),
  )
}
