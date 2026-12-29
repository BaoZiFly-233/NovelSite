import { ApiError, apiPage, apiRequest, getApiToken } from '@/lib/api'
import type { Note } from '@/types'
import { pendingNoteWrites, useReaderService } from './reader.service'

export interface ShelfNote extends Note {
  bookTitle: string
  bookAuthor: string
  updatedAt: string
}

export async function searchNotes(q: string, page: number, signal: AbortSignal) {
  const token = getApiToken()
  const pending = token ? pendingNoteWrites(token) : []
  if (pending.length) await Promise.allSettled(pending)
  signal.throwIfAborted()
  if (token !== getApiToken()) throw new Error('登录账号已更改')
  // 关键词可能来自私人想法，不能写入 URL 或站内搜索历史。
  return apiPage<ShelfNote>(`me/notes/search?page=${page}&pageSize=20`, 'POST', { q }, signal)
}

export async function saveThought(note: ShelfNote, thought: string) {
  const token = getApiToken()
  const updated = await apiRequest<ShelfNote>(`me/notes/${encodeURIComponent(note.id)}`, 'PATCH', {
    thought, expectedUpdatedAt: note.updatedAt,
  })
  if (token !== getApiToken()) throw new Error('登录账号已更改')
  if (updated?.id !== note.id || updated.thought !== thought || !updated.updatedAt) {
    throw new ApiError('未收到保存确认', 'NOTE_UNCONFIRMED')
  }
  useReaderService.setState(state => ({ notes: state.notes.map(item => item.id === note.id ? updated : item) }))
  return updated
}
