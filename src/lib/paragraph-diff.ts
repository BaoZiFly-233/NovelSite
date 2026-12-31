import { splitParagraphs } from '../../shared/contracts/illustrations.ts'

type Change = { kind: 'same' | 'added' | 'removed'; text: string }

const maxCells = 1_000_000
const maxParagraphs = 2_000
const maxCharacters = 100_000

// 审稿页沿用按段返回的接口。写作与修订对照另限制文本和渲染行数。
export function paragraphDiff(beforeText: string, afterText: string): Change[] {
  const before = splitParagraphs(beforeText)
  const after = splitParagraphs(afterText)
  if (!before.length || !after.length || (before.length + 1) * (after.length + 1) > maxCells) {
    return [...before.map(text => ({ kind: 'removed' as const, text })), ...after.map(text => ({ kind: 'added' as const, text }))]
  }
  return diffLines(before, after)
}

function diffLines(before: string[], after: string[]): Change[] {
  const rows = before.length + 1
  const cols = after.length + 1
  const table = Array.from({ length: rows }, () => new Uint16Array(cols))
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) {
    table[i]![j] = before[i] === after[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  }
  const changes: Change[] = []
  let i = 0
  let j = 0
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      changes.push({ kind: 'same', text: before[i]! })
      i++
      j++
    }
    else if (i < before.length && (j === after.length || table[i + 1]![j]! >= table[i]![j + 1]!)) changes.push({ kind: 'removed', text: before[i++]! })
    else changes.push({ kind: 'added', text: after[j++]! })
  }
  return changes
}

export function conflictPreview(text: string) {
  const limit = 600
  if (text.length <= limit) return text
  // 多看一个完整码点，退到截断处所在字素的起点，避免拆开表情和组合字符。
  const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' })
  const end = graphemes.segment(text.slice(0, limit + 2)).containing(limit)?.index ?? limit
  return text.slice(0, end) + '…'
}

function excerpts(before: string, after: string) {
  let offset = 0
  while (offset < before.length && before[offset] === after[offset]) offset++
  const start = Math.max(0, offset - 120)
  const end = offset + 360
  function excerpt(text: string) {
    // 截断点可能正好落在代理对之间。
    const body = text.slice(start, end).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')
    return (start ? '…' : '') + body + (end < text.length ? '…' : '')
  }
  return { kind: 'summary' as const, before: excerpt(before), after: excerpt(after) }
}

export function compareParagraphs(beforeText: string, afterText: string) {
  if (beforeText === afterText) return { kind: 'identical' as const }
  if (Math.max(beforeText.length, afterText.length) > maxCharacters) return excerpts(beforeText, afterText)
  const before = splitParagraphs(beforeText)
  const after = splitParagraphs(afterText)
  if (before.length + after.length > maxParagraphs || (before.length + 1) * (after.length + 1) > maxCells) {
    return excerpts(beforeText, afterText)
  }
  let previous = 0
  let next = 0
  let removed = 0
  let added = 0
  const lines = diffLines(before, after).map(change => {
    if (change.kind !== 'added') previous++
    if (change.kind !== 'removed') next++
    if (change.kind === 'removed') removed++
    if (change.kind === 'added') added++
    return { ...change, number: change.kind === 'removed' ? previous : next }
  })
  if (!removed && !added) return { kind: 'spacing' as const }
  return { kind: 'detailed' as const, lines, added, removed }
}
