import { createHash } from 'node:crypto'
import { config } from '../config.ts'
import { get, run } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { audit } from '../lib/audit.ts'
import { nowIso } from '../lib/utils.ts'
import { requireDuty } from './staff.service.ts'
import type { AuthUser } from '../types.ts'

function verifiedAddress(owner: string) {
  return get<{email:string}>(`SELECT v.email FROM verified_emails v JOIN users u ON u.id=v.user_id
    WHERE v.user_id=? AND v.email=u.email AND u.status='active'`,owner)?.email
}

const fingerprint = (address: string) => createHash('sha256').update(address).digest('hex')

export function verifiedRecipientHash(owner: string) {
  const address = config.mailEnabled && verifiedAddress(owner)
  return address ? fingerprint(address) : null
}

export function prepareReplyMail(owner: string, messageId: number) {
  const recipient = verifiedRecipientHash(owner)
  if (!recipient) throw new HttpError(409,'当前无法发送邮件，请选择仅站内回复','MAIL_UNAVAILABLE')
  run(`INSERT INTO support_mail(message_id,address_hash,status,updated_at) VALUES(?,?,'sending',?)`,messageId,recipient,nowIso())
}

export async function sendReplyMail(actor: AuthUser, ticket: string, messageId: number, retry = false) {
  requireDuty(actor,'support')
  const row = get<{owner:string;address_hash:string;status:string;content:string;assignee:string|null}>(`SELECT t.user_id AS owner,d.address_hash,d.status,m.content,a.assignee
    FROM support_messages m JOIN support_mail d ON d.message_id=m.id JOIN support_tickets t ON t.id=m.ticket_id
    LEFT JOIN support_assignments a ON a.ticket_id=t.id WHERE m.id=? AND t.id=?`,messageId,ticket)
  const conflict = new HttpError(409,'投递记录已变化，请核对后再操作','DELIVERY_CHANGED')
  if (!row || (row.assignee && row.assignee!==actor.id && actor.role!=='admin')) throw conflict
  const email = verifiedAddress(row.owner)
  if (!config.mailEnabled || !email || row.address_hash!==fingerprint(email)) throw conflict
  if (retry) {
    if (!run(`UPDATE support_mail SET status='sending',attempts=attempts+1,updated_at=? WHERE message_id=? AND status='failed' AND attempts<4`,nowIso(),messageId).changes) throw conflict
  } else if (row.status !== 'sending') throw conflict
  let delivery: 'unknown'|'sent'|'failed' = 'unknown'
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10_000),
      headers:{ authorization:'Bearer ' + config.mailKey,'content-type':'application/json','idempotency-key':'support/' + ticket + '/' + messageId },
      body:JSON.stringify({ from:config.mailFrom,to:[email],subject:'海风团 · 反馈回复',
        text:row.content + '\n\n登录后查看完整处理记录：' + config.siteUrl + '/support?ticket=' + encodeURIComponent(ticket) }),
    })
    if (response.ok && (await response.json() as {id?:string}).id) delivery='sent'
    else if (response.status>=400 && response.status<500 && ![408,409].includes(response.status)) delivery='failed'
  } catch { delivery='unknown' }
  run('UPDATE support_mail SET status=?,updated_at=? WHERE message_id=?',delivery,nowIso(),messageId)
  audit({ actorId: actor.id, action: retry ? 'support.mail.retry' : 'support.mail.send', targetType: 'ticket', targetId: ticket, detail: { messageId, delivery } })
  return { delivery }
}
