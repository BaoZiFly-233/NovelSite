import { IconButton, NavigationDrawer, SegmentedButtonGroup, Tabs } from '@/components/ui/material-navigation'
import { Bell, BookOpen, Check, Monitor, Moon, Palette, PanelsTopLeft, RotateCcw, Sun, User, X } from 'lucide-react'
import { lazy, Suspense, useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { canWork } from '../../shared/contracts/staff'
import { ColorThemePicker } from '@/components/ui/color-theme-picker'
import { DialogClose, DialogTitle } from '@/components/ui/dialog'
import { MaterialButton } from '@/components/ui/material-button'
import { FontSizeControl } from '@/components/reader/FontSizeControl'
import { PaperPicker } from '@/components/reader/PaperPicker'
import { PanelSelect } from '@/components/ui/panel-select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useReaderPaper } from '@/hooks/use-reader-paper'
import { defaultColorTheme } from '@/lib/color-themes'
import { findFont, loadReaderFont, READER_FONTS } from '@/lib/fonts'
import { useMotionMode } from '@/lib/route-motion'
import { animateOwned, stopMotion } from '@/motion/session'
import { motionTokens, standardEase } from '@/motion/tokens'
import { DEFAULT_SETTINGS, useReaderService } from '@/services/reader.service'
import { type SettingsTab, useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import type { User as AccountUser } from '@/types'
import './settings.css'

const ProfileSettings = lazy(() => import('./ProfileSettings'))
const SiteDisplayPanel = lazy(() => import('./SiteDisplayPanel').then(module => ({ default: module.SiteDisplayPanel })))
const NotificationPrefsPanel = lazy(() => import('@/components/notification/NotificationPrefsPanel').then(module => ({ default: module.NotificationPrefsPanel })))

const modes = [
  { value: 'light', label: '浅色', icon: <Sun size={18} /> },
  { value: 'dark', label: '深色', icon: <Moon size={18} /> },
  { value: 'system', label: '跟随系统', icon: <Monitor size={18} /> },
]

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

function Appearance() {
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const colorTheme = useUIStore(state => state.colorTheme)
  const setColorTheme = useUIStore(state => state.setColorTheme)
  const motion = useUIStore((s) => s.motion)
  const setMotion = useUIStore((s) => s.setMotion)
  const [previewBackdrop, setPreviewBackdrop] = useState<number | null>(null)
  const backdrop = useUIStore(state => state.backdrop)
  useEffect(() => {
    if (previewBackdrop === null) return
    const coast = document.querySelector<HTMLElement>('.breeze-coast')
    if (!coast) return
    coast.style.opacity = String(previewBackdrop / 100)
    return () => { coast.style.opacity = String(useUIStore.getState().backdrop / 100) }
  }, [previewBackdrop])
  const setBackdrop = useUIStore(state => state.setBackdrop)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  return <>
    <div className="lit-banner">
      <div className="lit-coast" aria-hidden style={{ opacity: (previewBackdrop ?? backdrop) / 100 }} />
      <div className="lit-caption"><strong>春日海岸</strong><output>背景浓度 {previewBackdrop ?? backdrop}%</output></div>
      <Slider value={backdrop} label="背景浓度" onPreview={setPreviewBackdrop} onValueChange={setBackdrop} step={5} />
    </div>
    <div className="lit-setting">
      <h3>站点主题</h3>
      <SegmentedButtonGroup aria-label="明暗模式" segments={modes} value={theme}
        onValueChange={next => { if (next === 'dark' || next === 'light' || next === 'system') setTheme(next) }} />
    </div>
    <div className="lit-setting">
      <h3>主题色</h3>
      <ColorThemePicker value={colorTheme} onValueChange={setColorTheme} />
    </div>
    <div className="lit-group settings-motion">
      <Toggle title="界面动效" hint={reduced ? '系统已开启减少动态效果' : '页面切换、翻章与控件动画'}
        checked={motion !== 'off' && !reduced} disabled={reduced} onChange={enabled => setMotion(enabled ? 'system' : 'off')} />
    </div>
  </>
}

function Reading() {
  const settings = useReaderService(state => state.settings)
  const custom = useReaderService(state => state.customFonts)
  const setSetting = useReaderService(state => state.setSetting)
  const paper = useReaderPaper()
  const [previewSize, setPreviewSize] = useState<number | null>(null)
  const [previewLine, setPreviewLine] = useState<number | null>(null)
  const fontSize = previewSize ?? settings.fontSize
  const lineHeight = previewLine ?? settings.lineHeight
  useEffect(() => {
    void loadReaderFont(settings.fontId).catch(() => toast.error('字体暂时无法加载，已使用系统字体'))
  }, [settings.fontId])
  return <>
    <p className="lit-excerpt paper-sample" role="region" aria-label="试读" data-paper={paper} style={{
      fontFamily: findFont(settings.fontId, custom).family, fontSize, lineHeight,
      textIndent: settings.firstLineIndent ? '2em' : 0,
    }}>
      海风翻过窗边的书页，夹在故事里的那封信，终于落进了她的手心。
    </p>
    <div className="lit-setting">
      <h3>默认字体</h3>
      <PanelSelect label="默认字体" value={settings.fontId} onChange={value => setSetting('fontId', value)}
        items={[...READER_FONTS, ...custom].map(font => ({ value: font.id, label: font.name + ' · ' + font.desc }))} />
    </div>
    <div className="lit-adjust">
      <div className="lit-caption"><h3>字号</h3><output>{fontSize} px</output></div>
      <FontSizeControl onPreview={setPreviewSize} />
      <div className="lit-caption"><h3>行距</h3><output>{lineHeight.toFixed(1)} 倍</output></div>
      <Slider label="行距" value={settings.lineHeight} min={1.5} max={2.4} step={0.1}
        onPreview={setPreviewLine} onValueChange={line => setSetting('lineHeight', line)} />
    </div>
    <div className="lit-group">
      <Toggle title="首行缩进" checked={settings.firstLineIndent} onChange={next => setSetting('firstLineIndent', next)} />
      <Toggle title="段尾显示评论数" checked={settings.showParaCount} onChange={next => setSetting('showParaCount', next)} />
      <Toggle title="弹幕" checked={settings.danmaku} onChange={next => setSetting('danmaku', next)} />
    </div>
    <PaperPicker />
  </>
}

function resetSection(tab: SettingsTab) {
  if (tab === 'appearance') {
    useUIStore.setState({ theme: 'light', colorTheme: defaultColorTheme, motion: 'system', backdrop: 85 })
  } else if (tab === 'reading') {
    const { fontId, fontSize, lineHeight, dayPaper, nightPaper, showParaCount, firstLineIndent, danmaku } = DEFAULT_SETTINGS
    useReaderService.setState(state => ({ settings: {
      ...state.settings, fontId, fontSize, lineHeight, dayPaper, nightPaper, showParaCount, firstLineIndent, danmaku,
    } }))
  }
}

const sections = [
  { value: 'appearance', label: '外观', title: '外观与动效', icon: Palette },
  { value: 'reading', label: '阅读', title: '阅读偏好', icon: BookOpen },
  { value: 'profile', label: '资料', title: '个人资料与账号', icon: User },
  { value: 'notify', label: '通知', title: '通知偏好', icon: Bell },
  { value: 'display', label: '站点展示', title: '站点展示', icon: PanelsTopLeft },
] as const

export default function SettingsPage({ initialTab }: { initialTab?: SettingsTab }) {
  const me = useCurrentUser()
  return <SettingsPanel key={me?.id ?? 'guest'} initialTab={initialTab} me={me} />
}

function SettingsPanel({ initialTab, me }: { initialTab?: SettingsTab; me: AccountUser | null }) {
  const [selectedTab, setSelectedTab] = useState<string | undefined>(initialTab)
  const requestedTab = useUIStore(state => state.settingsTab)
  useEffect(() => {
    if (initialTab || !requestedTab) return
    document.getElementById('settings-heading')?.focus()
  }, [initialTab, requestedTab])
  const compact = useMediaQuery('(max-width: 719px)')
  const [draft, setDraft] = useState<Pick<AccountUser, 'name' | 'bio' | 'location' | 'avatarUrl'>>({
    name: me?.name ?? '', bio: me?.bio ?? '', location: me?.location ?? '', avatarUrl: me?.avatarUrl ?? '',
  })
  const preferredTab = initialTab ? selectedTab : requestedTab ?? selectedTab
  const available = sections.filter(({ value }) => value === 'display' ? canWork(me, 'operations') : me || value === 'appearance' || value === 'reading')
  const activeTab = available.find(section => section.value === preferredTab)?.value ?? (me ? 'profile' : 'appearance')
  const deferredTab = useDeferredValue(activeTab)
  const shownTab = available.some(item => item.value === deferredTab) ? deferredTab : activeTab
  const activeIndex = available.findIndex(item => item.value === shownTab)
  const current = available[activeIndex]
  const previous = useRef(activeIndex)
  const body = useRef<HTMLDivElement>(null)
  const motion = useMotionMode()
  useLayoutEffect(() => {
    const direction = Math.sign(activeIndex - previous.current)
    previous.current = activeIndex
    const panel = body.current
    if (!panel || !direction || motion === 'off') return
    animateOwned(panel, 'settings', [
      { opacity: .4, transform: 'translateX(' + direction * 12 + 'px)' },
      { opacity: 1, transform: 'none' },
    ], { duration: motionTokens.duration.enter * 1000, easing: standardEase })
    return () => stopMotion(panel, 'settings')
  }, [activeIndex, motion])
  const nav = {
    'aria-label': '设置分类', value: activeTab, onValueChange: (value: string) => {
      setSelectedTab(value)
      if (!initialTab) useUIStore.getState().setSettingsTab(null)
    },
  }
  const content = <Suspense fallback={<p data-loading-placeholder="" role="status">正在打开{current.title}…</p>}>
    <div className="lit-content settings-body" key={shownTab} ref={body} data-section={shownTab}
      data-refreshing={activeTab !== shownTab || undefined} aria-busy={activeTab !== shownTab}>
      {shownTab === 'appearance' && <Appearance />}
      {shownTab === 'reading' && <Reading />}
      {shownTab === 'profile' && me && <ProfileSettings me={me} draft={draft} onChange={setDraft} />}
      {shownTab === 'notify' && me && <NotificationPrefsPanel />}
      {shownTab === 'display' && canWork(me, 'operations') && <SiteDisplayPanel />}
    </div>
  </Suspense>
  const preference = shownTab === 'appearance' || shownTab === 'reading'
  return <div className={initialTab ? 'settings-dialog h-full' : 'settings-page mx-auto max-w-[1000px] px-3 py-5 sm:px-6'}>
    <div className="lit-panel settings-layout">
      <header>
        {initialTab ? <DialogTitle>设置</DialogTitle> : <h1 id="settings-heading" tabIndex={-1}>设置</h1>}
        <h2 className={compact ? 'sr-only' : undefined}>{current.title}</h2>
        {initialTab && <DialogClose asChild><IconButton aria-label="关闭设置"><X /></IconButton></DialogClose>}
      </header>
      {compact ? <Tabs {...nav} scrollable={available.length > 3} items={available.map(({ value, label }) => ({
        value, label, panel: activeTab === value ? content : undefined,
      }))} /> : <div className="lit-columns">
        <NavigationDrawer {...nav} variant="permanent" items={available.map(({ value, label, icon: Icon }) => ({
          value, label, icon: <Icon size={21} aria-hidden />,
        }))} />
        {content}
      </div>}
      <footer>
        {preference && <MaterialButton variant="text" leadingIcon={<RotateCcw size={16} />} onClick={() => resetSection(shownTab)}>恢复默认</MaterialButton>}
        <p>{preference ? '偏好自动保存在此设备' : current.title}</p>
        {initialTab && <DialogClose asChild><MaterialButton leadingIcon={<Check size={18} />}>完成</MaterialButton></DialogClose>}
      </footer>
    </div>
  </div>
}
