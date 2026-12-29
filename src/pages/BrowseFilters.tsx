import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { FilterChip } from '@/components/ui/filter-chip'
import { Input } from '@/components/ui/input'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { apiRequest, publicRequest } from '@/lib/api'
import { change, filters } from '@/lib/browse-filters'
import { useCurrentUser } from '@/services/user.service'

export default function BrowseFilters({ params, tags, apply }: { params: URLSearchParams; tags: string[]; apply: (next: URLSearchParams) => void }) {
  const [draft, setDraft] = useState(params)
  const [mode, setMode] = useState<'tag' | 'excludeTag'>('tag')
  const [options, setOptions] = useState<import('../../shared/contracts/curation').TagSetting[]>([])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const me = useCurrentUser()
  useEffect(() => {
    const controller = new AbortController()
    void publicRequest<typeof options>('book-tags?include=counts', 'GET', controller.signal).then(setOptions).catch(() => {
      if (!controller.signal.aborted) toast.error('热门标签加载失败，仍可手动输入')
    })
    return () => controller.abort()
  }, [])
  const term = search.trim()
  const counts = new Map(options.map(item => [item.tag, item.count]))
  const metadata = new Map(options.map(item => [item.tag, item]))
  const choices = [...new Set([...draft.getAll('tag'), ...draft.getAll('excludeTag'), ...tags, ...counts.keys(), term])]
    .filter(tag => tag && (tag.includes(term) || metadata.get(tag)?.groupName.includes(term) || metadata.get(tag)?.aliases.some(alias => alias.includes(term)) || (tag.startsWith('提示·') ? '内容提示' : '作品标签').includes(term)))
  const groups = new Map<string, string[]>()
  for (const tag of choices) {
    if (tag.startsWith('提示·')) continue
    const key = metadata.get(tag)?.groupName || '其他标签'
    const members = groups.get(key) ?? []
    members.push(tag)
    groups.set(key, members)
  }
  const toggle = (tag: string) => {
    if (mode === 'tag' && !draft.getAll(mode).includes(tag) && draft.getAll(mode).length >= 8) return toast.error('最多组合 8 个标签')
    if (!draft.getAll(mode).includes(tag) && draft.getAll(mode).length >= 32) return toast.error('每组最多筛选 32 个标签')
    setDraft(change(draft, mode, tag))
  }
  async function preferences(save: boolean) {
    setBusy(true)
    try {
      if (save) {
        await apiRequest('me/settings', 'PUT', { ui: { bookTags: { tag: draft.getAll('tag'), excludeTag: draft.getAll('excludeTag'), tagMode: draft.get('tagMode') ?? 'all' } } })
        toast.success('标签偏好已保存')
      } else {
        const result = await apiRequest<{ ui: { bookTags?: Record<string, unknown> } }>('me/settings')
        const saved = result.ui.bookTags
        if (!saved) return toast.info('尚未保存标签偏好')
        const next = new URLSearchParams(draft)
        next.delete('page')
        next.set('tagMode', saved.tagMode === 'any' ? 'any' : 'all')
        for (const key of ['tag', 'excludeTag']) {
          next.delete(key)
          const values = saved[key]
          if (Array.isArray(values)) for (const tag of values.slice(0, key === 'tag' ? 8 : 32)) {
            if (typeof tag === 'string' && tag.length <= 20) next.append(key, tag)
          }
        }
        setDraft(next)
      }
    } catch { toast.error('标签偏好同步失败，请重试') } finally { setBusy(false) }
  }
  const tagChip = (tag: string) => <FilterChip key={tag} label={tag.replace(/^提示·/, '') + (counts.has(tag) ? ` · ${counts.get(tag)}` : '')}
    selected={draft.getAll(mode).includes(tag)} onClick={() => toggle(tag)} />
  return <>
    <div className="min-h-0 flex-1 space-y-7 overflow-y-auto p-5">
      {filters.map(({ key, label, options }) => <fieldset key={key}>
        <legend className="mb-3 text-sm font-semibold">{label}</legend>
        <div className="flex flex-wrap gap-2">
          <FilterChip label="不限" selected={!draft.has(key)} onClick={() => setDraft(change(draft, key))} />
          {options.map(([value, name]) => <FilterChip key={value} label={name} selected={draft.get(key) === value} onClick={() => setDraft(change(draft, key, value))} />)}
        </div>
      </fieldset>)}
      <fieldset className="space-y-3 text-sm">
        <legend className="font-semibold">阅读偏好</legend>
        <label className="block">最终女主人数
          <Input className="mt-2" type="number" min={1} step={1} placeholder="不限" value={draft.get('heroines') ?? ''}
            onChange={event => setDraft(change(draft, 'heroines', event.target.value))} />
        </label>
        <label className="block">人物属性、相处或节奏
          <Input className="mt-2" placeholder="如温柔、和谐、慢热" maxLength={60} value={draft.get('trait') ?? ''}
            onChange={event => setDraft(change(draft, 'trait', event.target.value))} />
        </label>
        <p className="text-xs text-muted-foreground">仅匹配已核查的阅读导引和公开人物档案。</p>
      </fieldset>
      <fieldset disabled={busy}>
        <legend className="mb-3 text-sm font-semibold">作品标签</legend>
        <SegmentedControl className="expressive-group" aria-label="标签匹配方式">
          {(['tag', 'excludeTag'] as const).map(key => <SegmentedControlItem key={key} data-checked={mode === key ? '' : undefined} aria-pressed={mode === key} onClick={() => setMode(key)}>
            {key === 'tag' ? '包含' : '排除任一'} · {draft.getAll(key).length}{key === 'tag' && '/8'}
          </SegmentedControlItem>)}
        </SegmentedControl>
        {mode === 'tag' && <div className="mt-3 flex gap-2">
          <FilterChip label="同时包含全部" selected={draft.get('tagMode') !== 'any'} onClick={() => setDraft(change(draft, 'tagMode'))} />
          <FilterChip label="包含任意一个" selected={draft.get('tagMode') === 'any'} onClick={() => setDraft(change(draft, 'tagMode', 'any'))} />
        </div>}
        <Input className="my-3" value={search} maxLength={20} onChange={event => setSearch(event.target.value)} placeholder="搜索或输入标签" aria-label="搜索或输入标签" />
        {[...groups].map(([name, tags]) => <div className="mt-3" key={name}>
          {(groups.size > 1 || name !== '其他标签') && <p className="mb-2 text-xs text-muted-foreground">{name}</p>}
          <div className="flex flex-wrap gap-2">{tags.map(tagChip)}</div>
        </div>)}
        {choices.some(tag => tag.startsWith('提示·')) && <details className="mt-4 text-sm">
          <summary className="cursor-pointer">内容提示 · 可能含剧透</summary>
          <div className="mt-3 flex flex-wrap gap-2">{choices.filter(tag => tag.startsWith('提示·')).map(tagChip)}</div>
        </details>}
      </fieldset>
    </div>
    {me && <div className="flex justify-between px-5 py-2">
      <Button disabled={busy} variant="link" size="sm" onClick={() => preferences(false)}>载入我的标签</Button>
      <Button disabled={busy} variant="link" size="sm" onClick={() => preferences(true)}>保存标签偏好</Button>
    </div>}
    <div className="flex gap-3 border-t p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
      <Button variant="ghost" onClick={() => { const next = new URLSearchParams(draft); for (const key of ['format', 'status', 'words', 'route', 'heroines', 'trait', 'tagMode', 'tag', 'excludeTag', 'page']) next.delete(key); setDraft(next); setSearch('') }}>重置</Button>
      <Button className="flex-1" onClick={() => { const next = new URLSearchParams(draft); next.delete('filters'); apply(next) }}>应用筛选</Button>
    </div>
  </>
}
