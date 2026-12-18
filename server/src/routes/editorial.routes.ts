import type { Context, Router } from '../lib/http.ts'
import { body, creator, param, query, queryInt, user } from '../lib/params.ts'
import { publicationOptions, setPublicationPolicy } from '../services/publication.service.ts'
import { authorAction, authorSubmissions, loadSubmission, revisionContent, submissionInfo, submitRevision } from '../services/submission.service.ts'
import { editorialTeam, reviewAction, reviewDetail, reviewQueue } from '../services/editorial.service.ts'

function offset(ctx: Context) {
  return (Math.max(1, Math.min(100_000, queryInt(ctx, 'page', 1) ?? 1)) - 1) * 20
}

export function registerEditorialRoutes(router: Router) {
  const author = { auth: true, tags: ['creator'] }
  const editor = { auth: true, tags: ['editor'] }
  router.get('/api/v1/creator/publishing', ctx => {
    creator(ctx)
    return publicationOptions()
  }, { ...author, summary: '当前作品发布策略' })
  router.patch('/api/v1/admin/publishing', ctx => setPublicationPolicy(user(ctx), body(ctx), ctx.ip),
    { auth: true, admin: true, tags: ['admin'], summary: '配置作品发布策略' })
  router.get('/api/v1/creator/books/:id/submissions', ctx => authorSubmissions(creator(ctx), param(ctx, 'id'), offset(ctx)),
    { ...author, summary: '我的投稿记录' })
  router.post('/api/v1/creator/books/:id/submissions', ctx => submitRevision(creator(ctx), param(ctx, 'id'), body(ctx)),
    { ...author, summary: '提交不可变的章节修订或作品状态申请' })
  router.get('/api/v1/creator/submissions/:id', ctx => {
    const id = param(ctx, 'id')
    loadSubmission(id, creator(ctx).id)
    return { ...submissionInfo(id), ...revisionContent(id) }
  }, { ...author, summary: '本人投稿内容与审核意见' })
  router.patch('/api/v1/creator/submissions/:id', ctx => authorAction(creator(ctx), param(ctx, 'id'), body(ctx)),
    { ...author, summary: '撤回、发布或调整排期' })
  router.get('/api/v1/editor/tasks', ctx => reviewQueue(user(ctx), query(ctx, 'scope') ?? 'all', query(ctx, 'q') ?? '', offset(ctx)),
    { ...editor, summary: '编辑审核队列' })
  router.get('/api/v1/editor/team', ctx => editorialTeam(user(ctx)), { ...editor, summary: '分配任务的编辑名单（主编）' })
  router.get('/api/v1/editor/tasks/:id', ctx => reviewDetail(user(ctx), param(ctx, 'id')),
    { ...editor, summary: '查看已领取的稿件与审核记录' })
  router.patch('/api/v1/editor/tasks/:id', ctx => reviewAction(user(ctx), param(ctx, 'id'), body(ctx)),
    { ...editor, summary: '领取、续期、交接、退修和审核' })
}
