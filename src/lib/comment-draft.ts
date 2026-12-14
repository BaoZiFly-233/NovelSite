import { stickerLimit, tiebaFaces, type CommentMedia } from '../../shared/contracts/comment'

export interface CommentDraft {
  topic?: string
  text: string
  media: CommentMedia[]
  attempt: { body: string; id: string } | null
  chapterVersion?: string
}

export function readCommentDraft(key: string): CommentDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof value?.text !== 'string' || value.text.length > 10000 || !Array.isArray(value.media) || value.media.length > stickerLimit + 3) return null
    if (value.media.some((item: CommentMedia) => !['image', 'sticker'].includes(item?.kind) || typeof item.url !== 'string' || !(item.url.startsWith('/uploads/') || tiebaFaces.has(item.url)))) return null
    return value
  } catch { return null }
}

export function saveCommentDraft(key: string, draft: CommentDraft) {
  try {
    if (!draft.text && !draft.media.length) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(draft))
  } catch { return false }
  return true
}
