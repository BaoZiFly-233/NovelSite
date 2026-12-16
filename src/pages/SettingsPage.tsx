import { Bell, BookOpen, Monitor, Moon, Palette, PanelsTopLeft, Sun, User } from 'lucide-react'
import { SiteDisplayPanel } from './SiteDisplayPanel'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { ImageUpload } from '@/components/common/ImageUpload'
import { NotificationPrefsPanel } from '@/components/notification/NotificationPrefsPanel'
import { Button } from '@/components/ui/button'
import { ColorThemePicker } from '@/components/ui/color-theme-picker'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useMediaQuery } from '@/hooks/use-media-query'
import { FontSizeControl } from '@/components/reader/FontSizeControl'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PanelSelect } from '@/components/ui/panel-select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { apiUpdateProfile, getApiToken } from '@/lib/api'
import { nameError } from '../../shared/contracts/account-rules.ts'
import { AccountSecurity } from './AccountSecurity'
import { TiebaVerification } from './TiebaVerification'
import { findFont, loadReaderFont, READER_FONTS } from '@/lib/fonts'
import './settings.css'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { MaterialSegmentedButton } from '@/components/ui/material-segmented-button'
import { useReaderService } from '@/services/reader.service'
import { PaperPicker } from '@/components/reader/PaperPicker'
import { type MotionPreference, type SettingsTab, type ThemeMode, useUIStore } from '@/services/ui.service'
import { useCurrentUser, useUserService } from '@/services/user.service'
import type { User as AccountUser } from '@/types'

const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: '浅色', icon: Sun },
  { id: 'dark', label: '深色', icon: Moon },
  { id: 'system', label: '跟随系统', icon: Monitor },
]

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
  const wide = useMediaQuery('(min-width: 48rem)')
  const [selectedTab, setSelectedTab] = useState<string | undefined>(initialTab)
  const requestedTab = useUIStore(state => state.settingsTab)
  useEffect(() => {
    if (initialTab || !requestedTab) return
    document.getElementById('settings-heading')?.focus()
  }, [initialTab, requestedTab])
  const [previewSize, setPreviewSize] = useState<number | null>(null)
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
  const preferredTab = initialTab ? selectedTab : requestedTab ?? selectedTab
  const available = sections.filter(({ value }) => value === 'display' ? me?.role === 'admin' : me || value === 'appearance' || value === 'reading')
  const activeTab = available.find(section => section.value === preferredTab)?.value ?? (me ? 'profile' : 'appearance')
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const colorTheme = useUIStore(state => state.colorTheme)
  const setColorTheme = useUIStore(state => state.setColorTheme)
  const motion = useUIStore((s) => s.motion)
  const setMotion = useUIStore((s) => s.setMotion)
  const settings = useReaderService((s) => s.settings)
  const setSetting = useReaderService((s) => s.setSetting)
  const [name, setName] = useState(me?.name ?? '')
  const [bio, setBio] = useState(me?.bio ?? '')
  const [location, setLocation] = useState(me?.location ?? '')
  const [avatarUrl, setAvatarUrl] = useState(me?.avatarUrl ?? '')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (activeTab === 'reading') void loadReaderFont(settings.fontId).catch(() => toast.error('字体暂时无法加载，已使用系统字体'))
  }, [activeTab, settings.fontId])

  const saveProfile = async () => {
    if (!me || saving) return
    const session = getApiToken()
    const invalid = name !== me.name && nameError(name)
    if (invalid) {
      toast.error(invalid)
      document.getElementById('s-name')?.focus()
      return
    }
    setSaving(true)
    const patch = {
      name: name.trim(),
      bio: bio.trim(),
      location: location.trim(),
      avatarUrl: avatarUrl || undefined,
    }
    try {
      const updated = await apiUpdateProfile(patch)
      if (session !== getApiToken()) return
      if (updated?.id !== me.id) throw new Error('未收到账号资料更新确认')
      useUserService.getState().upsertApiUser(updated)
      toast.success('资料已保存')
    } catch (err) {
      if (session !== getApiToken()) return
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      if (session === getApiToken()) setSaving(false)
    }
  }

  return (
    <div className={initialTab ? 'settings-dialog h-full' : 'settings-page mx-auto max-w-[1000px] px-3 py-5 sm:px-6'}>
      <Tabs className="settings-layout" orientation={wide ? 'vertical' : 'horizontal'} value={activeTab} onValueChange={(value) => {
        setSelectedTab(value)
        if (!initialTab) useUIStore.getState().setSettingsTab(null)
      }}>
        <div className="settings-sidebar">
          {initialTab ? <h2>设置</h2> : <h1 id="settings-heading" tabIndex={-1}>设置</h1>}
          <TabsList aria-label="设置分类" className="settings-sections" activateOnFocus>
            {available.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value}><Icon aria-hidden />{label}</TabsTrigger>
            ))}
          </TabsList>
        </div>
        <ScrollArea key={activeTab} className="min-w-0" viewportClassName="settings-body" overscrollContain>
          <h2 className="mb-5 text-lg font-semibold md:pe-8 md:text-xl">{sections.find(section => section.value === activeTab)?.title}</h2>
        {me && (
          <TabsContent value="profile">
              <div className="grid gap-6 md:grid-cols-[148px_minmax(0,1fr)]">
                <div className="md:border-e md:border-border/60 md:pe-6">
                  <ImageUpload value={avatarUrl} onChange={setAvatarUrl} shape="avatar" label="头像" hint="不上传时使用默认头像" />
                </div>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="s-name">昵称</Label>
                    <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" placeholder="2–40 个字符，可重名" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-bio">签名</Label>
                    <Textarea id="s-bio" value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={80} placeholder="一句话介绍自己" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="s-loc">所在地</Label>
                    <Input id="s-loc" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={16} />
                  </div>
                  <Button disabled={saving} onClick={saveProfile}>{saving ? '正在保存…' : '保存资料'}</Button>
                </div>
              </div>
            <AccountSecurity key={me.id} user={me} />
            <TiebaVerification key={'tieba-' + me.id} />
          </TabsContent>
        )}

        {me && <TabsContent value="notify" className="grid gap-4">
          <NotificationPrefsPanel />
        </TabsContent>}

        {activeTab === 'display' && me?.role === 'admin' && <TabsContent value="display"><SiteDisplayPanel /></TabsContent>}
        <TabsContent value="reading">
          <div className="space-y-5">
            <p className="paper-sample rounded-2xl px-5 py-4 leading-relaxed" style={{ fontFamily: findFont(settings.fontId).family, fontSize: previewSize ?? settings.fontSize }}>
              海风翻过窗边的书页，夹在故事里的那封信，终于落进了她的手心。
            </p>
            <div className="space-y-1.5">
              <Label>默认字体</Label>
              <PanelSelect label="默认字体" value={settings.fontId} onChange={value => setSetting('fontId', value)}
                items={READER_FONTS.map(font => ({ value: font.id, label: `${font.name} · ${font.desc}` }))} />
            </div>

            <div>
              <div className="mb-2 flex justify-between text-sm">
                <span>默认字号</span>
                <span className="text-muted-foreground tabular-nums">{previewSize ?? settings.fontSize}px</span>
              </div>
              <FontSizeControl onPreview={setPreviewSize} />
            </div>

            <PaperPicker />

            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm">段尾显示评论数</span>
              <Switch checked={settings.showParaCount} onCheckedChange={(v) => setSetting('showParaCount', v)} />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm">弹幕</span>
              <Switch checked={settings.danmaku} onCheckedChange={(v) => setSetting('danmaku', v)} />
            </label>
          </div>
        </TabsContent>

        <TabsContent value="appearance" className="space-y-5">
          <div className="breeze-setting">
            <div aria-hidden className="coast-preview" style={{ opacity: (previewBackdrop ?? backdrop) / 100 }} />
            <div className="relative mb-3 flex items-center justify-between gap-2"><strong>春日海岸</strong><span className="text-sm tabular-nums">背景浓度 {previewBackdrop ?? backdrop}%</span></div>
            <Slider value={backdrop} label="背景浓度" onPreview={setPreviewBackdrop} onValueChange={setBackdrop} step={5} />
          </div>
          <div className="settings-motion flex items-center justify-between gap-3">
            <span className="grid gap-1" id="settings-motion-label"><strong>界面动效</strong><span className="text-xs text-muted-foreground">页面切换、翻章与控件动画</span></span>
            <MaterialSegmentedButton
              aria-label="界面动效"
              className="breeze-m3 settings-motion-group"
              value={motion}
              options={[
                { value: 'system', label: '跟随系统' },
                { value: 'full', label: '完整动效' },
                { value: 'off', label: '关闭动效' },
              ]}
              onChange={(_, value) => setMotion(value as MotionPreference)}
            />
          </div>
          <div className="border-t pt-4">
            <h3 className="font-bold">站点主题</h3>
            <SegmentedControl size="lg" className="expressive-group mt-3 w-full" role="group" aria-label="明暗模式">
              {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
                <SegmentedControlItem key={id} aria-pressed={theme === id} data-checked={theme === id ? '' : undefined}
                  onClick={() => setTheme(id)} className="theme-choice h-12 flex-1 px-1 text-sm max-sm:h-16 max-sm:flex-col sm:h-11">
                  <Icon aria-hidden />{label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            <h4 className="mb-2 mt-5 text-sm font-semibold">主题色</h4>
            <ColorThemePicker value={colorTheme} onValueChange={setColorTheme} />
          </div>
        </TabsContent>

        </ScrollArea>
      </Tabs>
    </div>
  )
}
