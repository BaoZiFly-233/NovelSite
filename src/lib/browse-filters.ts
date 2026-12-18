export const filters = [
  { key: 'format', label: '作品形式', options: [['novel', '小说'], ['comic', '漫画']] },
  { key: 'status', label: '连载状态', options: [['serial', '连载中'], ['done', '已完结']] },
  { key: 'words', label: '作品字数', options: [['lt30', '30 万字以下'], ['30-60', '30–60 万字'], ['gt60', '60 万字以上']] },
  { key: 'route', label: '篇幅与路线', options: [['长篇后宫', '长篇'], ['短篇后宫', '短篇 · 多女主'], ['短篇单女主', '短篇 · 单女主']] },
] as const

export function change(params: URLSearchParams, key: string, value?: string) {
  const next = new URLSearchParams(params)
  next.delete('page')
  if ((key === 'tag' || key === 'excludeTag') && value) {
    next.delete(key === 'tag' ? 'excludeTag' : 'tag', value)
    if (next.getAll(key).includes(value)) next.delete(key, value)
    else next.append(key, value)
  } else if (value) next.set(key, value)
  else next.delete(key)
  return next
}
