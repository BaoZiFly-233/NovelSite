import type { BookList, Comment, Post, Promo, Review, Topic } from '@/types'
import { mergeById } from '@/lib/utils'
import { useSocialService } from '@/services/social.service'
import { useUserService } from '@/services/user.service'

import { useContentSnapshot } from './content-context'

/** 页面数据 hooks：优先用 SSR loader 快照，回退 localStorage store。 */

export function useContentPosts(): Post[] {
  const snap = useContentSnapshot()
  const posts = useSocialService((s) => s.posts)
  return mergeById(posts, snap?.posts)
}

export function useContentComments(): Comment[] {
  const snap = useContentSnapshot()
  const comments = useSocialService((s) => s.comments)
  return mergeById(comments, snap?.comments)
}

export function useContentReviews(): Review[] {
  const snap = useContentSnapshot()
  const reviews = useSocialService((s) => s.reviews)
  return mergeById(reviews, snap?.reviews)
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
  return snap?.promos?.length ? snap.promos : fallback
}

export function useContentHero(fallback: Promo[]): Promo[] {
  const snap = useContentSnapshot()
  return snap?.hero?.length ? snap.hero : fallback
}

export function useContentTopics(fallback: Topic[]): Topic[] {
  const snap = useContentSnapshot()
  return snap?.topics?.length ? snap.topics : fallback
}
