import { useEffect, useState } from 'react'
import { useRevalidator } from 'react-router'
import { RefreshCw, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { apiRequest } from '@/lib/api'
import type { Curation } from '../../shared/contracts/curation'

const modes = { category: '分类', tag: '标签', list: '精选书单', standard: '公约' }
type Mode = keyof typeof modes
const select = 'h-10 min-w-0 rounded-xl border bg-background px-3'

export default function CurationPanel() {
  const [data, setData] = useState<Curation>()
  const [mode, setMode] = useState<Mode>('category')
  const [key, setKey] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { revalidate } = useRevalidator()
  useEffect(() => {
    const controller = new AbortController()
    void apiRequest<Curation>('admin/curation', 'GET', undefined, controller.signal).then(value => {
      if (!controller.signal.aborted) { setData(value); setError('') }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [refresh])
  const category = data?.categories.find(item => item.id === key)
  const tag = data?.tags.find(item => item.tag === key)
  const list = data?.selections.find(item => item.id === key)
  async function save(form: HTMLFormElement, remove = false) {
    if (!data || busy) return
    const fields = new FormData(form)
    const body = { ...Object.fromEntries(fields), revision: data.revision, kind: mode, remove,
      position: Number(fields.get('position')), enabled: fields.has('enabled'),
      aliases: String(fields.get('aliases') ?? '').split(/[、,，\n]/).map(item => item.trim()).filter(Boolean) }
    setBusy(true)
    setError('')
    try {
      const result = await apiRequest<Curation>('admin/curation', 'PATCH', body)
      setData(result)
      setKey('')
      toast.success(modes[mode] + '已更新')
      void revalidate()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '更新失败') }
    finally { setBusy(false) }
  }
  const choices = mode === 'category' ? data?.categories.map(item => ({ id: item.id, title: (item.parent ? '↳ ' : '') + item.id + ' · ' + item.count + (item.enabled ? '' : '（停用）') }))
    : mode === 'tag' ? data?.tags.map(item => ({ id: item.tag, title: item.tag + ' · ' + item.count })) : data?.selections
  return <section className="space-y-4 rounded-3xl bg-muted/40 p-4 text-sm">
    <div className="flex items-center justify-between"><h2 className="text-base font-semibold">书库运营</h2>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setKey(''); setData(undefined); setRefresh(value => value + 1) }}><RefreshCw />重新加载</Button>
    </div>
    <Tabs value={mode} onValueChange={value => { setKey(''); setMode(value as Mode); setError('') }}>
      <TabsList aria-label="运营内容" className="justify-start">
        {Object.entries(modes).map(([id, title]) => <TabsTrigger key={id} disabled={busy} value={id}>{title}</TabsTrigger>)}
      </TabsList>
    </Tabs>
    {data ? <form key={mode + key + data.revision} onSubmit={event => { event.preventDefault(); event.stopPropagation(); void save(event.currentTarget) }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 [&_label]:grid [&_label]:gap-2">
        {mode !== 'standard' && <label>选择已有{modes[mode]}<select className={select} value={key} onChange={event => setKey(event.target.value)}>
          <option value="">新增{modes[mode]}</option>
          {choices?.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select></label>}
        {mode === 'category' && <>
          <label>分类名称<Input name="id" readOnly={!!key} required maxLength={20} defaultValue={key} /></label>
          <label>所属主分类<select name="parent" className={select} defaultValue={category?.parent ?? ''}><option value="">作为主分类</option>
            {data.categories.filter(item => !item.parent && item.id !== key).map(item => <option key={item.id}>{item.id}</option>)}
          </select></label>
          <label><span className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={category?.enabled ?? true} />允许新作投稿</span></label>
          <p className="text-xs text-muted-foreground">有子分类时，作者选择具体子类。停用后保留已有作品和读者的分类链接。</p>
        </>}
        {mode === 'tag' && <>
          <label>主标签<Input name="tag" required readOnly={!!key} maxLength={20} defaultValue={key} /></label>
          <label>分组<Input name="groupName" maxLength={20} defaultValue={tag?.groupName} placeholder="如：人物属性" /></label>
          <label>合并别名<Textarea name="aliases" defaultValue={tag?.aliases.join('、')} placeholder="用顿号分隔，同义标签将合并计数" /></label>
          <p className="text-xs text-muted-foreground">旧标签仍能用于筛选。移除别名后，原来的标签会重新独立显示。</p>
        </>}
        {mode === 'list' && <>
          <label>公开书单编号<Input name="id" required readOnly={!!key} defaultValue={key} placeholder="书单链接中 list= 后的编号" /></label>
          <label>推荐语<Textarea name="reason" required maxLength={160} defaultValue={list?.reason} /></label>
          <p className="text-xs text-muted-foreground">最多展示 6 份书单。书单隐藏或不含公开作品时会退出首页。</p>
        </>}
        {(mode === 'category' || mode === 'list') && <label>展示顺序（小号在前）<Input type="number" name="position" min={0} max={9999} required defaultValue={category?.position ?? list?.position ?? 100} /></label>}
        {mode === 'standard' && <>
          <p>现行公约 · {data.editions[0]?.version}　<a href="/standards" target="_blank" rel="noreferrer" className="text-primary underline">查看历史版本</a></p>
          <label>新版本号<Input name="version" maxLength={20} required placeholder="如 V1.4" /></label>
          <label>公约条款（每行一条）<Textarea name="content" rows={8} required maxLength={10000} defaultValue={data.editions[0]?.content} /></label>
        </>}
        <div className="flex flex-wrap gap-2"><Button type="submit"><Save />{busy ? '保存中…' : mode === 'standard' ? '发布新公约' : '保存' + modes[mode]}</Button>
          {mode === 'list' && key && <Button type="button" variant="outline" onClick={event => void save(event.currentTarget.form!, true)}>移出精选</Button>}
        </div>
      </fieldset>
    </form> : !error && <p role="status">读取配置中…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}
