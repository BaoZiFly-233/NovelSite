import type { BookmarkPosition } from '@/types'

// Offsets count the hidden leading ideographic spaces, but never the comment button.
function textGeometry(paragraph: HTMLElement) {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  const runs: { node: Text; start: number; end: number }[] = []
  let length = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('button')) continue
    const start = length
    length += (node as Text).length
    if (length > start && !node.parentElement?.closest('[hidden]')) runs.push({ node: node as Text, start, end: length })
  }
  const range = document.createRange()
  function rect(offset: number) {
    const run = runs.find(item => item.end > offset)
    if (!run) return
    const index = Math.max(0, offset - run.start)
    range.setStart(run.node, index)
    range.setEnd(run.node, index + 1)
    return range.getBoundingClientRect()
  }
  return { first: runs[0]?.start ?? 0, length, rect }
}

export function bookmarkTop(paragraph: HTMLElement, offset: number) {
  const rect = textGeometry(paragraph).rect(offset)
  return rect?.height ? rect.top : paragraph.getBoundingClientRect().top
}

export function textBookmark(paragraph: HTMLElement, index: number, version: string): BookmarkPosition {
  const { first, length, rect } = textGeometry(paragraph)
  if (first >= length) return { kind: 'text', index, offset: 0, version }
  let left = first
  let right = Math.max(left, length - 1)
  // First visible line below the reading toolbar, even in a multi-screen paragraph.
  while (left < right) {
    const middle = Math.floor((left + right) / 2)
    if ((rect(middle)?.bottom ?? 0) <= 64) left = middle + 1
    else right = middle
  }
  if (left > 0 && /[\uDC00-\uDFFF]/.test(paragraph.textContent.charAt(left))) left--
  return { kind: 'text', index, offset: left, version }
}
