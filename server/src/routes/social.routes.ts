import { paginated, type Router } from '../lib/http.ts'
import { saveSticker, stickers } from '../services/comment-media.service.ts'
import { body, numberField, page, param, query, queryBool, queryInt, required, stringArray, user } from '../lib/params.ts'
import {
  addBookToList,
  circleDiscussions,
  createBooklist,
  createComment,
  createPost,
  createReport,
  createReview,
  deleteBooklist,
  deleteComment,
  editComment,
  deletePost,
  deleteReview,
  discussionPage,
  getBooklist,
  getPost,
  listBooklists,
  listChapterComments,
  listComments,
  listCommentsByAuthor,
  listPosts,
  listReviews,
  listTopics,
  paraStats,
  setParagraphCommentPin,
  removeBookFromList,
  repostPost,
  toggleBooklistLike,
  toggleBooklistSave,
  toggleCommentLike,
  togglePostLike,
  toggleReviewLike,
  topicDetail,
  updateBooklist,
  updatePost,
  updateReview,
} from '../services/social.service.ts'

export function registerSocialRoutes(router: Router): void {
  router.get('/api/v1/circle', ctx => {
    const pagination = page(ctx, 12)
    const result = circleDiscussions(query(ctx, 'topic'), pagination.offset, pagination.pageSize, query(ctx, 'q'))
    paginated(ctx.res, result.items, pagination, result.total)
  }, { summary: '同好广场公开章评，可按话题和关键词 q 检索书名、章节名、评论正文', tags: ['comments'] })
  router.get('/api/v1/comments/discussion', (ctx) => {
    const pagination = page(ctx, 10)
    const limit = Math.min(Math.floor(pagination.pageSize), 30)
    return discussionPage(required(query(ctx, 'targetType'), '缺少评论目标类型'), required(query(ctx, 'targetId'), '缺少评论目标'), ctx.user, {
      parent: query(ctx, 'parent'), focus: query(ctx, 'focus'), sort: query(ctx, 'sort') === 'new' ? 'new' : 'hot',
      limit, offset: (Math.floor(pagination.page) - 1) * limit,
    })
  }, { summary: '分页读取主评、直属回复和通知定位路径', tags: ['comments'] })

  /* ── 评论（段评 / 章评 / 动态评论 / 书评回复） ── */
  router.get('/api/v1/comments', (ctx) => {
    const targetType = required(query(ctx, 'targetType'), '缺少 targetType')
    const targetId = required(query(ctx, 'targetId'), '缺少 targetId')
    const p = page(ctx, 20)
    const result = listComments(targetType, targetId, ctx.user, {
      sort: query(ctx, 'sort') === 'new' ? 'new' : 'hot',
      limit: p.pageSize,
      offset: p.offset,
      flat: queryBool(ctx, 'flat'),
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '评论列表（按主评分页，支持多级回复）', tags: ['comments'] })

  router.get('/api/v1/me/stickers', ctx => stickers(user(ctx).id), { summary: '我的表情', auth: true, tags: ['comments'] })
  router.put('/api/v1/me/stickers', ctx => {
    const input = body(ctx)
    return saveSticker(user(ctx).id, required(input.url, '缺少表情地址'), input.saved, input.commentId)
  }, { summary: '收藏或移除表情', auth: true, tags: ['comments'] })

  router.get('/api/v1/comments/paragraph-stats/:chapterId', (ctx) => paraStats(param(ctx, 'chapterId')), {
    summary: '章节各段落评论统计',
    tags: ['comments'],
  })

  router.get('/api/v1/chapters/:id/comments', (ctx) => listChapterComments(param(ctx, 'id'), queryInt(ctx, 'limit', 500) ?? 500), {
    summary: '章节全部评论（章评 + 段评，阅读页水合用）',
    tags: ['comments'],
  })

  router.get('/api/v1/users/:id/comments', (ctx) => {
    const p = page(ctx, 50)
    const result = listCommentsByAuthor(param(ctx, 'id'), p.pageSize, p.offset)
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '用户发表过的评论', tags: ['comments'] })

  router.post('/api/v1/comments', (ctx) => {
    const input = body(ctx)
    return createComment(user(ctx), {
      topic: input.topic,
      targetType: required(input.targetType, '缺少 targetType'),
      targetId: required(input.targetId, '缺少 targetId'),
      content: typeof input.content === 'string' ? input.content : '',
      media: input.media,
      requestId: input.requestId,
      chapterVersion: input.chapterVersion,
      replyToId: input.replyToId ? String(input.replyToId) : undefined,
      chapterId: input.chapterId ? String(input.chapterId) : undefined,
      paraIndex: input.paraIndex === undefined ? undefined : Number(input.paraIndex),
    })
  }, { summary: '发表评论 / 段评 / 回复', auth: true, tags: ['comments'] })

  router.patch('/api/v1/comments/:id', ctx => editComment(user(ctx), param(ctx, 'id'), body(ctx)), {
    summary: '编辑自己的评论或回复', auth: true, tags: ['comments'],
  })

  router.delete('/api/v1/comments/:id', (ctx) => deleteComment(user(ctx), param(ctx, 'id')), {
    summary: '删除自己的评论',
    auth: true,
    tags: ['comments'],
  })

  router.post('/api/v1/comments/:id/like', (ctx) => toggleCommentLike(user(ctx), param(ctx, 'id')), {
    summary: '点赞 / 取消点赞评论',
    auth: true,
    tags: ['comments'],
  })

  router.put('/api/v1/comments/:id/like', ctx => toggleCommentLike(user(ctx), param(ctx, 'id'), body(ctx).liked ?? 'invalid'), {
    summary: '设置评论点赞状态', auth: true, tags: ['comments'],
  })

  router.put('/api/v1/comments/:id/pin', (ctx) => setParagraphCommentPin(user(ctx), param(ctx, 'id'), body(ctx).pinned === true), {
    summary: '作品作者置顶或取消段评', auth: true, tags: ['comments'],
  })

  /* ── 动态 ── */
  router.get('/api/v1/posts', (ctx) => {
    const p = page(ctx, 20)
    const result = listPosts({
      topic: query(ctx, 'topic'),
      bookId: query(ctx, 'bookId'),
      authorId: query(ctx, 'authorId'),
      sort: query(ctx, 'sort') === 'hot' ? 'hot' : 'new',
      limit: p.pageSize,
      offset: p.offset,
      viewer: ctx.user,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '社区动态流', tags: ['posts'] })

  router.get('/api/v1/posts/:id', (ctx) => getPost(param(ctx, 'id'), ctx.user), {
    summary: '动态详情',
    tags: ['posts'],
  })

  router.get('/api/v1/posts/:id/comments', (ctx) => {
    const p = page(ctx, 20)
    const result = listComments('post', param(ctx, 'id'), ctx.user, {
      sort: query(ctx, 'sort') === 'new' ? 'new' : 'hot',
      limit: p.pageSize,
      offset: p.offset,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '动态评论', tags: ['posts'] })

  router.post('/api/v1/posts', (ctx) => {
    const input = body(ctx)
    const quote = input.quote && typeof input.quote === 'object' ? (input.quote as Record<string, unknown>) : undefined
    return createPost(user(ctx), {
      content: required(input.content, '动态内容不能为空'),
      topics: stringArray(input.topics),
      bookId: input.bookId ? String(input.bookId) : undefined,
      quote,
    })
  }, { summary: '发布动态', auth: true, tags: ['posts'] })

  router.patch('/api/v1/posts/:id', (ctx) => updatePost(user(ctx), param(ctx, 'id'), body(ctx)), {
    summary: '编辑动态',
    auth: true,
    tags: ['posts'],
  })

  router.delete('/api/v1/posts/:id', (ctx) => deletePost(user(ctx), param(ctx, 'id')), {
    summary: '删除动态',
    auth: true,
    tags: ['posts'],
  })

  router.post('/api/v1/posts/:id/like', (ctx) => togglePostLike(user(ctx), param(ctx, 'id')), {
    summary: '点赞 / 取消点赞动态',
    auth: true,
    tags: ['posts'],
  })

  router.post('/api/v1/posts/:id/repost', (ctx) => {
    const input = body(ctx)
    return repostPost(user(ctx), param(ctx, 'id'), input.comment ? String(input.comment) : undefined)
  }, { summary: '转发动态', auth: true, tags: ['posts'] })

  /* ── 书评 ── */
  router.get('/api/v1/reviews', (ctx) => {
    const p = page(ctx, 20)
    const result = listReviews({
      bookId: query(ctx, 'bookId'),
      authorId: query(ctx, 'authorId'),
      sort: (query(ctx, 'sort') as 'hot' | 'new' | 'rating') ?? 'hot',
      limit: p.pageSize,
      offset: p.offset,
      viewer: ctx.user,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '书评列表', tags: ['reviews'] })

  router.post('/api/v1/reviews', (ctx) => {
    const input = body(ctx)
    return createReview(user(ctx), {
      bookId: required(input.bookId, '缺少 bookId'),
      title: String(input.title ?? ''),
      content: required(input.content, '书评正文不能为空'),
      rating: numberField(input.rating, 5),
    })
  }, { summary: '发表书评', auth: true, tags: ['reviews'] })

  router.patch('/api/v1/reviews/:id', (ctx) => updateReview(user(ctx), param(ctx, 'id'), body(ctx)), {
    summary: '编辑书评',
    auth: true,
    tags: ['reviews'],
  })

  router.delete('/api/v1/reviews/:id', (ctx) => deleteReview(user(ctx), param(ctx, 'id')), {
    summary: '删除书评',
    auth: true,
    tags: ['reviews'],
  })

  router.post('/api/v1/reviews/:id/like', (ctx) => toggleReviewLike(user(ctx), param(ctx, 'id')), {
    summary: '点赞 / 取消点赞书评',
    auth: true,
    tags: ['reviews'],
  })

  /* ── 书单 ── */
  router.get('/api/v1/booklists', (ctx) => {
    const p = page(ctx, 20)
    const result = listBooklists({
      q: query(ctx, 'q'),
      tag: query(ctx, 'tag'),
      creatorId: query(ctx, 'creatorId'),
      sort: (query(ctx, 'sort') as 'hot' | 'new' | 'saves') ?? 'hot',
      limit: p.pageSize,
      offset: p.offset,
      viewer: ctx.user,
    })
    paginated(ctx.res, result.items, p, result.total)
  }, { summary: '书单广场', tags: ['booklists'] })

  router.get('/api/v1/booklists/:id', (ctx) => getBooklist(param(ctx, 'id'), ctx.user), {
    summary: '书单详情',
    tags: ['booklists'],
  })

  router.post('/api/v1/booklists', (ctx) => {
    const input = body(ctx)
    return createBooklist(user(ctx), {
      title: required(input.title, '请输入书单标题'),
      description: input.description ? String(input.description) : undefined,
      bookIds: stringArray(input.bookIds),
      recommendations: input.recommendations,
      tags: stringArray(input.tags),
    })
  }, { summary: '创建书单', auth: true, tags: ['booklists'] })

  router.patch('/api/v1/booklists/:id', (ctx) => updateBooklist(user(ctx), param(ctx, 'id'), body(ctx)), {
    summary: '编辑书单',
    auth: true,
    tags: ['booklists'],
  })

  router.delete('/api/v1/booklists/:id', (ctx) => deleteBooklist(user(ctx), param(ctx, 'id')), {
    summary: '删除书单',
    auth: true,
    tags: ['booklists'],
  })

  router.post('/api/v1/booklists/:id/like', (ctx) => toggleBooklistLike(user(ctx), param(ctx, 'id')), {
    summary: '点赞 / 取消点赞书单',
    auth: true,
    tags: ['booklists'],
  })

  router.post('/api/v1/booklists/:id/save', (ctx) => toggleBooklistSave(user(ctx), param(ctx, 'id')), {
    summary: '收藏 / 取消收藏书单',
    auth: true,
    tags: ['booklists'],
  })

  router.post('/api/v1/booklists/:id/books', (ctx) => {
    const input = body(ctx)
    return addBookToList(user(ctx), param(ctx, 'id'), required(input.bookId, '缺少 bookId'))
  }, { summary: '向书单添加作品', auth: true, tags: ['booklists'] })

  router.delete('/api/v1/booklists/:id/books/:bookId', (ctx) =>
    removeBookFromList(user(ctx), param(ctx, 'id'), param(ctx, 'bookId')), {
    summary: '从书单移除作品',
    auth: true,
    tags: ['booklists'],
  })

  /* ── 话题 ── */
  router.get('/api/v1/topics', () => listTopics(), { summary: '话题列表', tags: ['topics'] })
  router.get('/api/v1/topics/:name', (ctx) => topicDetail(param(ctx, 'name')), {
    summary: '话题详情与最新动态',
    tags: ['topics'],
  })

  /* ── 举报 ── */
  router.post('/api/v1/reports', (ctx) => {
    const input = body(ctx)
    return createReport(user(ctx), {
      targetType: required(input.targetType, '缺少 targetType'),
      targetId: required(input.targetId, '缺少 targetId'),
      reason: required(input.reason, '请选择举报原因'),
      detail: input.detail ? String(input.detail) : undefined,
    })
  }, { summary: '举报内容', auth: true, tags: ['reports'] })

  router.get('/api/v1/reports/reasons', () => ({
    reasons: ['垃圾广告', '人身攻击', '色情低俗', '违法违规', '侵权抄袭', '引战', '其他'],
  }), { summary: '举报原因选项', tags: ['reports'] })
}
