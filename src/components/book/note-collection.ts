import type { ShelfNote } from '@/services/notes.service'

type Excerpt = Pick<ShelfNote, 'bookTitle' | 'chapterTitle' | 'text' | 'thought'>

export function formatNoteCollection(notes: readonly Excerpt[]) {
  return notes.map((note, index) => [
    `${index + 1}. 《${note.bookTitle}》`,
    `章节：${note.chapterTitle}`,
    note.text && `划线：${note.text}`,
    note.thought && `想法：${note.thought}`,
  ].filter(Boolean).join('\n')).join('\n\n')
}
