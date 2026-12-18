import { Check, Headphones, RotateCcw, Square, Upload } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { ReaderDrawer } from './ReaderDrawer'
import { Slider } from '@/components/ui/slider'
import { ScrollArea } from '@/components/ui/scroll-area'
import { FontSizeControl } from './FontSizeControl'
import { Switch } from '@/components/ui/switch'
import { findFont, loadLocalFont, READER_FONTS } from '@/lib/fonts'
import { cn } from '@/lib/utils'
import { useReaderService } from '@/services/reader.service'
import { PaperPicker } from './PaperPicker'

interface ReaderSettingsPanelProps {
  comic?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  tts?: {
    supported: boolean
    speaking: boolean
    speakFrom: (index: number) => void
    stop: () => void
    remainingSeconds: number
    setSleepTimer: (minutes: number) => void
  }
}

/** 阅读设置：主题 / 开源字体 / 字号 / 行距 / 段距 / 页宽 / 段评 / 弹幕 / 朗读 */
export function ReaderSettingsPanel({ open, onOpenChange, tts, comic }: ReaderSettingsPanelProps) {
  const saved = useReaderService((s) => s.settings)
  const [preview, setPreview] = useState<Partial<typeof saved> | null>(null)
  const settings = { ...saved, ...preview }
  const previewSetting = (key: 'fontSize' | 'lineHeight' | 'paraSpacing' | 'pageWidth' | 'danmakuOpacity' | 'ttsRate') =>
    (value: number | null) => setPreview(value === null ? null : { [key]: value })
  useLayoutEffect(() => {
    if (!preview || !open) return
    const article = document.querySelector<HTMLElement>('.reader-paper')
    if (!article) return
    const { fontSize, lineHeight, paraSpacing, pageWidth } = preview
    if (fontSize) article.style.setProperty('--preview-size', `${fontSize}px`)
    if (lineHeight) article.style.setProperty('--preview-line', String(lineHeight))
    const layout = article.closest<HTMLElement>('.reader-layout')
    if (pageWidth) layout?.style.setProperty('--preview-width', `${pageWidth}px`)
    if (paraSpacing) article.style.setProperty('--preview-gap', `${paraSpacing}em`)
    return () => {
      layout?.style.removeProperty('--preview-width')
      for (const key of ['size', 'line', 'gap']) article.style.removeProperty(`--preview-${key}`)
    }
  }, [preview, open])
  const setSetting = useReaderService((s) => s.setSetting)
  const resetSettings = useReaderService((s) => s.resetSettings)
  const customFonts = useReaderService((s) => s.customFonts)
  const addCustomFont = useReaderService((s) => s.addCustomFont)
  const fileRef = useRef<HTMLInputElement>(null)

  const fonts = [...READER_FONTS, ...customFonts]
  const current = findFont(settings.fontId, customFonts)

  const onImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const font = await loadLocalFont(file)
      addCustomFont(font)
      setSetting('fontId', font.id)
      toast.success(`已导入字体「${font.name}」`)
    } catch {
      toast.error('字体文件无法解析', { description: '请选择 .ttf / .otf / .woff / .woff2 文件' })
    }
  }

  return (
    <ReaderDrawer panel="settings" open={open} onOpenChange={onOpenChange}>
        <DrawerHeader className="border-b pb-3 text-left">
          <DrawerTitle className="">阅读设置</DrawerTitle>
          <DrawerDescription>设置会自动保存在本机</DrawerDescription>
        </DrawerHeader>

        <ScrollArea className="flex-1" overscrollContain>
        <div className="space-y-6 p-4" data-reading-options="">
          <section className="space-y-3">
            <h3 className="text-xs font-medium text-muted-foreground">阅读方式</h3>
            {comic ? <ComicSettings /> : <><div className="grid grid-cols-2 gap-2">
              {(['scroll', 'page'] as const).map(mode => <Button key={mode} variant={settings.readingMode === mode ? 'default' : 'outline'} size="sm" aria-pressed={settings.readingMode === mode} onClick={() => setSetting('readingMode', mode)}>{mode === 'scroll' ? '连续滚动' : '整屏翻页'}</Button>)}
            </div>
            {settings.readingMode === 'page' && <>
              <p className="text-xs text-muted-foreground">左右滑动、轻点正文两侧或使用方向键翻页。点中间可查看段评。</p>
              <div className="flex flex-wrap items-center gap-2 text-xs">两侧点击区{([20,30,40] as const).map(value => <Button size="xs" key={value} aria-pressed={settings.pageEdge === value} variant={settings.pageEdge === value ? 'default' : 'outline'} onClick={() => setSetting('pageEdge',value)}>{value}%</Button>)}</div>
              <ToggleRow label="平滑翻页" desc="关闭全站界面动效时自动停用" checked={settings.smoothPage} onChange={value => setSetting('smoothPage',value)} />
            </>}
            <ToggleRow label="首行缩进" desc="每段首行缩进两个汉字" checked={settings.firstLineIndent} onChange={value => setSetting('firstLineIndent', value)} />
            </>}
          </section>
          {/* 主题 */}
          <PaperPicker />

          {/* 字体 */}
          {!comic && <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-medium text-muted-foreground">字体 · 全部为开源字体</h3>
              <Button variant="ghost" size="xs" onClick={() => fileRef.current?.click()}>
                <Upload className="size-3.5" />
                导入本地字体
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2"
                className="hidden"
                onChange={(e) => {
                  void onImport(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </div>
            <div data-reveal-list="option" className="space-y-1.5">
              {fonts.map((f) => {
                const selected = settings.fontId === f.id
                return (
                  <button
                    key={f.id}
                    onClick={() => setSetting('fontId', f.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors',
                      selected ? 'border-primary bg-primary/5' : 'border-border/70 hover:bg-muted',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium">{f.name}</span>
                        {f.license && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">{f.license}</span>}
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">{f.desc}</p>
                    </div>
                    <span className="shrink-0 text-lg" style={{ fontFamily: f.family }}>
                      {f.sample}
                    </span>
                    {selected && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                )
              })}
            </div>
          </section>}

          {/* 字号 / 行距 / 段距 / 页宽 */}
          <section className="space-y-4">
            {!comic && <>
            <SliderRow label="字号" value={`${settings.fontSize}px`}>
              <FontSizeControl onPreview={previewSetting('fontSize')} />
            </SliderRow>
            <SliderRow label="行距" value={settings.lineHeight.toFixed(1)}>
              <Slider label="行距" value={saved.lineHeight} onPreview={previewSetting('lineHeight')} min={1.5} max={2.4} step={0.1} onValueChange={value => setSetting('lineHeight', value)} />
            </SliderRow>
            <SliderRow label="段距" value={`${settings.paraSpacing.toFixed(1)}em`}>
              <Slider label="段距" value={saved.paraSpacing} onPreview={previewSetting('paraSpacing')} min={0.4} max={1.6} step={0.1} onValueChange={value => setSetting('paraSpacing', value)} />
            </SliderRow>
            </>}
            <SliderRow label="页面宽度" value={`${settings.pageWidth}px`}>
              <Slider label="页面宽度" value={saved.pageWidth} onPreview={previewSetting('pageWidth')} min={560} max={1000} step={20} onValueChange={value => setSetting('pageWidth', value)} />
            </SliderRow>
          </section>

          {/* 段评 / 弹幕 */}
          <section className="space-y-3">
            <ToggleRow
              label={comic ? '画页下方显示评论数' : '段尾显示评论数'}
              desc={comic ? '只在有页评时显示数量' : '仅标记已有评论的段落'}
              checked={settings.showParaCount}
              onChange={(v) => setSetting('showParaCount', v)}
            />
            <ToggleRow label="弹幕" desc={comic ? '只显示当前画页的弹幕' : '本章弹幕会在正文上方飘过'} checked={settings.danmaku} onChange={(v) => setSetting('danmaku', v)} />
            {settings.danmaku && (
              <SliderRow label="弹幕不透明度" value={`${Math.round(settings.danmakuOpacity * 100)}%`}>
                <Slider
                  label="弹幕不透明度"
                  value={saved.danmakuOpacity}
                  onPreview={previewSetting('danmakuOpacity')}
                  min={0.2}
                  max={1}
                  step={0.05}
                  onValueChange={value => setSetting('danmakuOpacity', value)}
                />
              </SliderRow>
            )}
          </section>

          {/* 朗读 */}
          {tts && (
            <section className="space-y-3">
              <h3 className="text-xs font-medium text-muted-foreground">朗读</h3>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!tts.supported}
                  onClick={() => (tts.speaking ? tts.stop() : tts.speakFrom(0))}
                >
                  {tts.speaking ? <Square className="size-3.5" /> : <Headphones className="size-3.5" />}
                  {tts.speaking ? '停止朗读' : '朗读本章'}
                </Button>
                <span className="text-[11px] text-muted-foreground">
                  {tts.supported ? '使用浏览器内置语音' : '当前浏览器不支持'}
                </span>
              </div>
              <SliderRow label="语速" value={`${settings.ttsRate}x`}>
                <Slider label="语速" value={saved.ttsRate} onPreview={previewSetting('ttsRate')} min={0.6} max={2} step={0.1} onValueChange={value => setSetting('ttsRate', value)} />
              </SliderRow>
              <ToggleRow label="朗读跟随" desc="突出当前段落，自动滚动到正在朗读的位置" checked={settings.ttsFollow} onChange={value => setSetting('ttsFollow', value)} />
              <label className="flex items-center justify-between gap-3 text-sm">
                睡眠定时
                <select className="rounded-md border bg-background px-2 py-1 text-xs" aria-label="朗读睡眠定时" disabled={!tts.speaking} value={tts.remainingSeconds ? String(Math.ceil(tts.remainingSeconds / 60)) : '0'} onChange={event => tts.setSleepTimer(Number(event.target.value))}>
                  <option value="0">不定时</option>
                  {tts.remainingSeconds > 0 && ![5, 15, 30, 60].includes(Math.ceil(tts.remainingSeconds / 60)) && <option value={Math.ceil(tts.remainingSeconds / 60)}>剩余 {Math.ceil(tts.remainingSeconds / 60)} 分钟</option>}
                  {[5, 15, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} 分钟</option>)}
                </select>
              </label>
              <p className="text-[11px] text-muted-foreground">语速从下一段生效。定时结束后停止朗读。</p>
            </section>
          )}

          <div className="flex items-center justify-between border-t pt-3 text-[11px] text-muted-foreground">
            <span>{comic ? '漫画与小说共用纸色和页面宽度' : `当前字体：${current.name}`}</span>
            <Button variant="ghost" size="xs" onClick={resetSettings}>
              <RotateCcw className="size-3.5" />
              恢复默认
            </Button>
          </div>
        </div>
        </ScrollArea>
    </ReaderDrawer>
  )
}

function ComicSettings() {
  const { comicMode, comicFit } = useReaderService(state => state.settings)
  const setSetting = useReaderService(state => state.setSetting)
  const [fullscreen, setFullscreen] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement)
  useEffect(() => {
    const update = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  return <>
    <div className="grid grid-cols-2 gap-2">
      {(['strip', 'single'] as const).map(mode => <Button key={mode} variant={comicMode === mode ? 'default' : 'outline'} size="sm" aria-pressed={comicMode === mode}
        onClick={() => setSetting('comicMode', mode)}>{mode === 'strip' ? '连续阅读' : '单页阅读'}</Button>)}
    </div>
    <p className="text-[11px] text-muted-foreground">点图放大，双击缩放。单页模式可左右滑动或用图下方的大按钮翻页，首尾页可切换话数。</p>
    <h3 className="text-xs font-medium text-muted-foreground">画页尺寸</h3>
    <div className="grid grid-cols-3 gap-2">
      {(['screen', 'width', 'original'] as const).map((fit, index) => <Button key={fit} size="sm" variant={comicFit === fit ? 'default' : 'outline'} aria-pressed={comicFit === fit}
        onClick={() => setSetting('comicFit', fit)}>{['适应屏幕', '适应宽度', '原始尺寸'][index]}</Button>)}
    </div>
    {typeof document !== 'undefined' && document.fullscreenEnabled && <ToggleRow label="全屏阅读" desc="按 Esc 可退出全屏" checked={fullscreen} onChange={value => {
      const result = value ? document.documentElement.requestFullscreen() : document.exitFullscreen()
      void result.catch(() => toast.error('浏览器未能切换全屏'))
    }} />}
  </>
}

function SliderRow({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div data-reveal="option">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className="text-xs tabular-nums">{value}</span>
      </div>
      {children}
    </div>
  )
}

function ToggleRow({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label data-reveal="option" className="flex cursor-pointer items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        <span className="block text-[11px] text-muted-foreground">{desc}</span>
      </span>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </label>
  )
}
