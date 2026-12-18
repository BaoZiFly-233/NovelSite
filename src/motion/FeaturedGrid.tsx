import { useLayoutEffect, useRef } from 'react'
import { BookCard } from '@/components/book/BookCard'
import { useMotionMode } from '@/lib/route-motion'
import type { Book } from '@/types'
import { moveCards } from './discovery-features'

const loadingSlots = [0, 1, 2, 3, 4, 5]

export default function FeaturedGrid({ books, loading }: { books: Book[]; loading: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef(new Map<HTMLElement, { left: number; top: number }>())
  const motion = useMotionMode()
  const order = books.map(book => book.id).join(':')
  useLayoutEffect(() => {
    const list = root.current
    if (!list || motion === 'off') {
      previous.current.clear()
      return
    }
    return moveCards(list, previous.current)
  }, [order, motion])
  return <div ref={root} className="breeze-books" data-motion-grid="" aria-busy={loading} data-refreshing={loading && !!books.length || undefined}>
    {books.map(book => <div key={book.id}><BookCard book={book} openDetail /></div>)}
    {loading && !books.length && loadingSlots.map(index => <div key={index} data-loading-placeholder="" className="aspect-[2/3] rounded-xl bg-muted" />)}
  </div>
}
