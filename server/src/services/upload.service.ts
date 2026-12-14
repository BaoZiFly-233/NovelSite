import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { all, run } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { storage } from '../lib/storage.ts'

export async function processImage(buffer: Buffer, ownerId: string, purpose: string) {
  let processed: Buffer
  let thumbnail: Buffer | undefined
  try {
    const image = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'warning' }).rotate()
    if (purpose === 'avatar') processed = await image.resize(256, 256, { fit: 'cover' }).webp({ quality: 82 }).toBuffer()
    else if (purpose === 'banner') processed = await image.resize(2160, 1080, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer()
    else if (purpose === 'cover') {
      processed = await image.clone().resize(960, 1440, { fit: 'cover' }).webp({ quality: 85 }).toBuffer()
      thumbnail = await image.resize(480, 720, { fit: 'cover' }).webp({ quality: 82 }).toBuffer()
    } else if (purpose === 'comic') processed = await image.resize(2560, 8192, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 92 }).toBuffer()
    else processed = await image.resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()
  } catch { throw new HttpError(400, '图片无法解码或尺寸过大', 'INVALID_IMAGE') }
  const hash = createHash('sha256').update(processed).digest('hex')
  const key = `${hash.slice(0, 2)}/${hash}.webp`
  const url = await storage.put(key, processed, 'image/webp')
  let thumbnailUrl: string | undefined
  if (thumbnail) thumbnailUrl = await storage.put(`${hash.slice(0, 2)}/${hash}-480.webp`, thumbnail, 'image/webp')
  const uploadedAt = new Date().toISOString()
  run(`INSERT INTO upload_assets(hash, storage_key, url, owner_id, size, purpose, created_at, unreferenced_since)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(hash) DO UPDATE SET unreferenced_since = CASE WHEN upload_assets.unreferenced_since IS NULL THEN NULL ELSE excluded.unreferenced_since END`,
  hash, key, url, ownerId, processed.length, purpose, uploadedAt, uploadedAt)
  if (purpose === 'image') run('INSERT OR IGNORE INTO comment_uploads(user_id, url) VALUES(?, ?)', ownerId, url)
  if (purpose === 'comic') {
    const { width, height } = await sharp(processed).metadata()
    run('INSERT OR IGNORE INTO comic_uploads(user_id,url,width,height) VALUES(?,?,?,?)', ownerId, url, width, height)
  }
  if (purpose === 'banner') run('INSERT INTO profile_banners(user_id, url) VALUES(?, ?) ON CONFLICT(user_id) DO UPDATE SET url = excluded.url', ownerId, url)
  return { url, thumbnailUrl, size: processed.length, mimeType: 'image/webp', ownerId, uploadedAt }
}

export async function cleanupUploads(now = new Date()): Promise<number> {
  const timestamp = now.toISOString()
  const referenced = `EXISTS(SELECT 1 FROM users WHERE avatar_url = upload_assets.url OR avatar_url LIKE '%' || upload_assets.url)
    OR EXISTS(SELECT 1 FROM books WHERE cover_url = upload_assets.url OR cover_url LIKE '%' || upload_assets.url OR cover_url LIKE '%' || replace(upload_assets.url, '.webp', '-480.webp'))
    OR EXISTS(SELECT 1 FROM promos WHERE image = upload_assets.url OR image LIKE '%' || upload_assets.url)
    OR EXISTS(SELECT 1 FROM profile_banners WHERE url = upload_assets.url)
    OR EXISTS(SELECT 1 FROM comic_assets WHERE url = upload_assets.url)
    OR EXISTS(SELECT 1 FROM comment_uploads WHERE url = upload_assets.url AND saved_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM comment_media m JOIN comments c ON c.id = m.comment_id WHERE m.url = upload_assets.url AND c.status = 'visible')`
  run(`UPDATE upload_assets SET unreferenced_since = NULL WHERE ${referenced}`)
  run(`UPDATE upload_assets SET unreferenced_since = ? WHERE unreferenced_since IS NULL AND NOT (${referenced})`, timestamp)
  const expired = all<{ hash: string; storage_key: string; purpose: string }>('SELECT hash, storage_key, purpose FROM upload_assets WHERE unreferenced_since < ? LIMIT 100', new Date(now.getTime() - 7 * 86_400_000).toISOString())
  for (const asset of expired) {
    await storage.remove(asset.storage_key)
    await storage.remove(asset.storage_key.replace('.webp', '-480.webp'))
    run('DELETE FROM upload_assets WHERE hash = ?', asset.hash)
  }
  return expired.length
}
