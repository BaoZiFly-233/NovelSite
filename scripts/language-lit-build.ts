import { transform } from 'lightningcss'
import postcss from 'postcss'
import type { Plugin } from 'vite'

const omitted = new Set([
  'app-bar', 'badge', 'badge-anchor', 'bottom-sheet', 'card', 'carousel',
  'checkbox', 'circular-progress', 'dialog', 'divider', 'fab', 'fab-menu', 'fab-menu-item',
  'floating-toolbar', 'linear-progress', 'loading-indicator', 'menu', 'navigation-bar',
  'navigation-rail', 'navigation-suite', 'radio', 'search-app-bar', 'search-bar', 'select', 'snackbar',
  'split-button', 'surface', 'text-field', 'tooltip', 'tooltip--plain', 'tooltip--rich', 'wavy-progress',
])

function componentStyles(code: string) {
  const unused = new Set<string>()
  for (const [, name] of code.matchAll(/\.(m3e-[\w-]+)/g)) {
    if (omitted.has(name.slice(4).split('__')[0])) unused.add(name)
  }
  for (const [, name] of code.matchAll(/@keyframes (m3e-(?:(?:circular|linear|wavy)-progress|loading-indicator)-[\w-]+)/g)) {
    unused.add(name)
  }
  const compact = transform({ filename: 'styles.css', code: Buffer.from(code), minify: true, unusedSymbols: [...unused] })
  const sheet = postcss.parse(compact.code.toString())
  const references = new Set([...sheet.toString().matchAll(/var\((--m3e-comp-[\w-]+)/g)].map(match => match[1]))
  references.add('--m3e-comp-slider-track-corner-size')
  sheet.walkRules(rule => {
    if (!rule.selectors.includes('.m3e-theme')) return
    if (rule.selectors.includes(':root')) rule.selectors = [...rule.selectors, 'body[data-reader]', '.reader-root']
    rule.walkDecls(/^--m3e-comp-/, token => {
      if (!references.has(token.prop)) token.remove()
    })
  })
  const names = new Map<string, string>()
  return sheet.toString().replace(/--m3e-(?:sys-(?:typescale|motion|shape)|ref-palette|comp-(?!slider|navigation-drawer))[\w-]+/g, token => {
    if (!names.has(token)) names.set(token, '--hf-lit-' + names.size.toString(36))
    return names.get(token)!
  })
}

export function languageLit(): Plugin {
  return {
    name: 'haifeng:language-lit',
    enforce: 'pre',
    transform(code, id) {
      const path = id.replaceAll('\\', '/')
      if (!path.includes('/@language-lit/material3-expressive/dist/')) return null
      if (path.endsWith('/styles.css')) return componentStyles(code)
      if (!path.endsWith('/index.js') && !/\/chunk-[\w-]+\.js$/.test(path)) return null
      return code
        .replace(/^(var \w+ = )((?:createContext|themeToTokenSet|tokenSetToTheme|parseTokenSet|buildFoundationTokenKinds|generateTokenStyle|createKeylineList|createLinearWavePath)\()/gm, '$1/* @__PURE__ */ $2')
        .replace(/^var (Forwarded\w+) = (forwardRef\(\w+Render\));\r?\n\1\.displayName = ("[^"]+");/gm,
          'var $1 = /* @__PURE__ */ Object.assign(/* @__PURE__ */ $2, {displayName:$3});')
    },
  }
}
