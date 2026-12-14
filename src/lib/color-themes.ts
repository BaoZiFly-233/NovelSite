export const colorThemes = [
  { id: 'sky', name: '海蓝' },
  { id: 'sakura', name: '樱粉' },
  { id: 'violet', name: '堇紫' },
  { id: 'mint', name: '薄荷' },
  { id: 'amber', name: '琥珀' },
  { id: 'indigo', name: '靛蓝' },
  { id: 'crimson', name: '绯红' },
  { id: 'zinc', name: '墨灰' },
] as const

export type ColorTheme = typeof colorThemes[number]['id']
export const defaultColorTheme = colorThemes[0].id

export function isColorTheme(value: unknown): value is ColorTheme {
  return colorThemes.some(option => option.id === value)
}
