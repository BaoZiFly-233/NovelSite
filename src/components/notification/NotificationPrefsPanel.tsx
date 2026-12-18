import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useNotificationService } from '@/services/notification.service'
import type { NotificationPrefs } from '@/types'
import { retentionDays } from '../../../shared/contracts/notifications'

const PREF_KEYS: { key: keyof NotificationPrefs; label: string; desc: string }[] = [
  { key: 'comment', label: '评论与回复', desc: '有人回复你的段评、章评、动态' },
  { key: 'like', label: '点赞', desc: '有人赞了你的内容' },
  { key: 'follow', label: '关注', desc: '有人关注或回关了你' },
  { key: 'update', label: '作品更新', desc: '书架里的作品更新了章节' },
  { key: 'mention', label: '提及', desc: '有人在书单或动态里提到你' },
  { key: 'system', label: '系统公告', desc: '站内活动、征稿、维护通知' },
  { key: 'review', label: '审核', desc: '投稿审核进度及退修意见' },
  { key: 'creation', label: '创作', desc: '存稿与发布计划提醒' },
  { key: 'support', label: '客服', desc: '反馈更新、工单分配' },
  { key: 'management', label: '账号管理', desc: '站务和账号处理结果' },
  { key: 'level', label: '等级', desc: '阅读成长与升级' },
]

/** 通知偏好设置（通知中心与设置页共用） */
export function NotificationPrefsPanel() {
  const prefs = useNotificationService((s) => s.prefs)
  const setPref = useNotificationService((s) => s.setPref)

  return (
    <>
      <div className="rounded-3xl bg-muted/55 p-5">
        <h3 className="text-base font-bold">通知类型 · 实时提醒</h3>
        <p className="mt-1 text-xs text-muted-foreground">关闭提醒后，通知仍会保存在通知中心。</p>
        <div data-reveal-list="option" className="mt-3 divide-y divide-border/60">
          {PREF_KEYS.map((p) => (
            <label key={p.key} className="flex cursor-pointer items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block text-sm">{p.label}</span>
                <span className="block text-[11px] text-muted-foreground">{p.desc}</span>
              </span>
              <Switch checked={prefs[p.key] as boolean} onCheckedChange={(v) => setPref(p.key, v)} aria-label={p.label} />
            </label>
          ))}
        </div>
      </div>

      <div className="rounded-3xl bg-muted/55 p-5">
        <h3 className="text-base font-bold">免打扰</h3>
        <label data-reveal="option" className="mt-3 flex cursor-pointer items-center justify-between gap-3">
          <span className="text-sm">开启免打扰时段</span>
          <Switch checked={prefs.quiet} onCheckedChange={(v) => setPref('quiet', v)} aria-label="开启免打扰时段" />
        </label>
        <div className={cn('mt-3 flex items-center gap-2', !prefs.quiet && 'opacity-50')}>
          <Input
            type="time"
            aria-label="免打扰开始时间"
            value={prefs.quietStart}
            onChange={(e) => setPref('quietStart', e.target.value)}
            disabled={!prefs.quiet}
            className="h-8 text-xs"
          />
          <span className="text-xs text-muted-foreground">至</span>
          <Input type="time" aria-label="免打扰结束时间" value={prefs.quietEnd} onChange={(e) => setPref('quietEnd', e.target.value)} disabled={!prefs.quiet} className="h-8 text-xs" />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">免打扰期间仍会收到通知，但不会弹出提示</p>
        <label data-reveal="option" className="mt-5 grid gap-2 text-sm">自动清理已读通知
          <select className="h-10 rounded-xl border bg-background px-3" value={prefs.retentionDays} onChange={event => setPref('retentionDays',Number(event.target.value))}>
            {retentionDays.map(days => <option key={days} value={days}>{days ? '已读 ' + days + ' 天后清理' : '永久保留'}</option>)}
          </select>
        </label>
      </div>
    </>
  )
}
