export const candidates = [
  { id: 'current', name: '原版对照', source: 'm3-expressive-react', url: 'https://github.com/minop1205/m3-expressive-react' },
  { id: 'spring', name: 'M3X', source: '@ibx34/m3x', url: 'https://github.com/tankrap/m3x' },
  { id: 'expressive', name: 'Language Lit', source: 'material3-expressive', url: 'https://github.com/Language-Lit/material3-expressive' },
  { id: 'web', name: 'M3E Web', source: '@m3e/web', url: 'https://github.com/matraic/m3e' },
] as const

export type Candidate = typeof candidates[number]
export type Mode = 'all' | 'button' | 'switch' | 'slider'
