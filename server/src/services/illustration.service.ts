import { maxCaption, maxIllustrations, minIllustrationWidth, moveArt, splitParagraphs } from '../../../shared/contracts/illustrations.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'
import { all, get, run } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { readPrivateImage } from '../lib/private-media.ts'
import type { AuthUser } from '../types.ts'
import { hasDuty } from './staff.service.ts'

export function chapterArt(id: string): Illustration[] {
  const row = get<{ pictures: string }>('SELECT pictures FROM chapter_art WHERE chapter_id=?', id)
  return row ? JSON.parse(row.pictures) : []
}

type Source = { content: string; illustrations?: Illustration[] }

export function arrangeIllustrations(owner: string, content: string, input: unknown, previous?: Source): Illustration[] {
  const prior = previous?.illustrations ?? []
  const data = input === undefined ? moveArt(prior, previous?.content ?? '', content) : input
  if (!Array.isArray(data) || data.length > maxIllustrations) throw new HttpError(400, `每章最多插入 ${maxIllustrations} 张插画`, 'INVALID_ILLUSTRATIONS')
  if (!data.length) return []
  const count = Math.max(1, splitParagraphs(content).length)
  const urls = data.map(picture => {
    if (!picture || typeof picture.url !== 'string' || picture.url.length > 512) throw new HttpError(400, '插图格式不正确', 'INVALID_ILLUSTRATION')
    return picture.url
  })
  const available = new Map(prior.map(picture => [picture.url, { width: picture.width, height: picture.height }]))
  for (const row of all<{ url: string; width: number; height: number }>(`SELECT url,width,height FROM comic_uploads
    WHERE user_id=? AND url IN (SELECT value FROM json_each(?))`, owner, JSON.stringify(urls))) available.set(row.url, row)
  return data.map(({ url, anchor, position, caption, align, sizePercent }, index) => {
    const size = available.get(url)
    if (!size || !Number.isInteger(anchor) || anchor < 0 || anchor >= count || !['before','after'].includes(position) ||
        typeof caption !== 'string' || caption.length > maxCaption || !['left','center','right'].includes(align) ||
        !Number.isSafeInteger(sizePercent) || sizePercent < minIllustrationWidth || sizePercent > 100) {
      throw new HttpError(400, `请核对第 ${index + 1} 张插画的归属、段落、位置、宽度和图注`, 'INVALID_ILLUSTRATION')
    }
    return { anchor, position, url, width: size.width, height: size.height, caption, sizePercent, align }
  })
}

export function writeChapterArt(chapterId: string, pictures: Illustration[]) {
  run('DELETE FROM comic_assets WHERE chapter_id=?', chapterId)
  if (!pictures.length) {
    run('DELETE FROM chapter_art WHERE chapter_id=?', chapterId)
    return
  }
  const value = JSON.stringify(pictures)
  run(`INSERT INTO chapter_art(chapter_id,pictures) VALUES(?,?)
    ON CONFLICT(chapter_id) DO UPDATE SET pictures=excluded.pictures`, chapterId, value)
  run(`INSERT OR IGNORE INTO comic_assets(chapter_id,url)
    SELECT ?,a.url FROM json_each(?) p JOIN upload_assets a ON a.url=json_extract(p.value, '$.url')`, chapterId, value)
}

export function attachSubmissionArt(id: string, urls: string[]) {
  if (!urls.length) return
  run(`INSERT OR IGNORE INTO submission_assets(submission_id,url)
    SELECT ?,a.url FROM json_each(?) p JOIN upload_assets a ON a.url=p.value`, id, JSON.stringify(urls))
}

function canReviewArt(user: AuthUser, url: string) {
  if (!hasDuty(user, 'editor')) return false
  return !!get(`SELECT 1 FROM submission_assets a JOIN editorial_submissions s ON s.id=a.submission_id JOIN books b ON b.id=s.book_id
    WHERE a.url=? AND s.author_id<>? AND b.author_id<>? AND (?=1 OR (s.owner_id=? AND s.expires>?) OR EXISTS(
      SELECT 1 FROM editorial_events e WHERE e.submission_id=s.id AND e.actor_id=? AND e.action IN ('approve','return'))) LIMIT 1`,
    url, user.id, user.id, Number(hasDuty(user, 'managing_editor')), user.id, Date.now(), user.id)
}

export async function readChapterArt(viewer: AuthUser | null, hash: string) {
  const url = '/api/v1/art/' + hash
  const asset = get<{ storage_key: string; owner_id: string }>(`SELECT storage_key,owner_id FROM upload_assets WHERE url=? AND purpose='comic'`, url)
  const missing = new HttpError(404, '图片不存在', 'ART_NOT_FOUND')
  if (!asset) throw missing
  const published = get(`SELECT 1 FROM comic_assets a JOIN chapters c ON c.id=a.chapter_id JOIN books b ON b.id=c.book_id
    WHERE a.url=? AND c.status='published' AND b.visibility='public' LIMIT 1`, url)
  if (!published && (!viewer || (viewer.id !== asset.owner_id && !canReviewArt(viewer, url)))) throw missing
  const bytes = await readPrivateImage(asset.storage_key)
  if (!bytes) throw missing
  return bytes
}
