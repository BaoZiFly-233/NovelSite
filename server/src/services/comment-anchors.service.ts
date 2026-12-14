import { createHash } from 'node:crypto'
import { all, run } from '../db/client.ts'

function digest(text: string) {
  return createHash('sha256').update(text.trim()).digest('hex')
}

function positions(lines: string[]) {
  const matches = new Map<string, number[]>()
  lines.forEach((line, index) => {
    const key = digest(line)
    const indices = matches.get(key) ?? []
    indices.push(index)
    matches.set(key, indices)
  })
  return matches
}

export function relocateParagraphComments(chapterId: string, before: string[], after: string[]) {
  if (before.length === after.length && before.every((line, index) => line === after[index])) return
  const active = all<{ para_index: number }>(`SELECT DISTINCT para_index FROM comments WHERE chapter_id = ? AND target_type = 'paragraph'`, chapterId)
  const detached = all<{ text_hash: string }>('SELECT DISTINCT text_hash FROM detached_paragraph_comments WHERE chapter_id = ?', chapterId)
  if (!active.length && !detached.length) return
  const oldPositions = positions(before)
  const newPositions = positions(after)
  const moves: [number, number | null][] = []
  for (const { para_index: index } of active) {
    const text = before[index]
    if (text == null) continue
    const key = digest(text)
    const matches = newPositions.get(key) ?? []
    const originals = oldPositions.get(key) ?? []
    let destination = matches.length === 1 && originals.length === 1 ? matches[0] : undefined
    if (destination === undefined && matches.length) {
      const contextual = (lines: string[], candidate: number) => before[index - 1] === lines[candidate - 1] && before[index + 1] === lines[candidate + 1]
      const candidates = matches.filter(candidate => contextual(after, candidate))
      if (candidates.length === 1 && originals.filter(candidate => contextual(before, candidate)).length === 1) destination = candidates[0]
    }
    if (destination === index) continue
    moves.push([index, destination ?? null])
    if (destination === undefined) {
      run(`INSERT INTO detached_paragraph_comments(comment_id, chapter_id, text_hash, original_index)
        SELECT id, chapter_id, ?, para_index FROM comments WHERE chapter_id = ? AND target_type = 'paragraph' AND para_index = ?`, key, chapterId, index)
    }
    run(`UPDATE comments SET para_index = ? WHERE chapter_id = ? AND target_type = 'paragraph' AND para_index = ?`, -index - 1, chapterId, index)
    run('UPDATE paragraph_comment_pins SET para_index = ? WHERE chapter_id = ? AND para_index = ?', -index - 1, chapterId, index)
  }
  for (const [index, destination] of moves) {
    const targetId = destination == null ? chapterId : `${chapterId}:${destination}`
    run(`UPDATE comments SET para_index = ?, target_type = ?, target_id = ? WHERE chapter_id = ? AND target_type = 'paragraph' AND para_index = ?`,
      destination, destination == null ? 'chapter' : 'paragraph', targetId, chapterId, -index - 1)
    if (destination == null) run('DELETE FROM paragraph_comment_pins WHERE chapter_id = ? AND para_index = ?', chapterId, -index - 1)
    else run('UPDATE paragraph_comment_pins SET para_index = ? WHERE chapter_id = ? AND para_index = ?', destination, chapterId, -index - 1)
  }
  let restored = false
  for (const { text_hash: hash } of detached) {
    const matches = newPositions.get(hash)
    if (matches?.length !== 1 || oldPositions.has(hash)) continue
    run(`UPDATE comments SET target_type = 'paragraph', target_id = ?, para_index = ? WHERE id IN (
      SELECT comment_id FROM detached_paragraph_comments WHERE chapter_id = ? AND text_hash = ?)`, `${chapterId}:${matches[0]}`, matches[0], chapterId, hash)
    run('DELETE FROM detached_paragraph_comments WHERE chapter_id = ? AND text_hash = ?', chapterId, hash)
    restored = true
  }
  if (moves.length || restored) {
    run(`UPDATE notifications AS n SET link = '/read/' || c.book_id || '/' || c.chapter_id || '?' ||
      CASE WHEN c.para_index IS NULL THEN '' ELSE 'p=' || c.para_index || '&' END || 'comment=' || c.id
      FROM comments c WHERE c.chapter_id = ? AND n.book_id = c.book_id AND n.link LIKE '%comment=%'
      AND c.id = substr(n.link, instr(n.link, 'comment=') + 8)`, chapterId)
  }
}
