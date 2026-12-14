import { all, count, get, run } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso } from '../lib/utils.ts'
import { commentMediaLimit, stickerLimit, stickerSlot, tiebaFaces, type CommentMedia } from '../../../shared/contracts/comment.ts'

export function parseMedia(value: unknown = [], targetType: string, content: string): CommentMedia[] {
  const slots = content.split(stickerSlot).length - 1
  if (!Array.isArray(value) || slots > stickerLimit || value.length > commentMediaLimit(targetType) + slots) throw new HttpError(400, '评论图片或表情数量超限', 'INVALID_MEDIA')
  if (slots > value.length || value.slice(0, slots).some(item => item?.kind !== 'sticker')) throw new HttpError(400, '表情与正文不匹配', 'INVALID_MEDIA')
  return value.map(item => {
    if (typeof item?.url !== 'string' || item.url.length > 1024 || !['image', 'sticker'].includes(item.kind)) throw new HttpError(400, '评论附件格式不正确', 'INVALID_MEDIA')
    return { url: item.url, kind: item.kind }
  })
}

export function attachMedia(userId: string, commentId: string, media: CommentMedia[]) {
  media.forEach(({ url, kind }, position) => {
    if (kind === 'sticker' && tiebaFaces.has(url)) {
      run('INSERT INTO comment_faces(comment_id, position, url) VALUES(?, ?, ?)', commentId, position, url)
      return
    }
    if (!get('SELECT 1 FROM comment_uploads WHERE user_id = ? AND url = ?', userId, url)) throw new HttpError(400, '请重新上传图片或收藏表情', 'INVALID_MEDIA')
    run('INSERT INTO comment_media(comment_id, position, url, kind) VALUES(?, ?, ?, ?)', commentId, position, url, kind)
  })
}

export function stickers(userId: string) {
  return all<{ url: string }>('SELECT url FROM comment_uploads WHERE user_id = ? AND saved_at IS NOT NULL ORDER BY saved_at DESC, url', userId).map(row => row.url)
}

export function saveSticker(userId: string, url: string, saved: unknown, source: unknown) {
  if (saved === false) {
    run('UPDATE comment_uploads SET saved_at = NULL WHERE user_id = ? AND url = ?', userId, url)
  } else {
    const own = get<{ saved_at: string | null }>('SELECT saved_at FROM comment_uploads WHERE user_id = ? AND url = ?', userId, url)
    if (saved !== true || (!own && !(typeof source === 'string' && get(`SELECT 1 FROM comment_media m JOIN comments c ON c.id = m.comment_id WHERE c.id = ? AND c.status = 'visible' AND m.url = ? AND m.kind = 'sticker'`, source, url)))) {
      throw new HttpError(400, '请先上传表情或从评论中收藏', 'INVALID_STICKER')
    }
    if (!own?.saved_at && count('SELECT COUNT(*) AS n FROM comment_uploads WHERE user_id = ? AND saved_at IS NOT NULL', userId) >= 100) throw new HttpError(400, '最多收藏 100 个表情', 'STICKER_LIMIT')
    run('INSERT INTO comment_uploads(user_id, url, saved_at) VALUES(?, ?, ?) ON CONFLICT(user_id, url) DO UPDATE SET saved_at = excluded.saved_at', userId, url, nowIso())
  }
  return stickers(userId)
}
