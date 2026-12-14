import { useEffect, useState } from 'react'
import { useRevalidator } from 'react-router'
import { RefreshCw, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { PanelSelect } from '@/components/ui/panel-select'
import { apiRequest } from '@/lib/api'
import { defaultDisplay, homeThemes, type SiteDisplay } from '../../shared/contracts/site'

const themes = Object.entries(homeThemes).map(([value, label]) => ({ value, label }))

export function SiteDisplayPanel() {
  const [draft, setDraft] = useState<SiteDisplay>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reload, setReload] = useState(0)
  const { revalidate } = useRevalidator()
  useEffect(() => {
    const controller = new AbortController()
    apiRequest<SiteDisplay>('admin/display', 'GET', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setDraft(result)
    }).catch(() => { if (!controller.signal.aborted) setError('无法读取展示设置') })
    return () => controller.abort()
  }, [reload])

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    setError('')
    try {
      setDraft(await apiRequest<SiteDisplay>('admin/display', 'PATCH', draft))
      toast.success('首页展示已更新')
      void revalidate()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '未能保存展示设置')
    } finally { setSaving(false) }
  }

  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save() }}>
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
      <Button type="button" variant="outline" onClick={() => { setError(''); setDraft(undefined); setReload(value => value + 1) }}><RefreshCw />重新加载</Button>
    </div>}
    {draft ? <fieldset disabled={saving} className="min-w-0 space-y-4 text-sm">
      <label className="grid gap-2">首页主标题<Input required maxLength={20} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
      <label className="grid gap-2">首页简介<Input required maxLength={40} value={draft.subtitle} onChange={event => setDraft({ ...draft, subtitle: event.target.value })} /></label>
      <div className="grid gap-2">首页主题<PanelSelect label="首页主题" items={themes} value={draft.theme} onChange={theme => setDraft({ ...draft, theme: theme as SiteDisplay['theme'] })} /></div>
      <label className="flex items-center justify-between">顶部公告<Switch checked={draft.showAnnouncements} onCheckedChange={showAnnouncements => setDraft({ ...draft, showAnnouncements })} /></label>
      <label className="flex items-center justify-between">自动轮播<Switch checked={draft.autoplay} onCheckedChange={autoplay => setDraft({ ...draft, autoplay })} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving || !draft.title.trim() || !draft.subtitle.trim()}><Save />{saving ? '保存中…' : '保存并发布'}</Button>
        <Button type="button" variant="ghost" onClick={() => setDraft({ ...defaultDisplay, revision: draft.revision })}>恢复默认值</Button>
      </div>
    </fieldset> : !error && <p role="status">正在读取展示设置…</p>}
  </form>
}
