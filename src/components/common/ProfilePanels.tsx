import { Check, Image, LockKeyhole } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useRevalidator } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiRequest, assetUrl, uploadImage } from '@/lib/api'
import { ProgressiveImage } from './ProgressiveImage'
import { ProfileImagePicker } from './ProfileImagePicker'
import { cn } from '@/lib/utils'
import { PROFILE_BANNERS, type ProfileBanner, type ReadingStats } from '../../../shared/contracts/profile'

const bannerNames: Record<ProfileBanner, string> = { coast: '海岸来信', summer: '盛夏微风', cafe: '街角咖啡', books: '书页之间' }

export function ProfileBannerPanel({ banner = 'coast', url, editable }: { banner?: ProfileBanner; url?: string; editable: boolean }) {
  const [failed, setFailed] = useState<string>()
  const source = url ? assetUrl(url) : `/breeze/${banner}.webp`
  const label = failed === source ? bannerNames.coast : url ? '自定义横幅' : bannerNames[banner]
  return <header data-profile-banner="" className="relative h-40 overflow-hidden rounded-2xl bg-muted sm:h-56">
    <ProgressiveImage src={failed === source ? '/breeze/coast.webp' : source} onUnavailable={() => setFailed(source)} onError={() => setFailed(source)} alt={label} className="h-full w-full object-cover object-[center_46%] dark:brightness-75" fetchPriority="high" />
    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/30 to-transparent" />
    {!url && <p className="absolute top-4 left-4 rounded-full bg-white/85 px-3 py-1 text-[11px] text-slate-700">海风据点 · {label}</p>}
    {editable && <BannerEditor banner={url ? undefined : banner} />}
  </header>
}

function BannerEditor({ banner }: { banner?: ProfileBanner }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const revalidator = useRevalidator()
  const save = async (value: ProfileBanner | File) => {
    setSaving(true)
    try {
      if (typeof value === 'string') await apiRequest('me/settings', 'PUT', { ui: { profileBanner: value } })
      else await uploadImage(value, 'banner')
      await revalidator.revalidate()
      setFile(null)
      setOpen(false)
      toast.success('个人横幅已更新')
    } catch (error) { toast.error(error instanceof Error ? error.message : '横幅未能保存，请重试') }
    finally { setSaving(false) }
  }
  return <>
    <Button variant="secondary" size="sm" className="absolute top-3 right-3 rounded-full shadow-sm" onClick={() => setOpen(true)}><Image className="size-3.5" />更换横幅</Button>
    <Dialog open={open} onOpenChange={next => { if (!saving) { setOpen(next); setFile(null) } }}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>给主页选一阵海风</DialogTitle><DialogDescription>横幅会展示给访问你主页的书友。</DialogDescription></DialogHeader>
        <ProfileImagePicker kind="banner" file={file} onChange={setFile} disabled={saving} />
        {file && <Button disabled={saving} onClick={() => void save(file)}><Check />使用这张横幅</Button>}
        <div className="grid grid-cols-2 gap-3">
          {PROFILE_BANNERS.map(value => <button key={value} disabled={saving} aria-pressed={banner === value} onClick={() => void save(value)} className={cn('overflow-hidden rounded-xl border text-left disabled:opacity-60', banner === value && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}>
            <img src={`/breeze/${value}.webp`} alt="" className="aspect-[2/1] w-full object-cover" loading="lazy" />
            <span className="flex items-center justify-between px-3 py-2 text-sm">{bannerNames[value]}{banner === value && <Check className="size-4 text-primary" />}</span>
          </button>)}
        </div>
        {saving && <p role="status" className="text-xs text-muted-foreground">正在保存横幅…</p>}
      </DialogContent>
    </Dialog>
  </>
}

export function PrivateReadingFootprint({ userId }: { userId: string }) {
  const [result, setResult] = useState<ReadingStats | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    void apiRequest<ReadingStats>('me/reading-stats?days=90').then(value => {
      if (!cancelled) { setResult(value); setError(false) }
    }).catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [userId, attempt])
  return <section className="mt-6 rounded-2xl border bg-muted/25 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">我的阅读足迹</h2>
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><LockKeyhole className="size-3" />仅自己可见 · 最近 90 天</span>
    </div>
    {error ? <p className="mt-4 text-sm text-muted-foreground">阅读足迹暂时无法加载。<Button variant="link" size="sm" onClick={() => setAttempt(value => value + 1)}>重试</Button></p> : !result ? <p data-loading-placeholder="" role="status" className="mt-4 text-sm text-muted-foreground">正在整理你的阅读时光…</p> : <>
      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[['阅读时长', `${result.total} 分钟`], ['日均阅读', `${result.average} 分钟`], ['最长一天', `${result.best} 分钟`], ['连续阅读', `${result.streak} 天`]].map(([label, value]) => <div key={label}><p className="text-lg font-semibold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div>)}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">打开过 {result.openedChapters} 个章节 · 正文共 {result.openedWords.toLocaleString('zh-CN')} 字（重复阅读只计一次）</p>
      <div className="mt-5 flex flex-wrap gap-1" role="list" aria-label="每日阅读时长">
        {result.days.map(day => <span role="listitem" key={day.date} title={`${day.date} · ${day.minutes} 分钟`} aria-label={`${day.date} 阅读 ${day.minutes} 分钟`} className={cn('size-3 rounded-[3px]', day.minutes === 0 ? 'bg-muted' : day.minutes < 15 ? 'bg-primary/30' : day.minutes < 45 ? 'bg-primary/60' : 'bg-primary')} />)}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">{result.total ? '每一次翻页，都留下了一点属于你的时间。' : '从一本喜欢的书开始，留下一格阅读时光。'} 悬停色块可查看每日分钟数。</p>
    </>}
  </section>
}
