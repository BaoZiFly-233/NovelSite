import { useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { apiRequest, getApiToken, publicRequest } from '@/lib/api'
import { useContentSnapshot } from '@/lib/content-context'
import { mergeById } from '@/lib/utils'
import { optimisticMutate } from '@/lib/optimistic-mutate'
import type { BookList, Comment, Review } from '@/types'
import { useUIStore } from './ui.service'
import { useUserService } from './user.service'

type AddComment = Omit<Comment, 'id' | 'authorId' | 'likes' | 'createdAt'> & { requestId?: string }
type AddReview = Pick<Review, 'bookId' | 'title' | 'content' | 'rating'>
type AddList = Pick<BookList, 'title' | 'description' | 'bookIds' | 'tags' | 'recommendations'>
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
  paragraphStats: Record<string, Record<number, ParaStat>>
  pinComment: (id: string, pinned: boolean) => Promise<void>
  toggleFollow: (id: string) => void
  toggleLikeComment: (id: string, count?: number) => void
  toggleLikeReview: (id: string, count?: number) => void
  toggleLikeList: (id: string, count?: number) => void
  toggleSaveList: (id: string, count?: number) => void
  deleteReview: (id: string) => void
  deleteComment: (id: string) => Promise<boolean>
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
      request: () => apiRequest<{ liked: boolean; likes: number }>(`${kind}/${encodeURIComponent(id)}/like`, kind === 'comments' ? 'PUT' : 'POST', kind === 'comments' ? { liked: get().likedComments.includes(id) } : undefined),
      commit: (result) => set({ [field[kind]]: membership(get()[field[kind]], id, result.liked), likes: { ...get().likes, [id]: result.likes } }),
    })
  }
  async function remove(kind: 'comments' | 'reviews', id: string) {
    if (!await mutate(`${kind}/${encodeURIComponent(id)}`, undefined, 'DELETE')) return false
    const deleted = kind === 'comments' && get().comments.find(item => item.id === id)
    set({ removed: [...get().removed, id], comments: deleted ? get().comments.map(item => item.replyToId === id ? { ...item, replyToId: deleted.replyToId } : item) : get().comments })
    return true
  }
  return {
    following: [], likedComments: [], likedReviews: [], likedLists: [], savedLists: [],
    comments: [], reviews: [], booklists: [], likes: {}, saves: {}, removed: [], paragraphStats: {},
    async pinComment(id, pinned) {
      const result = await mutate<{ chapterId: string; paraIndex: number }>(`comments/${encodeURIComponent(id)}/pin`, { pinned }, 'PUT')
      if (!result) return
      set(state => ({ comments: state.comments.map(comment => comment.chapterId === result.chapterId && comment.paraIndex === result.paraIndex ? { ...comment, pinned: comment.id === id && pinned } : comment) }))
      const stats = await publicRequest<Record<number, ParaStat>>(`comments/paragraph-stats/${encodeURIComponent(result.chapterId)}`).catch(() => null)
      if (stats) set(state => ({ paragraphStats: { ...state.paragraphStats, [result.chapterId]: stats } }))
      toast.success(pinned ? '已置顶段评' : '已取消置顶')
    },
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
      if (comment?.id && !get().comments.some(item => item.id === comment.id)) {
        set({ comments: [comment, ...get().comments] })
      }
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

const interactionCache = {
  token: '',
  users: new Set<string>(),
  reviews: new Set<string>(),
  comments: new Set<string>(),
  lists: new Set<string>(),
}

export function resetSocialInteractions(): void {
  interactionCache.token = ''
  interactionCache.users.clear()
  interactionCache.reviews.clear()
  interactionCache.comments.clear()
  interactionCache.lists.clear()
}

function syncInteractionCache(token: string): void {
  if (interactionCache.token === token) return
  interactionCache.token = token
  interactionCache.users.clear()
  interactionCache.reviews.clear()
  interactionCache.comments.clear()
  interactionCache.lists.clear()
}

/** 只查询当前页面涉及的关注/点赞/收藏目标，避免登录时拉取用户全部历史 id。 */
export async function loadInteractions(input: { userIds?: string[]; reviewIds?: string[]; commentIds?: string[]; listIds?: string[] }): Promise<void> {
  const token = getApiToken()
  if (!token) return
  syncInteractionCache(token)
  const pick = (values: string[] | undefined, loaded: Set<string>) => {
    const missing: string[] = []
    for (const value of values ?? []) {
      if (!value || loaded.has(value)) continue
      loaded.add(value)
      missing.push(value)
    }
    return missing
  }
  const userIds = pick(input.userIds, interactionCache.users)
  const reviewIds = pick(input.reviewIds, interactionCache.reviews)
  const commentIds = pick(input.commentIds, interactionCache.comments)
  const listIds = pick(input.listIds, interactionCache.lists)
  if (!userIds.length && !reviewIds.length && !commentIds.length && !listIds.length) return
  const params = new URLSearchParams()
  if (userIds.length) params.set('userIds', userIds.join(','))
  if (reviewIds.length) params.set('reviewIds', reviewIds.join(','))
  if (commentIds.length) params.set('commentIds', commentIds.join(','))
  if (listIds.length) params.set('listIds', listIds.join(','))
  try {
    const data = await apiRequest<Pick<SocialState, 'following' | 'likedComments' | 'likedReviews' | 'likedLists' | 'savedLists'>>(`me/interactions?${params}`)
    if (token !== getApiToken()) return
    const merge = (current: string[], additions: string[] | undefined) => additions?.length ? [...new Set([...current, ...additions])] : current
    useSocialService.setState(state => ({
      following: merge(state.following, data.following),
      likedComments: merge(state.likedComments, data.likedComments),
      likedReviews: merge(state.likedReviews, data.likedReviews),
      likedLists: merge(state.likedLists, data.likedLists),
      savedLists: merge(state.savedLists, data.savedLists),
    }))
  } catch {
    if (token !== getApiToken()) return
    for (const id of userIds) interactionCache.users.delete(id)
    for (const id of reviewIds) interactionCache.reviews.delete(id)
    for (const id of commentIds) interactionCache.comments.delete(id)
    for (const id of listIds) interactionCache.lists.delete(id)
  }
}

export interface ParaStat { count: number; authorReplied?: boolean; top: Pick<Comment, 'id' | 'content' | 'likes' | 'authorId' | 'pinned'> | null }

function useComments() {
  const snapshot = useContentSnapshot()?.comments
  const comments = useSocialService((state) => state.comments)
  const removed = useSocialService((state) => state.removed)
  return useMemo(() => mergeById(comments, snapshot).filter((comment) => !removed.includes(comment.id)), [comments, snapshot, removed])
}

export function useParaStats(chapterId: string) {
  const snapshot = useContentSnapshot()
  const remoteStats = useSocialService(state => state.paragraphStats[chapterId])
  return useMemo(() => ({ ...snapshot?.paraStats, ...remoteStats }), [snapshot, remoteStats])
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
