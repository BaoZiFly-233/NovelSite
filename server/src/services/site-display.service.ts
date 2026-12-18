import { defaultDisplay, homeThemes, type SiteDisplay } from '../../../shared/contracts/site.ts'
import { getMeta, setMeta, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { cache } from '../lib/cache.ts'
import { HttpError } from '../lib/http.ts'
import type { AuthUser } from '../types.ts'
import { parseHero } from './hero.service.ts'

const key = 'site.display'

export function siteDisplay(): SiteDisplay {
  const saved = getMeta(key)
  return saved ? { ...defaultDisplay, ...JSON.parse(saved) } : defaultDisplay
}

export function saveSiteDisplay(actor: AuthUser, input: Record<string, unknown>, ip: string) {
  const { title, subtitle, theme, showAnnouncements, autoplay, revision } = input
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 20 ||
      typeof subtitle !== 'string' || !subtitle.trim() || subtitle.trim().length > 40 ||
      typeof theme !== 'string' || !Object.hasOwn(homeThemes, theme) ||
      typeof showAnnouncements !== 'boolean' || typeof autoplay !== 'boolean' || typeof revision !== 'number') {
    throw new HttpError(400, '请检查首页标题、简介和主题设置', 'INVALID_DISPLAY')
  }
  const saved = transaction(() => {
    const current = siteDisplay()
    if (revision !== current.revision) throw new HttpError(409, '站点展示已更新，请重新加载后再修改', 'DISPLAY_CHANGED')
    const next: SiteDisplay = { title: title.trim(), subtitle: subtitle.trim(), theme: theme as SiteDisplay['theme'], showAnnouncements, autoplay, revision: revision + 1 }
    const hero = input.hero === undefined ? current.hero : input.hero
    if (hero != null) next.hero = parseHero(hero)
    setMeta(key, JSON.stringify(next))
    audit({ actorId: actor.id, action: 'admin.display.update', targetType: 'site', targetId: key, detail: { revision: next.revision, slides: next.hero?.slides.length }, ip })
    return next
  })
  cache.invalidate('home:', 'site-display')
  return saved
}
