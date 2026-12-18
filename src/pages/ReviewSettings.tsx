import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { RouteLink } from '@/lib/RouteLink'
import { apiRequest } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { useConfirmation } from '@/components/ui/use-confirmation'
import type { PublicationOptions } from '../../shared/contracts/editorial'

export function ReviewSettings() {
  const [options, setOptions] = useState<PublicationOptions>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const { ask, confirmation } = useConfirmation()
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<PublicationOptions>('creator/publishing', 'GET', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) { setOptions(result); setError('') }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [revision])

  const direct = options?.policy === 'direct'
  const target = direct ? '启用双审' : '恢复直接发布'
  function change() {
    ask({ title: target + '？', action: target, description: direct
      ? '请先安排两名不同的审核人员。已有定时存稿需要先取消排期。'
      : '作者可直接公开新章节和修改已发布章节。先前的审核任务仍需按原流程处理。', destructive: !direct }, async () => {
      setSaving(true)
      try {
        const result = await apiRequest<PublicationOptions>('admin/publishing', 'PATCH', { previous: options?.policy, policy: direct ? 'double' : 'direct' })
        setOptions(result)
        setError('')
        toast.success('发布策略已更新')
      } catch (reason) { setError(reason instanceof Error ? reason.message : '发布策略保存失败') }
      finally { setSaving(false) }
    })
  }
  return <section className="space-y-4 rounded-3xl border bg-card p-5">
    {confirmation}
    <h2 className="text-lg font-semibold">章节发布策略</h2>
    {error && <div role="alert" className="text-sm text-destructive">{error} <Button variant="outline" size="sm" onClick={() => setRevision(value => value + 1)}>重新加载</Button></div>}
    {options ? <>
      <p className="text-sm leading-7">{direct ? '当前直接发布。认证作者可直接发布章节或修改已发布内容。' : '当前采用双审。新章节、漫画及章节修订需由不同人员完成初审和复审。作者不能审核自己的作品。'}</p>
      <p className="text-sm text-muted-foreground">在用户管理分配编辑和主编岗位。作者身份申请单独审核。已通过审核的投稿按作者选择的时间发布。</p>
      <div className="flex flex-wrap gap-3"><Button disabled={saving} onClick={change}>{target}</Button>
        <Button asChild variant="outline"><RouteLink to="/editor">前往编辑工作台</RouteLink></Button></div>
    </> : !error && <p role="status">正在加载发布策略…</p>}
  </section>
}
