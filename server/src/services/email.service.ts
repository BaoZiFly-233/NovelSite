import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto'
import { emailError } from '../../../shared/contracts/account-rules.ts'
import { config } from '../config.ts'
import { get, run, transaction } from '../db/client.ts'
import { identifierTaken } from '../lib/account.ts'
import { isDisabledDemo } from '../lib/auth.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'

type Purpose = 'register' | 'bind' | 'reset'
const labels = { register: '注册读者账号', bind: '绑定邮箱', reset: '重置密码' }
export const mailEnabled = !!config.mailKey && !!config.mailFrom
export const emailRequired = process.env.NODE_ENV === 'production' || mailEnabled

export function hasVerifiedEmail(userId: string) {
  return !!get(`SELECT 1 FROM verified_emails v JOIN users u ON u.id = v.user_id AND u.email = v.email
    WHERE u.id = ? AND u.status = 'active'`, userId)
}

function invitationDigest(code: string) {
  return createHash('sha256').update(code).digest('hex')
}

export function issueInvitation(userId: string) {
  if (!hasVerifiedEmail(userId)) throw new HttpError(403, '请先验证邮箱', 'EMAIL_VERIFICATION_REQUIRED')
  const code = randomBytes(16).toString('base64url')
  const expiresAt = Date.now() + 7 * 86400_000
  run('DELETE FROM reader_invitations WHERE expires_at <= ?', Date.now())
  run('INSERT INTO reader_invitations(digest, inviter_id, expires_at) VALUES(?,?,?)', invitationDigest(code), userId, expiresAt)
  return { code, expiresAt }
}

export function consumeInvitation(input: unknown) {
  if (input == null || input === '') return
  if (typeof input !== 'string' || !run(`DELETE FROM reader_invitations WHERE digest = ? AND expires_at > ?
    AND EXISTS (SELECT 1 FROM users WHERE id = inviter_id AND status = 'active')`, invitationDigest(input.trim()), Date.now()).changes) {
    throw new HttpError(400, '邀请码无效、已使用或已过期', 'INVALID_INVITATION')
  }
}

export function checkedEmail(input: unknown) {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : ''
  const message = emailError(email)
  if (message) throw new HttpError(400, message, 'INVALID_EMAIL')
  if (!mailEnabled) throw new HttpError(503, '暂未开放邮箱验证', 'MAIL_DISABLED')
  return email
}

function codeDigest(id: string, owner: string, code: string) {
  return createHmac('sha256', config.mailKey!).update(`${id}:${owner}:${code}`).digest('hex')
}

function verifiedOwner(email: string) {
  const owner = get<{ id: string }>(
    `SELECT users.id FROM verified_emails JOIN users ON users.id = user_id
     WHERE verified_emails.email = ? AND users.email = ? AND users.status = 'active'`, email, email,
  )
  return owner && !isDisabledDemo(owner.id) ? owner.id : undefined
}

export async function requestEmailCode(input: Record<string, unknown>, userId?: string) {
  const email = checkedEmail(input.email)
  const purpose = input.purpose
  if (purpose !== 'register' && purpose !== 'bind' && purpose !== 'reset') throw new HttpError(400, '验证码用途不正确', 'INVALID_PURPOSE')
  if (purpose === 'bind' && !userId) throw new HttpError(401, '请先登录', 'UNAUTHORIZED')
  const owner = purpose === 'reset' ? verifiedOwner(email) : purpose === 'bind' ? userId! : ''
  if (purpose !== 'reset' && identifierTaken(email, owner)) throw new HttpError(409, '此邮箱不可用，请更换邮箱或登录', 'EMAIL_TAKEN')
  const id = uid('challenge')
  const code = purpose === 'reset' ? randomBytes(32).toString('base64url') : randomInt(1_000_000).toString().padStart(6, '0')
  const now = Date.now()
  transaction(() => {
    run('DELETE FROM email_challenges WHERE expires_at <= ?', now)
    if (get('SELECT 1 FROM email_challenges WHERE email = ? AND created_at > ?', email, now - 60_000)) {
      throw new HttpError(429, '验证码已请求，请稍后再试', 'EMAIL_COOLDOWN')
    }
    run(`INSERT OR REPLACE INTO email_challenges(id, email, purpose, digest, created_at, expires_at)
         VALUES(?, ?, ?, ?, ?, ?)`, id, email, purpose, codeDigest(id, owner ?? 'missing', code), now, now + (purpose === 'reset' ? 1800_000 : 600_000))
  })
  if (owner !== undefined) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${config.mailKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: config.mailFrom, to: [email], subject: `海风团 · ${labels[purpose]}`,
          text: purpose === 'reset'
            ? `请在 30 分钟内打开链接重置密码。请勿转发此邮件。若非本人操作，请忽略本邮件。\n${config.siteUrl}/forgot-password#${new URLSearchParams({ email, code })}`
            : `你正在${labels[purpose]}。验证码：${code}，10 分钟内有效。请勿向他人透露。若非本人操作，请忽略本邮件。`,
        }),
      })
      if (!response.ok || !(await response.json() as { id?: string }).id) throw new Error('delivery failed')
    } catch {
      run('DELETE FROM email_challenges WHERE id = ?', id)
      throw new HttpError(503, '邮件暂时无法发送，请稍后重试', 'MAIL_FAILED')
    }
  }
  return { accepted: true }
}

export function consumeEmailCode<Result>(email: string, purpose: Purpose, code: unknown, userId: string, action: (owner: string) => Result) {
  const result = transaction(() => {
    const owner = purpose === 'reset' ? verifiedOwner(email) : userId
    const challenge = get<{ id: string; digest: string }>(
      'SELECT id, digest FROM email_challenges WHERE email = ? AND purpose = ? AND attempts < 5 AND expires_at > ?',
      email, purpose, Date.now(),
    )
    if (!challenge) return null
    const pattern = purpose === 'reset' ? /^[\w-]{43}$/ : /^\d{6}$/
    if (owner === undefined || typeof code !== 'string' || !pattern.test(code) || codeDigest(challenge.id, owner, code) !== challenge.digest) {
      run('UPDATE email_challenges SET attempts = attempts + 1 WHERE id = ?', challenge.id)
      return null
    }
    run('DELETE FROM email_challenges WHERE id = ?', challenge.id)
    return { value: action(owner) }
  })
  if (!result) throw new HttpError(400, '验证码不正确或已失效，请检查或重新发送', 'INVALID_CODE')
  return result.value
}

export function verifyEmail(userId: string, email: string) {
  if (identifierTaken(email, userId)) throw new HttpError(409, '此邮箱不可用，请更换邮箱或登录', 'EMAIL_TAKEN')
  run('DELETE FROM email_challenges WHERE email = ? OR email = (SELECT email FROM users WHERE id = ?)', email, userId)
  run('UPDATE users SET email = ?, updated_at = ? WHERE id = ?', email, nowIso(), userId)
  run(`INSERT INTO verified_emails(user_id, email, verified_at) VALUES(?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, verified_at = excluded.verified_at`, userId, email, nowIso())
}
