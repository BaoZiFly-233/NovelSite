type Change = { kind: 'same' | 'added' | 'removed'; text: string }

export function paragraphDiff(beforeText: string, afterText: string): Change[] {
  const before = beforeText.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const after = afterText.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const rows = before.length + 1
  const cols = after.length + 1
  if (rows * cols > 1_000_000) return [...before.map(text => ({ kind: 'removed' as const, text })), ...after.map(text => ({ kind: 'added' as const, text }))]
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
