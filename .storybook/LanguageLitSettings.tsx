import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import {
  Button, IconButton, Material3Provider, NavigationDrawer, SegmentedButtonGroup, Slider, Switch, Tabs,
} from '@language-lit/material3-expressive'
import {
  BookOpen, Check, MessageCircle, Minus, Monitor, Moon, Palette, Plus, RotateCcw, Settings2, Sun, Waves, X,
} from 'lucide-react'

import { ColorThemePicker } from '@/components/ui/color-theme-picker'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useMediaQuery } from '@/hooks/use-media-query'
import { defaultColorTheme, type ColorTheme } from '@/lib/color-themes'
import { findFont, loadReaderFont } from '@/lib/fonts'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens, standardEase } from '@/motion/tokens'
import { useLabTheme } from './use-lab-theme'
import '@/index.css'
import '@language-lit/material3-expressive/styles.css'
import '@/pages/settings.css'
import './language-lit.css'

const sections = [
  { value: 'appearance', label: '外观', icon: <Palette size={21} /> },
  { value: 'reading', label: '阅读', icon: <BookOpen size={21} /> },
]
const modes = [
  { value: 'light', label: '浅色', icon: <Sun size={18} /> },
  { value: 'dark', label: '深色', icon: <Moon size={18} /> },
  { value: 'system', label: '自动', icon: <Monitor size={18} /> },
]
const fonts = ['kai', 'sans'].map(value => ({ value, label: findFont(value).name }))
const defaults = {
  theme: 'system', color: defaultColorTheme as ColorTheme, motion: true, backdrop: 85,
  font: 'kai', size: 18, line: 1.9, indent: true, counts: true,
}

type Preferences = typeof defaults
interface ControlsProps {
  value: Preferences
  change: (patch: Partial<Preferences>) => void
}

function Range(props: ComponentProps<typeof Slider>) {
  // Slider focuses its range on pointerdown. The following native mousedown on
  // the decorative track would otherwise move focus back to the document.
  return <div className="lit-range" onMouseDown={event => {
    if (event.button === 0 && !props.disabled) event.preventDefault()
  }}>
    <Slider {...props} />
  </div>
}

function Toggle({ title, hint, checked, disabled, onChange }: {
  title: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}) {
  const id = useId()
  return <label className="lit-toggle">
    <span>{title}{hint && <small id={id}>{hint}</small>}</span>
    <Switch aria-label={title} aria-describedby={hint ? id : undefined} disabled={disabled}
      checked={checked} onCheckedChange={onChange} />
  </label>
}

function Appearance({ value, change, reduced }: ControlsProps & { reduced: boolean }) {
  return <>
    <div className="lit-banner">
      <div className="lit-coast" aria-hidden style={{ opacity: value.backdrop / 100 }} />
      <div className="lit-caption"><strong>春日海岸</strong><output>背景浓度 {value.backdrop}%</output></div>
      <Range aria-label="背景浓度" aria-valuetext={value.backdrop + '%'} value={value.backdrop} min={0} max={100}
        steps={19} onValueChange={backdrop => change({ backdrop })} />
    </div>
    <div className="lit-setting">
      <h3>明暗模式</h3>
      <SegmentedButtonGroup aria-label="明暗模式" segments={modes} value={value.theme}
        onValueChange={theme => change({ theme })} />
    </div>
    <div className="lit-setting">
      <h3>主题色</h3>
      <ColorThemePicker value={value.color} onValueChange={color => change({ color })} />
    </div>
    <div className="lit-group">
      <Toggle title="界面动效" hint={reduced ? '系统已开启减少动态效果' : '控制面板切换与控件动画'}
        checked={value.motion && !reduced} disabled={reduced} onChange={motion => change({ motion })} />
    </div>
  </>
}

function Reading({ value, change, dark }: ControlsProps & { dark: boolean }) {
  return <>
    <div className="lit-excerpt paper-sample" role="region" aria-label="试读" data-paper={dark ? 'night' : 'white'} style={{
      fontFamily: findFont(value.font).family, fontSize: value.size, lineHeight: value.line,
      textIndent: value.indent ? '2em' : 0,
    }}>
      海风翻过窗边的书页，夹在故事里的那封信，终于落进了她的手心。
      {value.counts && <span className="lit-count" aria-label="3 条段评"><MessageCircle size={14} />3</span>}
    </div>
    <div className="lit-setting">
      <h3>正文字体</h3>
      <SegmentedButtonGroup aria-label="正文字体" value={value.font} segments={fonts} onValueChange={font => change({ font })} />
    </div>
    <div className="lit-adjust">
      <div className="lit-caption"><h3>字号</h3><output>{value.size} px</output></div>
      <div className="lit-font-size">
        <IconButton aria-label="减小字号" variant="tonal" disabled={value.size <= 14}
          onClick={() => change({ size: value.size - 1 })}><Minus /></IconButton>
        <Range aria-label="字号" aria-valuetext={value.size + ' 像素'} value={value.size} min={14} max={28} steps={13}
          onValueChange={size => change({ size })} />
        <IconButton aria-label="增大字号" variant="tonal" disabled={value.size >= 28}
          onClick={() => change({ size: value.size + 1 })}><Plus /></IconButton>
      </div>
      <div className="lit-caption"><h3>行距</h3><output>{value.line.toFixed(1)} 倍</output></div>
      <Range aria-label="行距" aria-valuetext={value.line.toFixed(1) + ' 倍'} value={value.line} min={1.5} max={2.4}
        steps={8} onValueChange={line => change({ line })} />
    </div>
    <div className="lit-group">
      <Toggle title="首行缩进" checked={value.indent} onChange={indent => change({ indent })} />
      <Toggle title="段尾显示评论数" checked={value.counts} onChange={counts => change({ counts })} />
    </div>
  </>
}

export function LanguageLitSettings() {
  const [value, setValue] = useState(defaults)
  const [section, setSection] = useState('appearance')
  const change = (patch: Partial<Preferences>) => setValue(previous => ({ ...previous, ...patch }))
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const dark = value.theme === 'system' ? systemDark : value.theme === 'dark'
  const reduced = useLabTheme(dark, value.motion, value.color)
  const compact = useMediaQuery('(max-width: 719px)')
  const reading = section === 'reading'
  useEffect(() => {
    if (reading) void loadReaderFont(value.font)
  }, [reading, value.font])
  const previousSection = useRef(section)
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const changed = previousSection.current !== section
    previousSection.current = section
    const panel = body.current
    if (!changed || !panel || reduced || !value.motion) return
    animateOwned(panel, 'settings', [
      { opacity: .4, transform: 'translateX(' + (section === 'reading' ? 12 : -12) + 'px)' },
      { opacity: 1, transform: 'none' },
    ], { duration: motionTokens.duration.enter * 1000, easing: standardEase })
    return () => stopMotion(panel, 'settings')
  }, [section, reduced, value.motion])
  const content = <div className="lit-content" key={section} ref={body} data-section={section}>
    {reading ? <Reading value={value} change={change} dark={dark} />
      : <Appearance value={value} change={change} reduced={reduced} />}
  </div>
  const nav = { 'aria-label': '设置分类', value: section, onValueChange: setSection }
  return <main className="lit-stage">
    <div className="lit-coast" aria-hidden style={{ opacity: value.backdrop / 100 }} />
    <Dialog defaultOpen>
      <div className="lit-start">
        <strong><Waves /> 海风团</strong>
        <DialogTrigger className="lit-launch"><Settings2 size={19} />打开设置</DialogTrigger>
        <a href="?id=motion-lab--compare&viewMode=story">返回组件对比</a>
      </div>
      <DialogContent className="lit-window" bottomStickOnMobile showCloseButton={false}>
        <Material3Provider className="lit-panel" colorMode={dark ? 'dark' : 'light'}>
          <header>
            <DialogTitle>设置</DialogTitle>
            {compact ? <span>仅供预览</span> : <h2>{reading ? '阅读偏好' : '外观与动效'}</h2>}
            <DialogClose asChild><IconButton aria-label="关闭设置"><X /></IconButton></DialogClose>
          </header>
          {compact
            ? <Tabs {...nav} items={sections.map(({ value, label }) => ({ value, label, panel: section === value ? content : undefined }))} />
            : <div className="lit-columns">
                <NavigationDrawer {...nav} variant="permanent" items={sections} />
                {content}
              </div>}
          <footer>
            <Button variant="text" leadingIcon={<RotateCcw size={16} />} onClick={() => setValue(defaults)}>恢复默认</Button>
            <DialogDescription>仅供预览，不影响站点设置</DialogDescription>
            <DialogClose asChild><Button leadingIcon={<Check size={18} />}>完成</Button></DialogClose>
          </footer>
        </Material3Provider>
      </DialogContent>
    </Dialog>
  </main>
}
