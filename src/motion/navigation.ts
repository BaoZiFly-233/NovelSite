import type { To } from 'react-router'
import { NAV } from '@/config/site'
import { motionTokens } from './tokens'

export function historyIndex(): number | undefined {
  const index = window.history.state?.idx
  return Number.isInteger(index) ? index : undefined
}

export function routeSlide(from: string, to: string, pop: boolean, previousIndex?: number, index?: number) {
  const source = NAV.findIndex(item => item.href === from)
  const target = NAV.findIndex(item => item.href === to)
  const hasIndex = index !== undefined && previousIndex !== undefined && index !== previousIndex
  const back = pop ? !hasIndex || index < previousIndex
    : from.startsWith('/read/') || (from.startsWith('/book/') && target >= 0)
  const left = source >= 0 && target >= 0 ? target < source : back
  return { direction: left ? -1 : 1, duration: back ? motionTokens.duration.back : motionTokens.duration.route }
}

export function isChapterTurn(from: string, target: string) {
  return from.startsWith('/read/') && target.startsWith('/read/') && from.slice(0, from.lastIndexOf('/')) === target.slice(0, target.lastIndexOf('/'))
}

export function isPageChange(from: string, to: To) {
  if (typeof to === 'string' ? to.includes('#') : to.hash) return false
  const target = typeof to === 'string' ? to.split('?', 1)[0] : to.pathname
  return !!target && target !== '.' && target !== from && !isChapterTurn(from, target)
}
