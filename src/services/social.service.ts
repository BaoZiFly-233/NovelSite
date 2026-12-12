import { useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { apiRequest, getApiToken } from '@/lib/api'
import { useContentSnapshot } from '@/lib/content-context'
import { mergeById } from '@/lib/utils'
import { optimisticMutate } from '@/lib/optimistic-mutate'
import type { BookList, Comment, CommentTargetType, Review } from '@/types'
import { useUIStore } from './ui.service'
import { useUserService } from './user.service'

type AddComment = Omit<Comment, 'id' | 'authorId' | 'likes' | 'createdAt'>
type AddReview = Pick<Review, 'bookId' | 'title' | 'content' | 'rating'>
type AddList = Pick<BookList, 'title' | 'description' | 'bookIds' | 'tags'>
type LikeKind = 'comments' | 'reviews' | 'booklists'

interface SocialState {
  following: string[]
  likedComments: string[]
  likedReviews: string[]
  likedLists: string[]
  savedLists: string[]
  likes: Record<string, number>
  saves: Record<string, number>
  removed: string[]
  comments: Comment[]
  reviews: Review[]
  booklists: BookList[]
  toggleFollow: (id: string) => void
  toggleLikeComment: (id: string, count?: number) => void
  toggleLikeReview: (id: string, count?: number) => void
  toggleLikeList: (id: string, count?: number) => void
  toggleSaveList: (id: string, count?: number) => void
  deleteReview: (id: string) => void
  deleteComment: (id: string) => void
  addComment: (input: AddComment) => Promise<Comment | null>
  addReview: (input: AddReview) => Promise<Review | null>
  createBookList: (input: AddList) => Promise<BookList | null>
}

const pending = new Set<string>()
async function mutate<Result>(path: string, input?: unknown, method = 'POST') {
  if (!useUserService.getState().currentUserId) {
    useUIStore.getState().setAuthOpen(true)
    return null
  }
  const token = getApiToken()
  const key = token + ':' + path
  if (pending.has(key)) return null
  pending.add(key)
  try {
    return await apiRequest<Result>(path, method, input)
  } catch (error) {
    if (token === getApiToken()) toast.error(error instanceof Error ? error.message : '操作失败，请重试')
    return null
  } finally { pending.delete(key) }
}

function membership(list: string[], id: string, enabled: boolean) {
  return enabled ? [...new Set([...list, id])] : list.filter((value) => value !== id)
}

export const useSocialService = create<SocialState>((set, get) => {
  async function like(kind: LikeKind, id: string, count = 0) {
    if (!useUserService.getState().currentUserId) return useUIStore.getState().setAuthOpen(true)
    const field = { comments: 'likedComments', reviews: 'likedReviews', booklists: 'likedLists' } as const
    await optimisticMutate({
      key: `${kind}/${id}/like`,
      apply: () => {
        const liked = get()[field[kind]].includes(id)
        const previous = get().likes[id] ?? count
        set({ [field[kind]]: membership(get()[field[kind]], id, !liked), likes: { ...get().likes, [id]: Math.max(0, previous + (liked ? -1 : 1)) } })
        return () => set({ [field[kind]]: membership(get()[field[kind]], id, liked), likes: { ...get().likes, [id]: previous } })
      },
      request: () => apiRequest<{ liked: boolean; likes: number }>(`${kind}/${encodeURIComponent(id)}/like`, 'POST'),
      commit: (result) => set({ [field[kind]]: membership(get()[field[kind]], id, result.liked), likes: { ...get().likes, [id]: result.likes } }),
    })
  }
  async function remove(kind: 'comments' | 'reviews', id: string) {
    if (await mutate(`${kind}/${encodeURIComponent(id)}`, undefined, 'DELETE')) set({ removed: [...get().removed, id] })
  }
  return {
    following: [], likedComments: [], likedReviews: [], likedLists: [], savedLists: [],
    comments: [], reviews: [], booklists: [], likes: {}, saves: {}, removed: [],
    async toggleFollow(id) {
      const result = await mutate<{ following: boolean; myFollowing: number }>(`users/${encodeURIComponent(id)}/follow`)
      if (!result) return
      set({ following: membership(get().following, id, result.following) })
      const account = useUserService.getState()
      if (account.currentUserId) account.adjust(account.currentUserId, { following: result.myFollowing })
    },
    toggleLikeComment: (id, count) => like('comments', id, count),
    toggleLikeReview: (id, count) => like('reviews', id, count),
    toggleLikeList: (id, count) => like('booklists', id, count),
    deleteReview: (id) => remove('reviews', id),
    deleteComment: (id) => remove('comments', id),
    async toggleSaveList(id, count = 0) {
      if (!useUserService.getState().currentUserId) return useUIStore.getState().setAuthOpen(true)
      await optimisticMutate({
        key: `booklists/${id}/save`,
        apply: () => {
          const saved = get().savedLists.includes(id)
          const previous = get().saves[id] ?? count
          set({ savedLists: membership(get().savedLists, id, !saved), saves: { ...get().saves, [id]: Math.max(0, previous + (saved ? -1 : 1)) } })
          return () => set({ savedLists: membership(get().savedLists, id, saved), saves: { ...get().saves, [id]: previous } })
        },
        request: () => apiRequest<{ saved: boolean; saves: number }>(`booklists/${encodeURIComponent(id)}/save`, 'POST'),
        commit: (result) => set({ savedLists: membership(get().savedLists, id, result.saved), saves: { ...get().saves, [id]: result.saves } }),
      })
    },
    async addComment(input) {
      const comment = await mutate<Comment>('comments', input)
      if (comment?.id) set({ comments: [comment, ...get().comments] })
      return comment
    },
    async addReview(input) {
      const review = await mutate<Review>('reviews', input)
      if (review?.id) set({ reviews: [review, ...get().reviews] })
      return review
    },
    async createBookList(input) {
      const list = await mutate<BookList>('booklists', input)
      if (list?.id) set({ booklists: [list, ...get().booklists] })
      return list
    },
  }
})

export interface CommentNode extends Comment { replies: CommentNode[] }

export function buildThread(comments: Comment[], targetType: CommentTargetType, targetId: string, sort: 'hot' | 'new' = 'hot') {
  const items = comments.filter((comment) => comment.targetType === targetType && comment.targetId === targetId)
  const roots = new Map<string, CommentNode>()
  for (const item of items) if (!item.replyToId) roots.set(item.id, { ...item, replies: [] })
  for (const item of items) if (item.replyToId) roots.get(item.replyToId)?.replies.push({ ...item, replies: [] })
  for (const root of roots.values()) root.replies.sort((first, second) => first.createdAt.localeCompare(second.createdAt))
  return [...roots.values()].sort((first, second) => sort === 'hot' ? second.likes - first.likes : second.createdAt.localeCompare(first.createdAt))
}

export interface ParaStat { count: number; top: Comment | null }

function useComments() {
  const snapshot = useContentSnapshot()?.comments
  const comments = useSocialService((state) => state.comments)
  const removed = useSocialService((state) => state.removed)
  return useMemo(() => mergeById(comments, snapshot).filter((comment) => !removed.includes(comment.id)), [comments, snapshot, removed])
}

export function useThread(type: CommentTargetType, id: string, sort: 'hot' | 'new' = 'hot') {
  const comments = useComments()
  return useMemo(() => buildThread(comments, type, id, sort), [comments, type, id, sort])
}

export function useParaStats(chapterId: string) {
  const snapshot = useContentSnapshot()
  const comments = useComments()
  return useMemo(() => {
    const stats: Record<number, ParaStat> = {}
    for (const comment of comments) {
      if (comment.targetType !== 'paragraph' || comment.chapterId !== chapterId || comment.paraIndex == null) continue
      const current = stats[comment.paraIndex] ?? { count: 0, top: null }
      current.count++
      if (!comment.replyToId && (!current.top || comment.likes > current.top.likes)) current.top = comment
      stats[comment.paraIndex] = current
    }
    return snapshot?.comments ? stats : { ...snapshot?.paraStats, ...stats }
  }, [comments, chapterId, snapshot])
}

export function useIsFollowing(userId: string | undefined) {
  return useSocialService((state) => !!userId && state.following.includes(userId))
}

export function useHotParaComments(bookId: string, limit = 8) {
  const hot = useContentSnapshot()?.hotPara
  const comments = useComments()
  return useMemo(() => mergeById(comments, hot)
    .filter((item) => item.targetType === 'paragraph' && item.bookId === bookId && !item.replyToId)
    .sort((first, second) => second.likes - first.likes).slice(0, limit), [comments, hot, bookId, limit])
}
