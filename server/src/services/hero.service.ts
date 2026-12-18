import { defaultSlide, heroArt, heroBlocks, heroLayouts, heroTemplates, type HeroSettings, type HeroSlide } from '../../../shared/contracts/hero.ts'
import { all } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'

function invalid(message: string): never {
  throw new HttpError(400, message, 'INVALID_HERO')
}

function publicBooks(slides: HeroSlide[]) {
  const ids = [...new Set(slides.flatMap(slide => slide.bookIds))]
  return new Set(ids.length ? all<{ id: string }>("SELECT id FROM books WHERE visibility = 'public' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)).map(row => row.id) : [])
}

function dateValid(value: string) {
  return !value || (Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value)
}

export function parseHero(input: unknown): HeroSettings {
  const config = input as HeroSettings
  if (!config || typeof config.layout !== 'string' || !Object.hasOwn(heroLayouts, config.layout) ||
      !Number.isFinite(config.interval) || config.interval < 3 || config.interval > 30 ||
      !Array.isArray(config.slides) || config.slides.length > 12) invalid('首页最多 12 张，轮播间隔为 3 至 30 秒')
  const ids = new Set<string>()
  const assets = new Set<string>()
  for (const slide of config.slides) {
    if (!slide || Object.keys(slide).some(key => !Object.hasOwn(defaultSlide, key)) ||
        Object.entries(defaultSlide).some(([key, value]) => typeof value !== typeof slide[key as keyof HeroSlide]) ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(slide.id) || ids.has(slide.id) || !Object.hasOwn(heroTemplates, slide.template) ||
        !['left', 'right', 'center'].includes(slide.align) || !Number.isFinite(slide.focus) || slide.focus < 0 || slide.focus > 100 ||
        !Array.isArray(slide.blocks) || slide.blocks.length > 4 || new Set(slide.blocks).size !== slide.blocks.length ||
        slide.blocks.some(key => typeof key !== 'string' || !Object.hasOwn(heroBlocks, key))) invalid('请检查轮播模板、位置和内容块')
    ids.add(slide.id)
    if (!dateValid(slide.startsAt) || !dateValid(slide.endsAt) || (slide.startsAt && slide.endsAt && slide.startsAt >= slide.endsAt)) invalid('结束时间必须晚于开始时间')
    if (slide.title.length > 120 || slide.subtitle.length > 240 || slide.badge.length > 24 || slide.cta.length > 16 ||
        (slide.template === 'image' && (!slide.image || !slide.title.trim())) ||
        (slide.template === 'scene' && !slide.title.trim()) || (slide.template === 'custom' && !slide.blocks.length)) invalid('请检查标题、图片说明和文案长度')
    if (slide.href && (slide.href.length > 400 || !/^\/(?!\/)[^\\\s\p{Cc}]*$/u.test(slide.href))) invalid('跳转地址必须为站内路径')
    const single = slide.template === 'book' || slide.template === 'comic'
    if (!Array.isArray(slide.bookIds) || slide.bookIds.length > 3 || new Set(slide.bookIds).size !== slide.bookIds.length ||
        slide.bookIds.some(id => typeof id !== 'string' || !id || id.length > 100) || (single && slide.bookIds.length !== 1) ||
        (slide.template === 'collection' && !slide.bookIds.length)) invalid('请为作品或专题选择公开书籍')
    for (const path of [slide.image, slide.mobileImage]) {
      if (!path || Object.hasOwn(heroArt, path)) continue
      if (!/^\/uploads\/[a-f0-9]{2}\/[a-f0-9]{64}\.webp$/.test(path)) invalid('请上传公开图片')
      assets.add(path)
    }
  }
  const books = publicBooks(config.slides)
  if (config.slides.some(slide => slide.bookIds.some(id => !books.has(id)))) invalid('作品已下架或不存在')
  if (assets.size && all('SELECT url FROM upload_assets WHERE url IN (SELECT value FROM json_each(?))', JSON.stringify([...assets])).length !== assets.size) invalid('图片已失效，请重新上传')
  return { layout: config.layout, interval: config.interval, slides: config.slides }
}

export function activeSlides(slides: HeroSlide[], now: string) {
  const active = slides.filter(slide => slide.enabled && (!slide.startsAt || slide.startsAt <= now) && (!slide.endsAt || slide.endsAt > now))
  const books = publicBooks(active)
  return active.filter(slide => slide.bookIds.every(id => books.has(id)))
}
