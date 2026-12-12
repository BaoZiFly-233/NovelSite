import type { BookList, Comment, Promo, Review, Topic } from '@/types'
import { mergeById } from '@/lib/utils'
import { useSocialService } from '@/services/social.service'
import { useUserService } from '@/services/user.service'

import { useContentSnapshot } from './content-context'

export function useContentComments(): Comment[] {
  const snap = useContentSnapshot()
  const comments = useSocialService((s) => s.comments)
  const removed = useSocialService((state) => state.removed)
  return mergeById(comments, snap?.comments).filter((item) => !removed.includes(item.id))
}

export function useContentReviews(): Review[] {
  const snap = useContentSnapshot()
  const reviews = useSocialService((s) => s.reviews)
  const removed = useSocialService((state) => state.removed)
  return mergeById(reviews, snap?.reviews).filter((item) => !removed.includes(item.id))
}

export function useContentBooklists(): BookList[] {
  const snap = useContentSnapshot()
  const booklists = useSocialService((s) => s.booklists)
  return mergeById(booklists, snap?.booklists)
}

export function useContentUsers() {
  const snap = useContentSnapshot()
  const users = useUserService((s) => s.users)
  return snap?.users ? { ...users, ...snap.users } : users
}

export function useContentPromos(fallback: Promo[]): Promo[] {
  const snap = useContentSnapshot()
  return snap?.promos ?? (import.meta.env.DEV ? fallback : [])
}

export function useContentHero(fallback: Promo[]): Promo[] {
  const snap = useContentSnapshot()
  return snap?.hero ?? (import.meta.env.DEV ? fallback : [])
}

export function useContentTopics(fallback: Topic[]): Topic[] {
  const snap = useContentSnapshot()
  return snap?.topics?.length ? snap.topics : fallback
}
