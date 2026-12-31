import assert from 'node:assert/strict'
import test from 'node:test'
import { compareParagraphs, conflictPreview, paragraphDiff } from '../src/lib/paragraph-diff.ts'

test('新旧稿使用各自的段号，保留审稿页原有的逐段接口', () => {
  const before = '  海风  \r\n\r\n旧段\n结尾'
  const after = '海风\n新段一\n新段二\n结尾'
  const result = compareParagraphs(before, after)
  assert.deepEqual(result, {
    kind: 'detailed', removed: 1, added: 2,
    lines: [
      { kind: 'same', text: '海风', number: 1 },
      { kind: 'removed', text: '旧段', number: 2 },
      { kind: 'added', text: '新段一', number: 2 },
      { kind: 'added', text: '新段二', number: 3 },
      { kind: 'same', text: '结尾', number: 4 },
    ],
  })
  assert.deepEqual(paragraphDiff(before, after), result.lines.map(({ kind, text }) => ({ kind, text })))
})

test('正文完全相同、空白差异与清空正文可以区分', () => {
  assert.equal(compareParagraphs('', '').kind, 'identical')
  assert.equal(compareParagraphs('海风\n\n', ' 海风').kind, 'spacing')
  assert.equal(compareParagraphs('海风', '').removed, 1)
  assert.equal(compareParagraphs('', '海风').added, 1)
  assert.deepEqual(paragraphDiff('海风', ''), [{ kind: 'removed', text: '海风' }])
})

test('重复段落不会改变添加与删除的方向', () => {
  const before = '潮汐\n潮汐\n潮汐'
  const after = '潮汐\n船\n潮汐\n潮汐'
  const changed = (a, b) => compareParagraphs(a, b).lines.filter(row => row.kind !== 'same')
  assert.deepEqual(changed(before, after), [{ kind: 'added', number: 2, text: '船' }])
  assert.deepEqual(changed(after, before), [{ kind: 'removed', number: 2, text: '船' }])
})

test('矩阵和渲染行数分别受限，简化比较仍能看到章末差异', () => {
  const safe = '潮\n'.repeat(998)
  assert.equal(compareParagraphs(safe + '云端', safe + '本机').kind, 'detailed')
  const large = safe + '汐\n'
  const summary = compareParagraphs(large + '云端', large + '本机')
  assert.equal(summary.kind, 'summary')
  assert.ok(summary.before.endsWith('云端') && summary.after.endsWith('本机'))
  assert.equal(compareParagraphs('', '潮\n'.repeat(2_001)).kind, 'summary')
})

test('超长单段只截取有限片段且不切开表情字符', () => {
  const prefix = '潮'.repeat(100_000) + '🌊' + '汐'.repeat(119)
  const suffix = '风'.repeat(358) + '🌊' + '浪'.repeat(500_000)
  const summary = compareParagraphs(prefix + '甲' + suffix, prefix + '乙' + suffix)
  assert.equal(summary.kind, 'summary')
  assert.ok(summary.before.includes('甲') && summary.after.includes('乙'))
  for (const text of [summary.before, summary.after]) {
    assert.ok(text.length <= 482)
    assert.equal(text.isWellFormed(), true)
  }
})

test('长稿差异节选两端都不拆开组合表情', () => {
  const first = '甲'.repeat(117)
  const last = '乙'.repeat(357)
  const prefix = '序'.repeat(100_000) + '👩‍💻' + first
  const suffix = last + '👩‍💻' + '尾声'
  const result = compareParagraphs(prefix + '海' + suffix, prefix + '潮' + suffix)
  assert.equal(result.kind, 'summary')
  assert.equal(result.before, '…' + first + '海' + last + '…')
  assert.equal(result.after, '…' + first + '潮' + last + '…')
})

test('冲突预览在 600 个码元处保留完整表情，不拆开代理对或组合字符', () => {
  const exact = '潮'.repeat(598) + '🌊'
  assert.equal(conflictPreview(exact), exact)
  assert.equal(conflictPreview(exact + '尾声'), exact + '…')
  for (const emoji of ['🌊', '👩‍💻', '👍🏽', '☀️']) {
    for (let cut = 1; cut < emoji.length; cut++) {
      const prefix = '潮'.repeat(600 - cut)
      assert.equal(conflictPreview(prefix + emoji + '尾声'), prefix + '…')
    }
  }
})
