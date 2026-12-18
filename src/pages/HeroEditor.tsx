import { Puck, type Config, type Data } from '@puckeditor/core'
import '@puckeditor/core/no-external.css'
import { useEffect, useState } from 'react'
import { HeroSlide, slideContent } from '@/components/book/HeroSlide'
import { assetUrl, publicRequest, uploadImage } from '@/lib/api'
import type { Book } from '@/types'
import { defaultSlide, heroArt, heroBlocks, heroTemplates, type HeroSlide as Slide } from '../../shared/contracts/hero'

function ArtField({ label, value, change }: { label: string; value: string; change: (path: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <div className="grid gap-2">
    <label>{label}<select value={value} onChange={event => change(event.target.value)} disabled={busy}>
      <option value="">默认</option>
      {Object.entries(heroArt).map(([src, name]) => <option key={src} value={src}>{name}</option>)}
      {value.startsWith('/uploads/') && <option value={value}>已上传图片</option>}
    </select></label>
    {value && <img src={assetUrl(value)} alt="" className="h-20 w-full object-contain" />}
    <input type="file" aria-label={'上传' + label} accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} onChange={async event => {
      const file = event.target.files?.[0]
      if (!file) return
      event.target.value = ''
      setBusy(true)
      setError('')
      try { change(await uploadImage(file, 'image', undefined, true)) }
      catch (reason) { setError(reason instanceof Error ? reason.message : '上传失败') }
      finally { setBusy(false) }
    }} />
    {busy && <span role="status">上传中…</span>}
    {error && <span role="alert">{error}</span>}
  </div>
}

function BookPicker({ ids, max, change }: { ids: string[]; max: number; change: (ids: string[]) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Book[]>([])
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setError(false)
      publicRequest<Book[]>('books?pageSize=20&q=' + encodeURIComponent(query), 'GET', controller.signal)
        .then(setResults).catch(() => { if (!controller.signal.aborted) setError(true) })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query])
  return <div>
    <label>选择作品（最多 {max} 本）<input type="search" placeholder="搜索作品" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {error && <p role="alert">作品加载失败</p>}
    <div className="max-h-40 overflow-auto">{results.map(book => <label key={book.id} className="block py-1">
      <input type="checkbox" checked={ids.includes(book.id)} onChange={event => change(event.target.checked ? [...ids, book.id].slice(-max) : ids.filter(id => id !== book.id))} /> {book.title}
    </label>)}</div>
    <button type="button" onClick={() => change([])}>清空已选（{ids.length}）</button>
  </div>
}

function localTime(value: string) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16)
}

function Fields({ value, onChange }: { value: Slide; onChange: (slide: Slide) => void }) {
  const pure = value.template === 'image'
  const works = ['book', 'comic', 'collection'].includes(value.template)
  const update = (fields: Partial<Slide>) => onChange({ ...value, ...fields })
  return <div className="hero-fields grid gap-4 text-sm">
    <label><input type="checkbox" checked={value.enabled} onChange={event => update({ enabled: event.target.checked })} /> 启用这一张</label>
    {works && <BookPicker ids={value.bookIds} max={value.template === 'collection' ? 3 : 1} change={bookIds => update({ bookIds })} />}
    <label>{pure ? '图片说明（仅供辅助阅读）' : '标题'}<input value={value.title} maxLength={120} onChange={event => update({ title: event.target.value })} /></label>
    {!pure && <>
      <label>标记<input value={value.badge} maxLength={24} onChange={event => update({ badge: event.target.value })} /></label>
      <label>简介<textarea value={value.subtitle} maxLength={240} onChange={event => update({ subtitle: event.target.value })} /></label>
      <label>按钮文字<input value={value.cta} maxLength={16} onChange={event => update({ cta: event.target.value })} /></label>
      <label>文字位置<select value={value.align} onChange={event => update({ align: event.target.value as Slide['align'] })}>
        <option value="left">居左</option><option value="center">居中</option><option value="right">居右</option>
      </select></label>
    </>}
    {value.template === 'custom' && <div>内容顺序
      {[...value.blocks, ...defaultSlide.blocks.filter(block => !value.blocks.includes(block))].map((block, index) => <div className="flex gap-3 py-1" key={block}>
        <label><input type="checkbox" checked={value.blocks.includes(block)} onChange={event => update({ blocks: event.target.checked ? [...value.blocks, block] : value.blocks.filter(item => item !== block) })} /> {heroBlocks[block]}</label>
        {index > 0 && index < value.blocks.length && <button type="button" onClick={() => {
          const blocks = [...value.blocks]
          blocks.splice(index, 1)
          blocks.splice(index - 1, 0, block)
          update({ blocks })
        }}>上移 ↑</button>}
      </div>)}
    </div>}
    <label>站内跳转<input placeholder="/browse" value={value.href} onChange={event => update({ href: event.target.value })} /></label>
    <ArtField label="主图" value={value.image} change={image => update({ image })} />
    <ArtField label="手机图" value={value.mobileImage} change={mobileImage => update({ mobileImage })} />
    <label>横向焦点 {value.focus}%<input type="range" min={0} max={100} value={value.focus} onChange={event => update({ focus: Number(event.target.value) })} /></label>
    {(['startsAt', 'endsAt'] as const).map(key => <label key={key}>{key === 'startsAt' ? '开始' : '结束'}时间（本地）<input type="datetime-local" value={localTime(value[key])} onChange={event => update({ [key]: event.target.value ? new Date(event.target.value).toISOString() : '' })} /></label>)}
  </div>
}

function Preview({ slide }: { slide: Slide }) {
  const [books, setBooks] = useState<Book[]>([])
  const ids = slide.bookIds.join(',')
  useEffect(() => {
    if (!ids) return
    const controller = new AbortController()
    Promise.all(ids.split(',').map(id => publicRequest<{ book: Book }>('books/' + encodeURIComponent(id), 'GET', controller.signal)))
      .then(values => setBooks(values.map(value => value.book))).catch(() => { if (!controller.signal.aborted) setBooks([]) })
    return () => controller.abort()
  }, [ids])
  return <div className="p-2">
    <div className="hero-preview"><HeroSlide promo={slideContent(slide, books)} books={books} priority preview /></div>
    {!slide.enabled && <p>已停用</p>}
  </div>
}

type Templates = Record<Slide['template'], { slide: Slide }>
const components = {} as Config<Templates>['components']
for (const template of Object.keys(heroTemplates) as Slide['template'][]) {
  components[template] = {
    label: heroTemplates[template],
    defaultProps: { slide: { ...defaultSlide, template, title: ['book','comic'].includes(template) ? '' : heroTemplates[template], image: template === 'image' ? '/hero/shore.jpg' : '' } },
    fields: { slide: { type: 'custom', render: Fields } },
    render: Preview,
  }
}
const config: Config<Templates> = { components, root: { fields: {} } }

export default function HeroEditor({ slides, apply }: { slides: Slide[]; apply: (data: Slide[]) => void }) {
  const data: Data<Templates> = { root: { props: {} }, content: slides.map(slide => ({ type: slide.template, props: { id: slide.id, slide } })) }
  return <Puck config={config} data={data} iframe={{ enabled: false }} height="80dvh" headerTitle="首页推荐" renderHeaderActions={({ state, dispatch }) => <>
    <select aria-label="添加模板" value="" disabled={state.data.content.length >= 12} className="rounded-full bg-muted px-3 py-2 text-foreground" onChange={event => {
      const index = state.data.content.length
      dispatch({ type: 'insert', componentType: event.target.value, destinationZone: 'root:default-zone', destinationIndex: index })
      dispatch({ type: 'setUi', ui: { itemSelector: { index, zone: 'root:default-zone' } } })
    }}>
      <option value="" disabled>＋ 添加模板</option>
      {Object.entries(heroTemplates).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
    <button type="button" disabled={state.data.content.length > 12} className="rounded-full bg-primary px-4 py-2 text-primary-foreground" onClick={() => apply(state.data.content.map(item => ({ ...item.props.slide, id: item.props.id })))}>{state.data.content.length > 12 ? '最多 12 张' : '应用到设置'}</button>
  </>
  } />
}
