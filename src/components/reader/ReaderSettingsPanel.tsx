import { Check, Headphones, RotateCcw, Square, Upload } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useMediaQuery } from '@/hooks/use-media-query'
import { findFont, loadLocalFont, READER_FONTS } from '@/lib/fonts'
import { cn } from '@/lib/utils'
import { READER_THEMES, useReaderService } from '@/services/reader.service'

interface ReaderSettingsPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tts?: {
    supported: boolean
    speaking: boolean
    speakFrom: (index: number) => void
    stop: () => void
  }
}

/** 阅读设置：主题 / 开源字体 / 字号 / 行距 / 段距 / 页宽 / 段评 / 弹幕 / 朗读 */
export function ReaderSettingsPanel({ open, onOpenChange, tts }: ReaderSettingsPanelProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const settings = useReaderService((s) => s.settings)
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
    <Drawer open={open} onOpenChange={onOpenChange} direction={isDesktop ? 'right' : 'bottom'}>
      <DrawerContent className={cn(isDesktop ? 'h-full w-[380px] max-w-none' : 'max-h-[82vh]')}>
        <DrawerHeader className="border-b pb-3 text-left">
          <DrawerTitle className="">阅读设置</DrawerTitle>
          <DrawerDescription>设置会自动保存在本机</DrawerDescription>
        </DrawerHeader>

        <div className="space-y-6 overflow-y-auto p-4">
          {/* 主题 */}
          <section>
            <h3 className="mb-2.5 text-xs font-medium text-muted-foreground">背景主题</h3>
            <div className="grid grid-cols-6 gap-2">
              {READER_THEMES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSetting('theme', t.id)}
                  style={{ backgroundColor: t.bg, color: t.fg }}
                  className={cn(
                    'flex aspect-square flex-col items-center justify-center rounded-full border text-sm transition-transform',
                    settings.theme === t.id ? 'scale-105 ring-2 ring-primary ring-offset-2 ring-offset-background' : 'border-border/80',
                  )}
                  aria-label={t.name}
                >
                  文
                </button>
              ))}
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">{READER_THEMES.find((t) => t.id === settings.theme)?.name}</p>
          </section>

          {/* 字体 */}
          <section>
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
            <div className="space-y-1.5">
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
          </section>

          {/* 字号 / 行距 / 段距 / 页宽 */}
          <section className="space-y-4">
            <SliderRow label="字号" value={`${settings.fontSize}px`}>
              <Slider value={[settings.fontSize]} min={14} max={28} step={1} onValueChange={([v]) => setSetting('fontSize', v ?? 18)} />
            </SliderRow>
            <SliderRow label="行距" value={settings.lineHeight.toFixed(1)}>
              <Slider value={[settings.lineHeight]} min={1.5} max={2.4} step={0.1} onValueChange={([v]) => setSetting('lineHeight', v ?? 1.9)} />
            </SliderRow>
            <SliderRow label="段距" value={`${settings.paraSpacing.toFixed(1)}em`}>
              <Slider value={[settings.paraSpacing]} min={0.4} max={1.6} step={0.1} onValueChange={([v]) => setSetting('paraSpacing', v ?? 0.9)} />
            </SliderRow>
            <SliderRow label="页面宽度" value={`${settings.pageWidth}px`}>
              <Slider value={[settings.pageWidth]} min={560} max={1000} step={20} onValueChange={([v]) => setSetting('pageWidth', v ?? 720)} />
            </SliderRow>
          </section>

          {/* 段评 / 弹幕 */}
          <section className="space-y-3">
            <ToggleRow
              label="段落内显示热评"
              desc="在正文里直接显示该段最热的一条段评"
              checked={settings.showInlineHot}
              onChange={(v) => setSetting('showInlineHot', v)}
            />
            <ToggleRow
              label="段落旁显示评论数"
              desc="有评论的段落会一直带一条虚线"
              checked={settings.showParaCount}
              onChange={(v) => setSetting('showParaCount', v)}
            />
            <ToggleRow label="弹幕" desc="本章弹幕会在正文上方飘过" checked={settings.danmaku} onChange={(v) => setSetting('danmaku', v)} />
            {settings.danmaku && (
              <SliderRow label="弹幕不透明度" value={`${Math.round(settings.danmakuOpacity * 100)}%`}>
                <Slider
                  value={[settings.danmakuOpacity]}
                  min={0.2}
                  max={1}
                  step={0.05}
                  onValueChange={([v]) => setSetting('danmakuOpacity', v ?? 0.55)}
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
                <Slider value={[settings.ttsRate]} min={0.6} max={2} step={0.1} onValueChange={([v]) => setSetting('ttsRate', v ?? 1)} />
              </SliderRow>
            </section>
          )}

          <div className="flex items-center justify-between border-t pt-3 text-[11px] text-muted-foreground">
            <span>当前字体：{current.name}</span>
            <Button variant="ghost" size="xs" onClick={resetSettings}>
              <RotateCcw className="size-3.5" />
              恢复默认
            </Button>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

function SliderRow({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div>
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
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        <span className="block text-[11px] text-muted-foreground">{desc}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}
