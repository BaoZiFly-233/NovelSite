import sharp from 'sharp'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { pushNotification } from './notification.service.ts'
import { tiebaFieldError } from '../../../shared/contracts/content-rules.ts'
import { readPrivateImage, storePrivateImage } from '../lib/private-media.ts'
import { storage } from '../lib/storage.ts'

interface Application {
  id: string
  status: 'pending' | 'approved' | 'rejected'
  nickname: string
  followedBars: string
  profileUrl: string | null
  note: string
  createdAt: string
}

function profileUrl(input: unknown) {
  if (input == null || (typeof input === 'string' && !input.trim())) return null
  const link = typeof input === 'string' && input.length <= 2048 ? URL.parse(input.trim()) : null
  if (!link || link.origin !== 'https://tieba.baidu.com' || link.username || link.password) {
    throw new HttpError(400, '请使用 https://tieba.baidu.com 的完整链接', 'INVALID_TIEBA_URL')
  }
  const key = link.searchParams.has('id') ? 'id' : 'un'
  const value = link.searchParams.get(key)?.trim()
  if (link.pathname !== '/home/main' || !value || value.length > 128) {
    throw new HttpError(400, '请填写贴吧个人主页链接，或留空', 'INVALID_PROFILE')
  }
  return `https://tieba.baidu.com/home/main?${key}=${encodeURIComponent(value)}`
}

function field(input: unknown, label: string, limit: number) {
  const value = typeof input === 'string' ? input.trim() : ''
  const message = tiebaFieldError(value, label, limit)
  if (message) throw new HttpError(400, message, 'INVALID_TIEBA_FIELD')
  return value
}

const defaults = { badge: true, nickname: true, followedBars: false, profileUrl: true }
type Visibility = typeof defaults

function checkVisibility(input: unknown): Visibility {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).length !== Object.keys(defaults).length ||
    Object.keys(defaults).some(key => typeof Reflect.get(input, key) !== 'boolean')) {
    throw new HttpError(400, '请确认各项公开设置', 'INVALID_VISIBILITY')
  }
  return input as Visibility
}

function saveVisibility(id: string, input: unknown) {
  const flags = checkVisibility(input)
  run(`INSERT INTO tieba_visibility(review_id, badge, nickname, followed_bars, profile_url) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(review_id) DO UPDATE SET badge = excluded.badge, nickname = excluded.nickname,
      followed_bars = excluded.followed_bars, profile_url = excluded.profile_url`,
    id, Number(flags.badge), Number(flags.nickname), Number(flags.followedBars), Number(flags.profileUrl))
}

export function myTieba(userId: string) {
  const item = get<Application>(`SELECT id, status, nickname, followed_bars AS followedBars, profile_url AS profileUrl, note, created_at AS createdAt
    FROM tieba_reviews WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, userId) ?? null
  if (!item) return null
  const flags = get<Record<string, number>>('SELECT * FROM tieba_visibility WHERE review_id = ?', item.id)
  return { ...item, visibility: {
    badge: flags?.badge === 1, nickname: flags?.nickname === 1,
    followedBars: flags?.followed_bars === 1, profileUrl: flags?.profile_url === 1,
  } }
}

export function updateVisibility(userId: string, input: Record<string, unknown>) {
  return transaction(() => {
    const item = myTieba(userId)
    if (!item || item.id !== input.id || item.status === 'rejected') {
      throw new HttpError(409, '资料已变更，请刷新后重试', 'APPLICATION_CHANGED')
    }
    saveVisibility(item.id, input.visibility)
    return myTieba(userId)!
  })
}

export function publicTieba(userId: string) {
  const row = get<{ badge: number; nickname: string | null; followedBars: string | null; profileUrl: string | null }>(`
    SELECT v.badge, CASE WHEN v.nickname = 1 THEN r.nickname END AS nickname,
      CASE WHEN v.followed_bars = 1 THEN NULLIF(r.followed_bars, '') END AS followedBars,
      CASE WHEN v.profile_url = 1 THEN r.profile_url END AS profileUrl
    FROM tieba_reviews r JOIN tieba_visibility v ON v.review_id = r.id
    WHERE r.user_id = ? AND r.status = 'approved'`, userId)
  if (!row || !(row.badge || row.nickname || row.followedBars || row.profileUrl)) return undefined
  return { badge: row.badge === 1 || undefined, nickname: row.nickname ?? undefined,
    followedBars: row.followedBars ?? undefined, profileUrl: row.profileUrl ?? undefined }
}

export async function screenshot(file: unknown) {
  if (!(file instanceof File) || !file.size) throw new HttpError(400, '请上传截图', 'PROOF_REQUIRED')
  if (file.size > 4 * 1024 * 1024) throw new HttpError(413, '截图不能超过 4MB', 'FILE_TOO_LARGE')
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new HttpError(400, '请上传 PNG、JPEG 或 WebP 截图', 'INVALID_MIME')
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000, failOn: 'warning' })
    const metadata = await image.metadata()
    if (`image/${metadata.format}` !== file.type || (metadata.pages ?? 1) > 1) throw new Error()
    return await image.rotate().resize(1600, 3200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer()
  } catch { throw new HttpError(400, '截图无法读取或尺寸过大', 'INVALID_IMAGE') }
}

export async function submitTieba(userId: string, input: Record<string, unknown>) {
  const nickname = field(input.nickname, '贴吧昵称', 64)
  const profile = profileUrl(input.profileUrl)
  let visibility = input.visibility
  if (typeof visibility === 'string') {
    try { visibility = JSON.parse(visibility) } catch { throw new HttpError(400, '请确认各项公开设置', 'INVALID_VISIBILITY') }
  }
  const existing = myTieba(userId)
  if (existing && existing.status !== 'rejected') throw new HttpError(409, '已提交资料，请刷新查看审核状态', 'ALREADY_SUBMITTED')
  const resolvedVisibility = checkVisibility(visibility === undefined ? existing?.visibility ?? defaults : visibility)
  const proof = await screenshot(input.proof)
  const proofKey = await storePrivateImage(proof, 'tieba')
  try {
    return transaction(() => {
      const previous = myTieba(userId)
      if (previous && previous.status !== 'rejected') throw new HttpError(409, '已提交资料，请刷新查看审核状态', 'ALREADY_SUBMITTED')
      const id = uid('tb')
      run(`INSERT INTO tieba_reviews(id, user_id, nickname, followed_bars, profile_url, created_at) VALUES(?, ?, ?, ?, ?, ?)`,
        id, userId, nickname, '', profile, nowIso())
      run('INSERT INTO tieba_review_proofs(review_id, image, image_key) VALUES(?, ?, ?)', id, null, proofKey)
      saveVisibility(id, resolvedVisibility)
      return myTieba(userId)!
    })
  } catch (error) {
    if (!get('SELECT 1 FROM tieba_review_proofs WHERE image_key = ? LIMIT 1', proofKey)) {
      void storage.remove(proofKey).catch(() => {})
    }
    throw error
  }
}

export function pendingTieba() {
  return all(`SELECT a.id, a.nickname, a.followed_bars AS followedBars, a.profile_url AS profileUrl, a.created_at AS createdAt, u.name, u.handle,
    EXISTS(SELECT 1 FROM tieba_review_proofs WHERE review_id = a.id) AS hasProof
    FROM tieba_reviews a JOIN users u ON u.id = a.user_id WHERE a.status = 'pending' ORDER BY a.created_at, a.rowid LIMIT 50`)
}

export async function tiebaProof(id: string) {
  const proof = get<{ image: Uint8Array | null; image_key: string }>(`SELECT p.image, p.image_key FROM tieba_review_proofs p JOIN tieba_reviews r ON r.id = p.review_id
    WHERE p.review_id = ? AND r.status = 'pending'`, id)
  if (!proof) throw new HttpError(404, '没有待审截图', 'PROOF_NOT_FOUND')
  const image = await readPrivateImage(proof.image_key, proof.image)
  if (!image) throw new HttpError(404, '没有待审截图', 'PROOF_NOT_FOUND')
  return { image: `data:image/webp;base64,${image.toString('base64')}` }
}

export function reviewTieba(actor: AuthUser, id: string, input: Record<string, unknown>, ip: string) {
  const { action } = input
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (action !== 'approve' && action !== 'reject') throw new HttpError(400, '请选择审核结果', 'INVALID_ACTION')
  const approved = action === 'approve'
  if ((!approved && !note) || note.length > 500) throw new HttpError(400, '退回须写明原因，最多 500 字', 'INVALID_NOTE')
  let removableKey: string | null = null
  const result = transaction(() => {
    const row = get<{ userId: string; status: string; active: number }>(
      `SELECT a.user_id AS userId, a.status, u.status = 'active' AS active
       FROM tieba_reviews a JOIN users u ON u.id = a.user_id WHERE a.id = ?`, id)
    if (!row) throw new HttpError(404, '未找到申请', 'APPLICATION_NOT_FOUND')
    if (row.userId === actor.id) throw new HttpError(403, '不能审核本人的申请', 'FORBIDDEN')
    if (row.status !== 'pending') throw new HttpError(409, '申请不在待审队列', 'ALREADY_REVIEWED')
    if (approved && !row.active) throw new HttpError(409, '申请人账号不可用', 'ACCOUNT_CHANGED')
    const proofKey = get<{ image_key: string }>('SELECT image_key FROM tieba_review_proofs WHERE review_id = ?', id)?.image_key ?? null
    const status = approved ? 'approved' : 'rejected'
    run('UPDATE tieba_reviews SET status = ?, reviewed_by = ?, reviewed_at = ?, note = ? WHERE id = ?', status, actor.id, nowIso(), note, id)
    run('DELETE FROM tieba_review_proofs WHERE review_id = ?', id)
    if (proofKey && !get('SELECT 1 FROM tieba_review_proofs WHERE image_key = ? LIMIT 1', proofKey)) {
      removableKey = proofKey
    }
    audit({ actorId: actor.id, action: 'admin.tieba.' + action, targetType: 'tieba_application', targetId: id, ip })
    pushNotification({ userId: row.userId, type: 'system', link: '/settings', title: '资料审核结果已更新',
      content: '请前往设置查看审核结果。' })
    return { id, status }
  })
  if (removableKey) void storage.remove(removableKey).catch(() => {})
  return result
}
