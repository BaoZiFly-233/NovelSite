import assert from 'node:assert/strict'
import test from 'node:test'
import { chapterMatches, hitContext, hitsPerPage } from '../src/lib/chapter-find.ts'

test('只匹配同段文字，保留缩进和 Unicode 原始下标', () => {
  const paragraphs = ['　　😀İABC', 'abc', '   ']
  assert.deepEqual(chapterMatches(paragraphs, ' abc ', 0), {
    total: 2, hits: [{ index: 0, offset: 5, end: 8 }, { index: 1, offset: 0, end: 3 }],
  })
  assert.equal(chapterMatches(paragraphs, 'cA', 0).total, 0)
  assert.equal(chapterMatches(paragraphs, '　 ', 0).total, 0)
  assert.equal(chapterMatches([], 'abc', 0).total, 0)
})

test('特殊字符按字面查找，截取上下文不切开代理对', () => {
  const literal = '.*+?^${}()|[]\\/'
  const text = '😀' + '甲'.repeat(15) + literal + '乙'.repeat(23) + '😀'
  const result = chapterMatches([text], literal, 0)
  assert.equal(result.total, 1)
  const { before, match, after } = hitContext(text, result.hits[0])
  assert.equal(match, literal)
  assert.equal(before + match + after, text)
})

test('长段逐次定位且只保留当前页，最后一页不重复', () => {
  const repeats = hitsPerPage * 2000
  const paragraphs = ['月亮'.repeat(repeats), '月亮']
  const result = chapterMatches(paragraphs, '月亮', 1999)
  assert.equal(result.total, repeats + 1)
  assert.equal(result.hits.length, hitsPerPage)
  assert.deepEqual(result.hits.at(-1), { index: 0, offset: 2 * repeats - 2, end: 2 * repeats })
  assert.deepEqual(chapterMatches(paragraphs, '月亮', 2000).hits, [{ index: 1, offset: 0, end: 2 }])
})
