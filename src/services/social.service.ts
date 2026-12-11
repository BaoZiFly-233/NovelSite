import { useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { persistStorage } from '@/lib/persist-storage'

import { SEED_BOOKS } from '@/data/books'
import { FLAGSHIP_CHAPTERS } from '@/data/chapters'
import { AUTHOR_REPLIES, seedChapterComments } from '@/data/comments'
import { SEED_BOOKLISTS, SEED_POSTS, SEED_REVIEWS } from '@/data/community'
import { hoursAgo } from '@/config/site'
import { navigateTo } from '@/lib/navigate'
import { useContentSnapshot } from '@/lib/content-context'
import { pick, uid } from '@/lib/utils'
import type { BookList, Chapter, Comment, CommentTargetType, Post, Review } from '@/types'
import { useBookService } from './book.service'
import { LEVELS, levelOf, rewardDaily, useLevelService } from './level.service'
import { useNotificationService } from './notification.service'
import { useUserService } from './user.service'

/**
 * 社交服务
 * ─ 关注 / 粉丝、动态、评论（段评 / 章评 / 动态评论 / 书评回复）、点赞、转发、书评、书单
 * ─ 所有互动都会驱动等级服务（发经验）与通知服务（被互动提醒）
 * ─ 演示环境内置「回声」：你评论别人的内容后，作者会在几秒后回复你并推送通知
 */

const SEED_COMMENTS: Comment[] = [
  { id: 'pc1', targetType: 'post', targetId: 'p1', authorId: 'u_r3', content: '我也破防了，那一下铃声写得真好', createdAt: hoursAgo(1.5), likes: 23 },
  { id: 'pc2', targetType: 'post', targetId: 'p1', authorId: 'u_a1', content: '下一章会交代铜铃的来历', createdAt: hoursAgo(1), likes: 89, replyToId: 'pc1', replyToUserId: 'u_r3' },
  { id: 'pc3', targetType: 'post', targetId: 'p2', authorId: 'u_r7', content: '催更催更！', createdAt: hoursAgo(4), likes: 12 },
  { id: 'pc4', targetType: 'post', targetId: 'p4', authorId: 'u_r10', content: '已投稿！第一次写完整的故事', createdAt: hoursAgo(9), likes: 45 },
  { id: 'pc5', targetType: 'post', targetId: 'p4', authorId: 'u_e1', content: '已收到，编辑志愿者会认真读每一篇', createdAt: hoursAgo(8), likes: 67, replyToId: 'pc4', replyToUserId: 'u_r10' },
  { id: 'pc6', targetType: 'post', targetId: 'p7', authorId: 'u_r1', content: '这句我截图了', createdAt: hoursAgo(20), likes: 18 },
  { id: 'pc7', targetType: 'post', targetId: 'p9', authorId: 'u_r6', content: '《巷口糖水铺》！甜，不刀', createdAt: hoursAgo(36), likes: 31 },
  { id: 'pc8', targetType: 'post', targetId: 'p9', authorId: 'u_r3', content: '《他来自梅雨季》也很温柔', createdAt: hoursAgo(35), likes: 22, replyToId: 'pc7', replyToUserId: 'u_r6' },
  { id: 'pc9', targetType: 'post', targetId: 'p11', authorId: 'u_a7', content: '写下去。第一个读者是我。', createdAt: hoursAgo(50), likes: 96 },
  { id: 'pc10', targetType: 'post', targetId: 'p5', authorId: 'u_a2', content: '建。', createdAt: hoursAgo(14), likes: 312 },
  { id: 'pc11', targetType: 'post', targetId: 'p6', authorId: 'u_r8', content: '自荐《山居十日》', createdAt: hoursAgo(18), likes: 15 },
  { id: 'pc12', targetType: 'post', targetId: 'p3', authorId: 'u_r4', content: '已经加入书架了', createdAt: hoursAgo(7), likes: 9 },
  { id: 'rc1', targetType: 'review', targetId: 'rv1', authorId: 'u_r1', content: '说到我心坎里了', createdAt: hoursAgo(30), likes: 14 },
  { id: 'rc2', targetType: 'review', targetId: 'rv2', authorId: 'u_a2', content: '谢谢，写这四个字的时候我也哭了', createdAt: hoursAgo(26), likes: 152 },
  { id: 'rc3', targetType: 'review', targetId: 'rv5', authorId: 'u_r6', content: '哈哈哈团建那章笑死', createdAt: hoursAgo(40), likes: 21 },
]

export interface CreatePostInput {
  content: string
  topics?: string[]
  bookId?: string
  quote?: Post['quote']
}

export interface AddCommentInput {
  targetType: CommentTargetType
  targetId: string
  content: string
  replyToId?: string
  replyToUserId?: string
  bookId?: string
  chapterId?: string
  paraIndex?: number
}

export interface CreateReviewInput {
  bookId: string
  title: string
  content: string
  rating: number
}

export interface CreateBookListInput {
  title: string
  description: string
  bookIds: string[]
  tags: string[]
}

interface SocialState {
  following: string[]
  likedPosts: string[]
  likedComments: string[]
  likedReviews: string[]
  likedLists: string[]
  savedLists: string[]
  posts: Post[]
  comments: Comment[]
  reviews: Review[]
  booklists: BookList[]
  seededChapters: string[]

  toggleFollow: (userId: string) => boolean
  toggleLikePost: (postId: string) => void
  createPost: (input: CreatePostInput) => Post | null
  deletePost: (postId: string) => void
  repost: (postId: string, comment?: string) => Post | null
  toggleLikeComment: (commentId: string) => void
  addComment: (input: AddCommentInput) => Comment | null
  deleteComment: (commentId: string) => void
  toggleLikeReview: (reviewId: string) => void
  addReview: (input: CreateReviewInput) => Review | null
  deleteReview: (reviewId: string) => void
  createBookList: (input: CreateBookListInput) => BookList | null
  toggleLikeList: (listId: string) => void
  toggleSaveList: (listId: string) => void
  addBookToList: (listId: string, bookId: string) => void
  removeBookFromList: (listId: string, bookId: string) => void
  ensureChapterSeeds: (chapter: Chapter, authorId: string) => void
  reset: () => void
}

const READERS = ['u_r1', 'u_r2', 'u_r3', 'u_r4', 'u_r5', 'u_r6', 'u_r7', 'u_r8', 'u_r9', 'u_r10']

/** 主打书的段评 / 章评在初始化时一次性生成（书页「段评精选」、首页「读者说」都用得到） */
const FLAGSHIP_SEED: Comment[] = FLAGSHIP_CHAPTERS.flatMap((c) =>
  seedChapterComments(c, SEED_BOOKS.find((b) => b.id === c.bookId)?.authorId ?? 'u_a1'),
)

function bookAuthor(bookId: string | undefined): string | undefined {
  if (!bookId) return undefined
  return (
    SEED_BOOKS.find((b) => b.id === bookId)?.authorId ??
    useBookService.getState().createdBooks.find((b) => b.id === bookId)?.authorId
  )
}

function requireLogin(): string | null {
  const id = useUserService.getState().currentUserId
  if (!id) {
    toast.error('请先登录', { description: '登录后才能参与互动' })
  }
  return id
}

/** 等级门槛：LV1 可评论，LV2 可发动态 */
function requireLevel(min: number, action: string): boolean {
  const { exp } = useLevelService.getState()
  const level = levelOf(exp).level
  if (level >= min) return true
  const need = (LEVELS[min]?.need ?? 0) - exp
  toast.error(`LV${min} 才能${action}`, {
    description: `还差 ${need} 经验。去签到、阅读、点赞都能涨经验`,
    action: { label: '去升级', onClick: () => navigateTo('/level') },
  })
  return false
}

export const useSocialService = create<SocialState>()(
  persist(
    (set, get) => ({
      following: ['u_a1', 'u_a2', 'u_r1', 'u_r8', 'u_e3'],
      likedPosts: ['p4'],
      likedComments: [],
      likedReviews: ['rv2'],
      likedLists: [],
      savedLists: ['bl1'],
      posts: SEED_POSTS,
      comments: [...SEED_COMMENTS, ...FLAGSHIP_SEED],
      reviews: SEED_REVIEWS,
      booklists: SEED_BOOKLISTS,
      seededChapters: FLAGSHIP_CHAPTERS.map((c) => c.id),

      toggleFollow: (userId) => {
        const me = requireLogin()
        if (!me) return false
        const s = get()
        const following = s.following.includes(userId)
        const users = useUserService.getState().users
        const target = users[userId]
        if (!target) return false
        if (following) {
          set({ following: s.following.filter((id) => id !== userId) })
          useUserService.getState().adjust(userId, { followers: Math.max(0, target.followers - 1) })
          toast(`已取消关注 ${target.name}`)
          return false
        }
        set({ following: [...s.following, userId] })
        useUserService.getState().adjust(userId, { followers: target.followers + 1 })
        const meUser = users[me]
        if (meUser) useUserService.getState().adjust(me, { following: meUser.following + 1 })
        useLevelService.getState().completeGrowth('follow')
        toast.success(`已关注 ${target.name}`)

        // 演示：对方稍后回关并推送通知
        if (useNotificationService.getState().prefs.demoRealtime && userId !== me) {
          window.setTimeout(() => {
            const nowMe = useUserService.getState().currentUserId
            if (nowMe !== me) return
            const t = useUserService.getState().users[userId]
            const self = useUserService.getState().users[me]
            if (!t || !self) return
            useUserService.getState().adjust(me, { followers: self.followers + 1 })
            useUserService.getState().adjust(userId, { following: t.following + 1 })
            useNotificationService.getState().push({
              type: 'follow',
              title: `${t.name} 回关了你`,
              content: '你们现在是互相关注的书友',
              actorId: userId,
              link: `/u/${userId}`,
            })
          }, 9000 + Math.random() * 6000)
        }
        return true
      },

      toggleLikePost: (postId) => {
        const me = requireLogin()
        if (!me) return
        const s = get()
        const liked = s.likedPosts.includes(postId)
        set({
          likedPosts: liked ? s.likedPosts.filter((id) => id !== postId) : [...s.likedPosts, postId],
          posts: s.posts.map((p) => (p.id === postId ? { ...p, likes: p.likes + (liked ? -1 : 1) } : p)),
        })
        if (!liked) rewardDaily('like', '点赞动态')
      },

      createPost: ({ content, topics = [], bookId, quote }) => {
        const me = requireLogin()
        if (!me) return null
        if (!requireLevel(2, '发布动态')) return null
        const post: Post = {
          id: uid('p'),
          authorId: me,
          content: content.trim(),
          topics,
          bookId,
          quote,
          createdAt: new Date().toISOString(),
          likes: 0,
          reposts: 0,
        }
        set((s) => ({ posts: [post, ...s.posts] }))
        const got = rewardDaily('post', '发布动态')
        toast.success(`动态已发布${got ? `，经验 +${got}` : ''}`)

        if (useNotificationService.getState().prefs.demoRealtime) {
          window.setTimeout(() => {
            const actor = pick(READERS)
            const actorName = useUserService.getState().users[actor]?.name ?? '书友'
            set((s) => ({
              posts: s.posts.map((p) => (p.id === post.id ? { ...p, likes: p.likes + 1 } : p)),
            }))
            useNotificationService.getState().push({
              type: 'like',
              title: `${actorName} 赞了你的动态`,
              content: post.content.slice(0, 40),
              actorId: actor,
              link: '/community',
            })
          }, 8000 + Math.random() * 6000)
        }
        return post
      },

      deletePost: (postId) => {
        const me = useUserService.getState().currentUserId
        const post = get().posts.find((p) => p.id === postId)
        if (!post || post.authorId !== me) return
        set((s) => ({
          posts: s.posts.filter((p) => p.id !== postId),
          comments: s.comments.filter((c) => !(c.targetType === 'post' && c.targetId === postId)),
        }))
        toast('动态已删除')
      },

      repost: (postId, comment) => {
        const me = requireLogin()
        if (!me) return null
        const origin = get().posts.find((p) => p.id === postId)
        if (!origin) return null
        const post: Post = {
          id: uid('p'),
          authorId: me,
          content: comment?.trim() || '转发',
          topics: origin.topics,
          bookId: origin.bookId,
          quote: origin.quote,
          repostOf: origin.id,
          createdAt: new Date().toISOString(),
          likes: 0,
          reposts: 0,
        }
        set((s) => ({
          posts: [post, ...s.posts.map((p) => (p.id === postId ? { ...p, reposts: p.reposts + 1 } : p))],
        }))
        rewardDaily('share', '转发动态')
        toast.success('已转发')
        return post
      },

      toggleLikeComment: (commentId) => {
        const me = requireLogin()
        if (!me) return
        const s = get()
        const liked = s.likedComments.includes(commentId)
        set({
          likedComments: liked ? s.likedComments.filter((id) => id !== commentId) : [...s.likedComments, commentId],
          comments: s.comments.map((c) => (c.id === commentId ? { ...c, likes: Math.max(0, c.likes + (liked ? -1 : 1)) } : c)),
        })
        if (!liked) rewardDaily('like', '点赞评论')
      },

      addComment: (input) => {
        const me = requireLogin()
        if (!me) return null
        if (!requireLevel(1, '发布评论')) return null
        const content = input.content.trim()
        if (!content) return null
        const comment: Comment = {
          id: uid('cm'),
          authorId: me,
          createdAt: new Date().toISOString(),
          likes: 0,
          ...input,
          content,
        }
        set((s) => ({ comments: [comment, ...s.comments] }))
        const got = rewardDaily('comment', '发表评论')
        if (got) toast.success(`评论已发布，经验 +${got}`)

        // 演示回声：对方作者稍后回复
        if (useNotificationService.getState().prefs.demoRealtime) {
          let ownerId: string | undefined
          let link = '/community'
          if (comment.targetType === 'post') {
            ownerId = get().posts.find((p) => p.id === comment.targetId)?.authorId
          } else if (comment.targetType === 'review') {
            const rv = get().reviews.find((r) => r.id === comment.targetId)
            ownerId = rv?.authorId
            if (rv) link = `/book/${rv.bookId}`
          } else {
            ownerId = bookAuthor(comment.bookId)
            if (comment.bookId && comment.chapterId) link = `/read/${comment.bookId}/${comment.chapterId}`
          }
          if (ownerId && ownerId !== me) {
            const targetAuthor = ownerId
            window.setTimeout(() => {
              if (useUserService.getState().currentUserId !== me) return
              const reply: Comment = {
                id: uid('cm'),
                targetType: comment.targetType,
                targetId: comment.targetId,
                authorId: targetAuthor,
                content: pick(AUTHOR_REPLIES),
                createdAt: new Date().toISOString(),
                likes: 0,
                replyToId: comment.replyToId ?? comment.id,
                replyToUserId: me,
                bookId: comment.bookId,
                chapterId: comment.chapterId,
                paraIndex: comment.paraIndex,
              }
              set((s) => ({ comments: [...s.comments, reply] }))
              const name = useUserService.getState().users[targetAuthor]?.name ?? '作者'
              useNotificationService.getState().push({
                type: 'comment',
                title: `${name} 回复了你`,
                content: reply.content,
                actorId: targetAuthor,
                link,
                bookId: comment.bookId,
              })
            }, 7000 + Math.random() * 8000)
          }
        }
        return comment
      },

      deleteComment: (commentId) => {
        const me = useUserService.getState().currentUserId
        const c = get().comments.find((x) => x.id === commentId)
        if (!c || c.authorId !== me) return
        set((s) => ({ comments: s.comments.filter((x) => x.id !== commentId && x.replyToId !== commentId) }))
        toast('评论已删除')
      },

      toggleLikeReview: (reviewId) => {
        const me = requireLogin()
        if (!me) return
        const s = get()
        const liked = s.likedReviews.includes(reviewId)
        set({
          likedReviews: liked ? s.likedReviews.filter((id) => id !== reviewId) : [...s.likedReviews, reviewId],
          reviews: s.reviews.map((r) => (r.id === reviewId ? { ...r, likes: Math.max(0, r.likes + (liked ? -1 : 1)) } : r)),
        })
        if (!liked) rewardDaily('like', '点赞书评')
      },

      addReview: ({ bookId, title, content, rating }) => {
        const me = requireLogin()
        if (!me) return null
        const review: Review = {
          id: uid('rv'),
          bookId,
          authorId: me,
          title: title.trim() || '读后感',
          content: content.trim(),
          rating,
          createdAt: new Date().toISOString(),
          likes: 0,
        }
        set((s) => ({ reviews: [review, ...s.reviews] }))
        const got = rewardDaily('post', '发布书评')
        toast.success(`书评已发布${got ? `，经验 +${got}` : ''}`)
        return review
      },

      deleteReview: (reviewId) => {
        const me = useUserService.getState().currentUserId
        const r = get().reviews.find((x) => x.id === reviewId)
        if (!r || r.authorId !== me) return
        set((s) => ({
          reviews: s.reviews.filter((x) => x.id !== reviewId),
          comments: s.comments.filter((c) => !(c.targetType === 'review' && c.targetId === reviewId)),
        }))
        toast('书评已删除')
      },

      createBookList: ({ title, description, bookIds, tags }) => {
        const me = requireLogin()
        if (!me) return null
        const list: BookList = {
          id: uid('bl'),
          title: title.trim(),
          description: description.trim(),
          creatorId: me,
          bookIds,
          likes: 0,
          saves: 0,
          createdAt: new Date().toISOString(),
          tags,
        }
        set((s) => ({ booklists: [list, ...s.booklists] }))
        useLevelService.getState().completeGrowth('list')
        toast.success('书单已创建')
        return list
      },

      toggleLikeList: (listId) => {
        const me = requireLogin()
        if (!me) return
        const s = get()
        const liked = s.likedLists.includes(listId)
        set({
          likedLists: liked ? s.likedLists.filter((id) => id !== listId) : [...s.likedLists, listId],
          booklists: s.booklists.map((l) => (l.id === listId ? { ...l, likes: Math.max(0, l.likes + (liked ? -1 : 1)) } : l)),
        })
        if (!liked) rewardDaily('like', '点赞书单')
      },

      toggleSaveList: (listId) => {
        const me = requireLogin()
        if (!me) return
        const s = get()
        const saved = s.savedLists.includes(listId)
        set({
          savedLists: saved ? s.savedLists.filter((id) => id !== listId) : [...s.savedLists, listId],
          booklists: s.booklists.map((l) => (l.id === listId ? { ...l, saves: Math.max(0, l.saves + (saved ? -1 : 1)) } : l)),
        })
        toast(saved ? '已取消收藏' : '已收藏书单')
      },

      addBookToList: (listId, bookId) => {
        const me = useUserService.getState().currentUserId
        set((s) => ({
          booklists: s.booklists.map((l) =>
            l.id === listId && l.creatorId === me && !l.bookIds.includes(bookId) ? { ...l, bookIds: [...l.bookIds, bookId] } : l,
          ),
        }))
      },

      removeBookFromList: (listId, bookId) => {
        const me = useUserService.getState().currentUserId
        set((s) => ({
          booklists: s.booklists.map((l) =>
            l.id === listId && l.creatorId === me ? { ...l, bookIds: l.bookIds.filter((b) => b !== bookId) } : l,
          ),
        }))
      },

      ensureChapterSeeds: (chapter, authorId) => {
        const s = get()
        if (s.seededChapters.includes(chapter.id)) return
        const seeded = seedChapterComments(chapter, authorId)
        set({
          comments: [...s.comments, ...seeded],
          seededChapters: [...s.seededChapters, chapter.id],
        })
      },

      reset: () =>
        set({
          following: [],
          likedPosts: [],
          likedComments: [],
          likedReviews: [],
          likedLists: [],
          savedLists: [],
          posts: SEED_POSTS,
          comments: [...SEED_COMMENTS, ...FLAGSHIP_SEED],
          reviews: SEED_REVIEWS,
          booklists: SEED_BOOKLISTS,
          seededChapters: FLAGSHIP_CHAPTERS.map((c) => c.id),
        }),
    }),
    { name: 'zhiyuan-social', storage: persistStorage, skipHydration: true },
  ),
)

/* ───────────────────────── 查询 ───────────────────────── */

export interface CommentNode extends Comment {
  replies: CommentNode[]
}

export function buildThread(
  comments: Comment[],
  targetType: CommentTargetType,
  targetId: string,
  sort: 'hot' | 'new' = 'hot',
): CommentNode[] {
  const all = comments.filter((c) => c.targetType === targetType && c.targetId === targetId)
  const roots = all.filter((c) => !c.replyToId)
  const replies = all.filter((c) => !!c.replyToId)
  roots.sort((a, b) => (sort === 'hot' ? b.likes - a.likes : +new Date(b.createdAt) - +new Date(a.createdAt)))
  const map = new Map<string, CommentNode>()
  for (const r of roots) map.set(r.id, { ...r, replies: [] })
  for (const rep of replies) {
    const root = map.get(rep.replyToId as string)
    if (root) root.replies.push({ ...rep, replies: [] })
  }
  for (const node of map.values()) {
    node.replies.sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
  }
  return [...map.values()]
}

export interface ParaStat {
  count: number
  top: Comment | null
}

/** 某章节各段落的评论统计：段落序号 -> { count, top } */
export function paraStats(comments: Comment[], chapterId: string): Record<number, ParaStat> {
  const out: Record<number, ParaStat> = {}
  for (const c of comments) {
    if (c.targetType !== 'paragraph' || c.chapterId !== chapterId || c.paraIndex === undefined) continue
    const cur = out[c.paraIndex] ?? { count: 0, top: null }
    cur.count += 1
    if (!c.replyToId && (!cur.top || c.likes > cur.top.likes)) cur.top = c
    out[c.paraIndex] = cur
  }
  return out
}

export function useThread(targetType: CommentTargetType, targetId: string, sort: 'hot' | 'new' = 'hot'): CommentNode[] {
  const snap = useContentSnapshot()
  const comments = useSocialService((s) => s.comments)
  const list = snap?.comments ?? comments
  return useMemo(() => buildThread(list, targetType, targetId, sort), [list, targetType, targetId, sort])
}

export function useParaStats(chapterId: string): Record<number, ParaStat> {
  const snap = useContentSnapshot()
  const comments = useSocialService((s) => s.comments)
  return useMemo(() => snap?.paraStats ?? paraStats(comments, chapterId), [snap?.paraStats, comments, chapterId])
}

export function useIsFollowing(userId: string | undefined): boolean {
  const following = useSocialService((s) => s.following)
  return !!userId && following.includes(userId)
}

/** 某本书的热门段评（书页「段评精选」用） */
export function useHotParaComments(bookId: string, limit = 8): Comment[] {
  const snap = useContentSnapshot()
  const hotPara = snap?.hotPara
  const comments = useSocialService((s) => s.comments)
  return useMemo(() => {
    if (hotPara?.length) return hotPara.slice(0, limit)
    return [...comments]
      .filter((c) => c.targetType === 'paragraph' && c.bookId === bookId && !c.replyToId)
      .sort((a, b) => b.likes - a.likes)
      .slice(0, limit)
  }, [hotPara, comments, bookId, limit])
}
