import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { Secret, TOTP } from 'otpauth'
import type { FactorResult, SecurityInfo } from '../../../shared/contracts/security.ts'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { RateLimiter } from '../lib/rate-limit.ts'
import { closeUserStreams } from '../lib/sse.ts'
import { nowIso } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'

interface Factor { sealed: string; pending_session: string | null; expires_at: number | null; last_counter: number; enabled_at: string | null }
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const unavailable = () => new HttpError(503, '验证器服务暂不可用，请联系管理员', 'FACTOR_UNAVAILABLE')
const invalid = () => new HttpError(400, '验证码不正确、已过期或已使用', 'INVALID_FACTOR')
const current = (id: string) => get<Factor>('SELECT * FROM account_factors WHERE user_id=?', id)
const period = 30
const attempts = new RateLimiter(60_000, 20_000)

function encryptionKey() {
  const value = process.env.TOTP_ENCRYPTION_KEY
  if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return null
  const key = Buffer.from(value, 'base64')
  return key.length === 32 && key.toString('base64') === value ? key : null
}

function seal(userId: string, secret: string) {
  const key = encryptionKey()
  if (!key) throw unavailable()
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(userId))
  return Buffer.concat([iv, cipher.update(secret, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64')
}

function open(userId: string, sealed: string) {
  const key = encryptionKey()
  if (!key) throw unavailable()
  const bytes = Buffer.from(sealed,'base64')
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0,12))
    cipher.setAAD(Buffer.from(userId))
    cipher.setAuthTag(bytes.subarray(-16))
    return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString('utf8')
  } catch { throw unavailable() }
}

export function securityInfo(userId: string): SecurityInfo {
  return { available: !!encryptionKey(), enabled: !!current(userId)?.enabled_at,
    remaining: get<{ n: number }>('SELECT count(*) AS n FROM recovery_codes WHERE user_id=?',userId)!.n,
    trusted: all('SELECT id,agent,expires_at AS expiresAt FROM trusted_devices WHERE user_id=? AND expires_at>? ORDER BY expires_at DESC',userId,Date.now()) }
}

function verify(userId: string, factor: Factor, input: unknown) {
  const code = typeof input === 'string' ? input.replace(/[\s-]/g,'').toUpperCase() : ''
  if (!code) throw new HttpError(400, '请输入验证器动态码或一次性恢复码', 'FACTOR_REQUIRED')
  if (attempts.limited(userId, 10)) throw new HttpError(429, '验证次数过多，请稍后重试', 'RATE_LIMITED')
  if (factor.enabled_at && /^[0-9A-F]{24}$/.test(code)) {
    if (!run('DELETE FROM recovery_codes WHERE user_id=? AND digest=?',userId,digest(userId + ':' + code)).changes) throw invalid()
    run('DELETE FROM trusted_devices WHERE user_id=?',userId)
    audit({ actorId: userId, action: 'auth.factor.recovery' })
    return 'recovery'
  }
  if (!/^\d{6}$/.test(code)) throw invalid()
  const totp = new TOTP({ secret: Secret.fromBase32(open(userId,factor.sealed)),period })
  const timestamp = Date.now()
  const delta = totp.validate({ token: code, timestamp, window: 1 })
  if (delta === null) throw invalid()
  const counter = Math.floor(timestamp / (period * 1000)) + delta
  if (!run('UPDATE account_factors SET last_counter=? WHERE user_id=? AND last_counter<?',counter,userId,counter).changes) throw invalid()
  return 'totp'
}

export function checkFactor(userId: string, input: unknown, trusted?: string) {
  const factor = current(userId)
  if (!factor?.enabled_at) return
  if (trusted && get('SELECT 1 FROM trusted_devices WHERE user_id=? AND digest=? AND expires_at>?',userId,digest(trusted),Date.now())) return
  return verify(userId,factor,input)
}

export function rememberDevice(userId: string, agent: string) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = Date.now() + 30 * 86400_000
  run('DELETE FROM trusted_devices WHERE user_id=? AND expires_at<=?',userId,Date.now())
  run('INSERT INTO trusted_devices(id,user_id,digest,agent,expires_at) VALUES(?,?,?,?,?)',randomUUID(),userId,digest(token),agent.slice(0,240),expiresAt)
  run('DELETE FROM trusted_devices WHERE id IN (SELECT id FROM trusted_devices WHERE user_id=? ORDER BY expires_at DESC LIMIT -1 OFFSET 10)',userId)
  return { token, expiresAt: new Date(expiresAt).toISOString() }
}

export function factorAction(user: AuthUser, sessionId: string, input: Record<string,unknown>, assertCurrent: (id: string) => void): FactorResult {
  return transaction(() => {
    assertCurrent(sessionId)
    const id = user.id
    const factor = current(id)
    const { action, code } = input
    if (action === 'start' && !factor?.enabled_at) {
      const totp = new TOTP({ secret: new Secret({ size: 20 }), label: user.handle, issuer: '海风团', period })
      run('INSERT OR REPLACE INTO account_factors(user_id,sealed,pending_session,expires_at) VALUES(?,?,?,?)',id,seal(id,totp.secret.base32),sessionId,Date.now()+600_000)
      return { ...securityInfo(id),setup: { uri: totp.toString(), secret: totp.secret.base32 } }
    }
    if (!factor || (action !== 'enable' && action !== 'disable' && action !== 'replace')) throw new HttpError(409,'验证器状态已变化，请刷新后重试','FACTOR_CHANGED')
    if (action === 'enable') {
      if (factor.enabled_at || factor.pending_session !== sessionId || !factor.expires_at || factor.expires_at <= Date.now()) throw new HttpError(409,'设置已过期，请重新绑定','SETUP_EXPIRED')
      verify(id,factor,code)
      run('UPDATE account_factors SET enabled_at=?,pending_session=NULL,expires_at=NULL WHERE user_id=?',nowIso(),id)
    } else {
      if (!factor.enabled_at) throw new HttpError(409,'尚未启用验证器','FACTOR_CHANGED')
      verify(id,factor,code)
    }
    run('UPDATE sessions SET revoked_at=? WHERE user_id=? AND id!=? AND revoked_at IS NULL',nowIso(),id,sessionId)
    run('DELETE FROM trusted_devices WHERE user_id=?',id)
    closeUserStreams(id, sessionId)
    audit({ actorId:id, action:'auth.factor.' + action })
    if (action === 'disable') {
      run('DELETE FROM account_factors WHERE user_id=?',id)
      return securityInfo(id)
    }
    run('DELETE FROM recovery_codes WHERE user_id=?',id)
    const codes = Array.from({ length: 8 }, () => {
      const value = randomBytes(12).toString('hex').toUpperCase()
      run('INSERT INTO recovery_codes(user_id,digest) VALUES(?,?)',id,digest(id + ':' + value))
      return value.match(/.{6}/g)!.join('-')
    })
    return { ...securityInfo(id),codes }
  })
}
