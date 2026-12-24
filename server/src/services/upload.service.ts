import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { all, db, getMeta, run } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { storage } from '../lib/storage.ts'

function hasAllowedRasterMagic(buffer: Buffer): boolean {
  if (buffer.length < 12) return false
  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true
  // WebP
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return true
  // GIF
  const head = buffer.subarray(0, 6).toString('ascii')
  if (head === 'GIF87a' || head === 'GIF89a') return true
  return false
}

export async function processImage(buffer: Buffer, ownerId: string, purpose: string) {
  if (!hasAllowedRasterMagic(buffer)) throw new HttpError(400, '只支持 PNG / JPEG / WebP / GIF 位图图片', 'INVALID_IMAGE')
  let processed: Buffer
  let thumbnail: Buffer | undefined
  let comicSize: { width: number; height: number } | undefined
  try {
    const image = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'warning' }).rotate()
    if (purpose === 'avatar') processed = await image.resize(256, 256, { fit: 'cover' }).webp({ quality: 82 }).toBuffer()
    else if (purpose === 'banner') processed = await image.resize(2160, 1080, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer()
    else if (purpose === 'cover') {
      // 主图与缩略图共享同一输入管线，并发生成但不重复从 Buffer 解码。
      const [main, thumb] = await Promise.all([
        image.clone().resize(960, 1440, { fit: 'cover' }).webp({ quality: 85 }).toBuffer(),
        image.clone().resize(480, 720, { fit: 'cover' }).webp({ quality: 82 }).toBuffer(),
      ])
      processed = main
      thumbnail = thumb
    } else if (purpose === 'comic') {
      const result = await image.resize(2560, 8192, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 92 }).toBuffer({ resolveWithObject: true })
      processed = result.data
      comicSize = { width: result.info.width, height: result.info.height }
    } else processed = await image.resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()
  } catch { throw new HttpError(400, '图片无法解码或尺寸过大', 'INVALID_IMAGE') }
  const digest = createHash('sha256')
  if (comicSize) digest.update(`chapter:${ownerId}:`)
  const hash = digest.update(processed).digest('hex')
  const key = `${comicSize ? 'private/chapters/' : ''}${hash.slice(0, 2)}/${hash}.webp`
  const stored = await storage.put(key, processed, 'image/webp')
  const url = comicSize ? '/api/v1/art/' + hash : stored
  let thumbnailUrl: string | undefined
  if (thumbnail) thumbnailUrl = await storage.put(`${hash.slice(0, 2)}/${hash}-480.webp`, thumbnail, 'image/webp')
  const uploadedAt = new Date().toISOString()
  run(`INSERT INTO upload_assets(hash, storage_key, url, owner_id, size, purpose, created_at, unreferenced_since)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(hash) DO UPDATE SET unreferenced_since = CASE WHEN upload_assets.unreferenced_since IS NULL THEN NULL ELSE excluded.unreferenced_since END`,
  hash, key, url, ownerId, processed.length, purpose, uploadedAt, uploadedAt)
  if (purpose === 'image') run('INSERT OR IGNORE INTO comment_uploads(user_id, url) VALUES(?, ?)', ownerId, url)
  if (purpose === 'comic') {
    run('INSERT OR IGNORE INTO comic_uploads(user_id,url,width,height) VALUES(?,?,?,?)', ownerId, url, comicSize?.width, comicSize?.height)
  }
  if (purpose === 'banner') run('INSERT INTO profile_banners(user_id, url) VALUES(?, ?) ON CONFLICT(user_id) DO UPDATE SET url = excluded.url', ownerId, url)
  return { url, thumbnailUrl, size: processed.length, mimeType: 'image/webp', ownerId, uploadedAt, ...comicSize }
}

const REFERENCE_BATCH = 500

function collectReferenceUrls(): Set<string> {
  const urls = new Set<string>()
  const addUrl = (raw: string) => {
    const value = raw.trim()
    if (!value) return
    const pathOnly = value.split(/[?#]/, 1)[0]!
    if (pathOnly.startsWith('/api/v1/art/')) urls.add(pathOnly)
    if (pathOnly.startsWith('/uploads/')) {
      urls.add(pathOnly)
      if (pathOnly.endsWith('-480.webp')) urls.add(pathOnly.replace(/-480\.webp$/, '.webp'))
    }
  }
  const addValue = (value: unknown) => {
    if (typeof value !== 'string') return
    for (const match of value.matchAll(/\/(?:uploads|api\/v1\/art)\/[A-Za-z0-9_./%-]+/g)) addUrl(match[0])
  }
  const scan = (sql: string, rowidColumn = 'rowid') => {
    let cursor = 0
    for (;;) {
      const separator = sql.includes(' WHERE ') ? 'AND' : 'WHERE'
      const rows = all<{ rowid: number; value: string | null }>(
        `${sql} ${separator} ${rowidColumn} > ? ORDER BY ${rowidColumn} LIMIT ?`,
        cursor,
        REFERENCE_BATCH,
      )
      if (!rows.length) break
      for (const row of rows) addValue(row.value)
      cursor = Number(rows[rows.length - 1]!.rowid)
      if (rows.length < REFERENCE_BATCH) break
    }
  }
  scan('SELECT rowid, avatar_url AS value FROM users WHERE avatar_url IS NOT NULL')
  scan('SELECT rowid, cover_url AS value FROM books WHERE cover_url IS NOT NULL')
  scan('SELECT rowid, image AS value FROM promos WHERE image IS NOT NULL')
  addValue(getMeta('site.display'))
  scan('SELECT rowid, url AS value FROM profile_banners')
  scan('SELECT rowid, url AS value FROM comic_assets')
  scan('SELECT rowid, url AS value FROM submission_assets')
  for (const table of ['drafts', 'draft_versions', 'chapter_versions', 'creator_manuscripts', 'chapter_revisions']) {
    scan(`SELECT rowid, illustrations AS value FROM ${table} WHERE illustrations != '[]'`)
  }
  scan("SELECT rowid, pages AS value FROM chapter_revisions WHERE pages != '[]'")
  scan('SELECT rowid, url AS value FROM comment_uploads WHERE saved_at IS NOT NULL')
  scan("SELECT m.rowid AS rowid, m.url AS value FROM comment_media m JOIN comments c ON c.id = m.comment_id WHERE c.status IN ('visible', 'hidden')", 'm.rowid')
  return urls
}

export async function cleanupUploads(now = new Date()): Promise<number> {
  const timestamp = now.toISOString()
  const references = collectReferenceUrls()
  db.exec('CREATE TEMP TABLE IF NOT EXISTS reference_url(url TEXT PRIMARY KEY) WITHOUT ROWID')
  db.exec('DELETE FROM reference_url')
  const values = [...references]
  for (let index = 0; index < values.length; index += REFERENCE_BATCH) {
    const chunk = values.slice(index, index + REFERENCE_BATCH)
    run(`INSERT OR IGNORE INTO reference_url(url) VALUES ${chunk.map(() => '(?)').join(',')}`, ...chunk)
  }
  // 一次 set-based 更新 referenced 状态，避免每个资产重复 7 次 EXISTS 及 LIKE 扫描。
  run(`UPDATE upload_assets
    SET unreferenced_since = CASE WHEN ref.ref_url IS NOT NULL THEN NULL ELSE COALESCE(upload_assets.unreferenced_since, ?) END
    FROM (
      SELECT a.url AS asset_url, r.url AS ref_url
      FROM upload_assets a LEFT JOIN reference_url r ON r.url = a.url
    ) AS ref
    WHERE upload_assets.url = ref.asset_url`, timestamp)
  const cutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  let removed = 0
  let cursor = ''
  for (;;) {
    const expired = all<{ hash: string; storage_key: string }>(
      'SELECT hash, storage_key FROM upload_assets WHERE unreferenced_since IS NOT NULL AND unreferenced_since < ? AND hash > ? ORDER BY hash LIMIT 100',
      cutoff,
      cursor,
    )
    if (!expired.length) break
    cursor = expired[expired.length - 1]!.hash
    for (const asset of expired) {
      let deleted = 0
      try {
        deleted = Number(run(
          'DELETE FROM upload_assets WHERE hash = ? AND unreferenced_since IS NOT NULL AND unreferenced_since < ?',
          asset.hash,
          cutoff,
        ).changes)
      } catch {
        // 并发写入的新外键引用（如 comic_assets / submission_assets）：保留资产并跳过
        continue
      }
      if (!deleted) continue
      removed += 1
      await storage.remove(asset.storage_key)
      await storage.remove(asset.storage_key.replace('.webp', '-480.webp'))
    }
    if (expired.length < 100) break
  }
  db.exec('DELETE FROM reference_url')
  return removed
}
