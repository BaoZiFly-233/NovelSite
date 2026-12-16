import { AnimatePresence, LayoutGroup, LazyMotion, MotionConfig, m } from 'motion/react'

import { BookCard } from '@/components/book/BookCard'
import type { Book } from '@/types'
import { motionTokens } from './tokens'

const loadDiscoveryFeatures = () => import('./discovery-features').then(module => module.default)

/** Loaded only on the home route when full motion is enabled. */
export default function FeaturedGrid({ books, loading }: { books: Book[]; loading: boolean }) {
  return <MotionConfig reducedMotion="never" transition={{ duration: motionTokens.duration.enter, ease: motionTokens.ease.standard }}>
    <LazyMotion strict features={loadDiscoveryFeatures}>
      <LayoutGroup>
        <div className="breeze-books" aria-busy={loading} data-motion-grid>
          <AnimatePresence mode="popLayout" initial={false}>
            {books.map((book, index) => <m.div
              key={book.id}
              layout="position"
              initial={{ opacity: 0, y: 9 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5, transition: { duration: motionTokens.duration.exit, ease: motionTokens.ease.leave } }}
              transition={{ duration: motionTokens.duration.enter, ease: motionTokens.ease.standard, delay: index * motionTokens.list.staggerSeconds }}
            >
              <BookCard book={book} openDetail />
            </m.div>)}
            {loading && Array.from({ length: 6 }, (_, index) => <m.div key={`loading-${index}`} layout="position"
              className="aspect-[2/3] animate-pulse rounded-xl bg-muted"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.exit } }}
            />)}
          </AnimatePresence>
        </div>
      </LayoutGroup>
    </LazyMotion>
  </MotionConfig>
}
