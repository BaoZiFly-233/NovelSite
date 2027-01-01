export interface ChapterHit {
  index: number
  offset: number
  end: number
}

export const hitsPerPage = 24

// Use the original UTF-16 indices, including indentation, even for case-insensitive matches.
export function chapterMatches(paragraphs: readonly string[], query: string, page: number) {
  const term = query.trim()
  const hits: ChapterHit[] = []
  let total = 0
  if (!term) return { total, hits }
  const literal = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  const skip = page * hitsPerPage
  for (let index = 0; index < paragraphs.length; index++) {
    const text = paragraphs[index]
    let match
    while ((match = literal.exec(text)) !== null) {
      if (total >= skip && hits.length < hitsPerPage) {
        hits.push({ index, offset: match.index, end: literal.lastIndex })
      }
      total++
    }
  }
  return { total, hits }
}

export function hitContext(text: string, { offset, end }: ChapterHit) {
  let start = Math.max(0, offset - 16)
  let stop = Math.min(text.length, end + 24)
  if (start && /[\uDC00-\uDFFF]/.test(text[start])) start--
  if (stop < text.length && /[\uDC00-\uDFFF]/.test(text[stop])) stop++
  return {
    before: (start ? '…' : '') + text.slice(start, offset),
    match: text.slice(offset, end),
    after: text.slice(end, stop) + (stop < text.length ? '…' : ''),
  }
}
