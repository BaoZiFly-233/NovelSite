import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useNotificationService } from '@/services/notification.service'
import type { NotificationPrefs } from '@/types'

const PREF_KEYS: { key: keyof NotificationPrefs; label: string; desc: string }[] = [
  { key: 'comment', label: '评论与回复', desc: '有人回复你的段评、章评、动态' },
  { key: 'like', label: '点赞', desc: '有人赞了你的内容' },
  { key: 'follow', label: '关注', desc: '有人关注或回关了你' },
  { key: 'update', label: '作品更新', desc: '书架里的作品更新了章节' },
  { key: 'mention', label: '提及', desc: '有人在书单或动态里提到你' },
  { key: 'level', label: '等级', desc: '升级与任务提醒' },
  { key: 'system', label: '系统公告', desc: '站内活动、征稿、维护通知' },
]

/** 通知偏好设置（通知中心与设置页共用） */
export function NotificationPrefsPanel() {
  const prefs = useNotificationService((s) => s.prefs)
  const setPref = useNotificationService((s) => s.setPref)

  return (
    <>
      <div className="rounded-lg border border-border/70 bg-card p-4">
        <h3 className="text-base font-bold">通知类型</h3>
        <div className="mt-3 space-y-3">
          {PREF_KEYS.map((p) => (
            <label key={p.key} className="flex cursor-pointer items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block text-sm">{p.label}</span>
                <span className="block text-[11px] text-muted-foreground">{p.desc}</span>
              </span>
              <Switch checked={prefs[p.key] as boolean} onCheckedChange={(v) => setPref(p.key, v)} />
            </label>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border/70 bg-card p-4">
        <h3 className="text-base font-bold">免打扰</h3>
        <label className="mt-3 flex cursor-pointer items-center justify-between gap-3">
          <span className="text-sm">开启免打扰时段</span>
          <Switch checked={prefs.quiet} onCheckedChange={(v) => setPref('quiet', v)} />
        </label>
        <div className={cn('mt-3 flex items-center gap-2', !prefs.quiet && 'opacity-50')}>
          <Input
            type="time"
            value={prefs.quietStart}
            onChange={(e) => setPref('quietStart', e.target.value)}
            disabled={!prefs.quiet}
            className="h-8 text-xs"
          />
          <span className="text-xs text-muted-foreground">至</span>
          <Input type="time" value={prefs.quietEnd} onChange={(e) => setPref('quietEnd', e.target.value)} disabled={!prefs.quiet} className="h-8 text-xs" />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">免打扰期间仍会收到通知，但不会弹出提示</p>
      </div>
    </>
  )
}
