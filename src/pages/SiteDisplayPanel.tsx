import { lazy, Suspense, useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { defaultHero, heroLayouts } from '../../shared/contracts/hero'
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
const HeroEditor = lazy(() => import('./HeroEditor'))
const CurationPanel = lazy(() => import('./CurationPanel'))

export function SiteDisplayPanel() {
  const [draft, setDraft] = useState<SiteDisplay>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [curating, setCurating] = useState(false)
  const hero = draft?.hero ?? defaultHero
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
      setDraft(await apiRequest<SiteDisplay>('admin/display', 'PATCH', { ...draft, hero: draft.hero ?? null }))
      toast.success('首页展示已更新')
      void revalidate()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '未能保存展示设置')
    } finally { setSaving(false) }
  }

  return <form data-reveal-list="option" className="space-y-4" onSubmit={event => { event.preventDefault(); void save() }}>
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
      <Button type="button" variant="outline" onClick={() => { setError(''); setDraft(undefined); setReload(value => value + 1) }}><RefreshCw />重新加载</Button>
    </div>}
    {draft ? <fieldset disabled={saving} className="min-w-0 space-y-4 text-sm">
      <label className="grid gap-2">首页主标题<Input required maxLength={20} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
      <label className="grid gap-2">首页简介<Input required maxLength={40} value={draft.subtitle} onChange={event => setDraft({ ...draft, subtitle: event.target.value })} /></label>
      <div className="grid gap-2">首页主题<PanelSelect label="首页主题" items={themes} value={draft.theme} onChange={theme => setDraft({ ...draft, theme: theme as SiteDisplay['theme'] })} /></div>
      <label className="flex items-center justify-between">顶部公告<Switch checked={draft.showAnnouncements} onCheckedChange={showAnnouncements => setDraft({ ...draft, showAnnouncements })} /></label>
      <label className="flex items-center justify-between">自动轮播<Switch checked={draft.autoplay} onCheckedChange={autoplay => setDraft({ ...draft, autoplay })} /></label>
      <label className="grid gap-2">推荐区布局<PanelSelect label="推荐区布局" items={Object.entries(heroLayouts).map(([value, label]) => ({ value, label }))} value={hero.layout} onChange={layout => setDraft({ ...draft, hero: { ...hero, layout: layout as typeof hero.layout } })} /></label>
      <label>轮播间隔（秒）<Input type="number" min={3} max={30} step={0.5} value={hero.interval} onChange={event => setDraft({ ...draft, hero: { ...hero, interval: Number(event.target.value) } })} /></label>
      <Button type="button" variant="outline" onClick={() => setEditing(true)}>编排首页推荐 · {hero.slides.length || '自动'}</Button>
      <Button type="button" variant="outline" onClick={() => setCurating(true)}>管理分类、标签、精选书单与公约</Button>
      <Dialog open={curating} onOpenChange={setCurating}>
        <DialogContent className="max-h-[85svh] overflow-auto"><DialogTitle>书库运营</DialogTitle>
          {curating && <Suspense fallback={<p role="status" data-loading-placeholder="">读取中…</p>}><CurationPanel /></Suspense>}
        </DialogContent>
      </Dialog>
      <p className="text-xs text-muted-foreground">最多 12 张。未配置时自动推荐。编排完成后，保存并发布才会对读者生效。</p>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="w-full max-w-full overflow-auto sm:max-w-full">
          <DialogTitle>首页推荐 · 添加模板，点击画面编辑</DialogTitle>
          {editing && <Suspense fallback={<p role="status" data-loading-placeholder="">正在打开编排工具…</p>}><HeroEditor slides={hero.slides} apply={slides => {
            setDraft({ ...draft, hero: { ...hero, slides } })
            setEditing(false)
          }} /></Suspense>}
        </DialogContent>
      </Dialog>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving || !draft.title.trim() || !draft.subtitle.trim()}><Save />{saving ? '保存中…' : '保存并发布'}</Button>
        <Button type="button" variant="ghost" onClick={() => setDraft({ ...defaultDisplay, revision: draft.revision })}>恢复默认值</Button>
      </div>
    </fieldset> : !error && <p role="status">正在读取展示设置…</p>}
  </form>
}
