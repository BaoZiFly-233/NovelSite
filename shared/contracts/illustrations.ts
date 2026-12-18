import type { Illustration } from './reader.ts'

export const maxIllustrations = 40
export const maxCaption = 160
export const minIllustrationWidth = 10

export function splitParagraphs(content: string): string[] {
  return content.split('\n').map(line => line.trim()).filter(Boolean)
}

export function equalArt(left: Illustration[] = [], right: Illustration[] = []) {
  return left === right || (left.length === right.length && left.every((item, index) => {
    const next = right[index]
    return item.url === next.url && item.anchor === next.anchor && item.position === next.position &&
      item.align === next.align && item.caption === next.caption && item.sizePercent === next.sizePercent
  }))
}

export function moveArt(pictures: Illustration[], previous: string, content: string): Illustration[] {
  if (!pictures.length || previous === content) return pictures
  const before = splitParagraphs(previous)
  const after = splitParagraphs(content)
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let tail = 0
  while (tail < Math.min(before.length, after.length) - start && before[before.length - tail - 1] === after[after.length - tail - 1]) tail++
  const shifted = pictures.map(picture => {
    const { anchor } = picture
    if (anchor < start) return picture
    let target = anchor
    if (anchor >= before.length - tail) target += after.length - before.length
    else {
      const matched = after.indexOf(before[anchor])
      if (matched >= 0 && matched === after.lastIndexOf(before[anchor]) && before.indexOf(before[anchor]) === before.lastIndexOf(before[anchor])) target = matched
      else target = Math.min(anchor, Math.max(start, after.length - tail - 1))
    }
    target = Math.max(0, Math.min(after.length - 1, target))
    return anchor === target ? picture : { ...picture, anchor: target }
  })
  return shifted.every((picture, index) => picture === pictures[index]) ? pictures : shifted
}
