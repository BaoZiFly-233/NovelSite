import { Bell, BookOpen, Monitor, Moon, Palette, Sun, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { EmptyState } from '@/components/common/EmptyState'
import { ImageUpload } from '@/components/common/ImageUpload'
import { NotificationPrefsPanel } from '@/components/notification/NotificationPrefsPanel'
import { Button } from '@/components/ui/button'
import { Frame, FramePanel } from '@/components/ui/frame'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { apiUpdateProfile } from '@/lib/api'
import { nameError } from '@/lib/account-rules'
import { AccountSecurity } from './AccountSecurity'
import { TiebaVerification } from './TiebaVerification'
import { READER_FONTS } from '@/lib/fonts'
import { cn } from '@/lib/utils'
import { READER_THEMES, useReaderService } from '@/services/reader.service'
import { type MotionPreference, type ThemeMode, useUIStore } from '@/services/ui.service'
import { useCurrentUser, useUserService } from '@/services/user.service'

const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: '浅色', icon: Sun },
  { id: 'dark', label: '深色', icon: Moon },
  { id: 'system', label: '跟随系统', icon: Monitor },
]

export default function SettingsPage() {
  const me = useCurrentUser()
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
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
    setName(me?.name ?? '')
    setBio(me?.bio ?? '')
    setLocation(me?.location ?? '')
    setAvatarUrl(me?.avatarUrl ?? '')
  }, [me?.id, me?.name, me?.bio, me?.location, me?.avatarUrl])

  const saveProfile = async () => {
    if (!me || saving) return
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
      if (updated?.id !== me.id) throw new Error('未收到账号资料更新确认')
      useUserService.getState().upsertApiUser(updated)
      toast.success('资料已保存')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1000px] px-4 pt-6 sm:px-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold sm:text-3xl">设置</h1>
        <p className="mt-1 text-sm text-muted-foreground">账号资料、通知、阅读偏好与外观</p>
      </header>

      <Tabs defaultValue="profile">
        <TabsList variant="line" className="h-9 w-full justify-start overflow-x-auto">
          <TabsTrigger value="profile" className="gap-1.5">
            <User className="size-3.5" />
            资料
          </TabsTrigger>
          <TabsTrigger value="notify" className="gap-1.5">
            <Bell className="size-3.5" />
            通知
          </TabsTrigger>
          <TabsTrigger value="reading" className="gap-1.5">
            <BookOpen className="size-3.5" />
            阅读
          </TabsTrigger>
          <TabsTrigger value="appearance" className="gap-1.5">
            <Palette className="size-3.5" />
            外观
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-5">
          {me ? (
            <>
            <Frame className="max-w-3xl">
              <FramePanel className="grid gap-6 md:grid-cols-[180px_minmax(0,1fr)]">
                <div className="md:border-e md:border-border/60 md:pe-6">
                  <ImageUpload value={avatarUrl} onChange={setAvatarUrl} shape="avatar" label="头像" hint="不上传时使用默认头像" />
                </div>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="s-name">昵称</Label>
                    <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" placeholder="2–24 个字符" />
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
              </FramePanel>
            </Frame>
            <AccountSecurity key={me.id} user={me} />
            <TiebaVerification key={'tieba-' + me.id} />
            </>
          ) : (
            <EmptyState icon="inbox" title="请先登录" />
          )}
        </TabsContent>

        <TabsContent value="notify" className="mt-5 grid gap-4 sm:grid-cols-2">
          <NotificationPrefsPanel />
        </TabsContent>

        <TabsContent value="reading" className="mt-5">
          <div className="max-w-lg space-y-5 rounded-lg border border-border/70 bg-card p-5">
            <div className="space-y-1.5">
              <Label>默认字体</Label>
              <Select value={settings.fontId} onValueChange={(v) => setSetting('fontId', v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {READER_FONTS.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name} · {f.desc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <div className="mb-2 flex justify-between text-sm">
                <span>默认字号</span>
                <span className="text-muted-foreground tabular-nums">{settings.fontSize}px</span>
              </div>
              <Slider value={[settings.fontSize]} min={14} max={28} step={1} onValueChange={([v]) => setSetting('fontSize', v ?? 18)} />
            </div>

            <div>
              <Label>阅读主题</Label>
              <div className="mt-2 grid grid-cols-6 gap-2">
                {READER_THEMES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSetting('theme', t.id)}
                    style={{ backgroundColor: t.bg, color: t.fg }}
                    className={cn(
                      'flex aspect-square items-center justify-center rounded-full border text-sm',
                      settings.theme === t.id ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : 'border-border',
                    )}
                    aria-label={t.name}
                  >
                    文
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm">段落内显示热评</span>
              <Switch checked={settings.showInlineHot} onCheckedChange={(v) => setSetting('showInlineHot', v)} />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm">段落旁显示评论数</span>
              <Switch checked={settings.showParaCount} onCheckedChange={(v) => setSetting('showParaCount', v)} />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-sm">弹幕</span>
              <Switch checked={settings.danmaku} onCheckedChange={(v) => setSetting('danmaku', v)} />
            </label>
          </div>
        </TabsContent>

        <TabsContent value="appearance" className="mt-5 space-y-5">
          <div className="max-w-lg">
            <h3 id="motion-label" className="mb-3 text-base font-bold">界面动效</h3>
            <Tabs value={motion} onValueChange={(value) => setMotion(value as MotionPreference)}>
              <TabsList aria-labelledby="motion-label" className="grid w-full grid-cols-4">
                <TabsTrigger value="system">跟随系统</TabsTrigger>
                <TabsTrigger value="full">完整</TabsTrigger>
                <TabsTrigger value="light">轻柔</TabsTrigger>
                <TabsTrigger value="off">关闭</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div className="max-w-lg rounded-lg border border-border/70 bg-card p-5">
            <h3 className="text-base font-bold">站点主题</h3>
            <p className="mt-1 text-xs text-muted-foreground">阅读页的配色在阅读设置里单独调整</p>
            <div className="mt-4 grid grid-cols-3 gap-3">
              {THEME_OPTIONS.map((o) => (
                <button
                  key={o.id}
                  onClick={() => setTheme(o.id)}
                  className={cn(
                    'flex flex-col items-center gap-2 rounded-lg border p-4 text-sm transition-colors',
                    theme === o.id ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:bg-muted',
                  )}
                >
                  <o.icon className="size-5" />
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </TabsContent>

      </Tabs>
    </div>
  )
}
