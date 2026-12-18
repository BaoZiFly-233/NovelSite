import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { candidates } from './candidates.ts'
import { languageLit } from '../scripts/language-lit-build.ts'

// Keep just the three components, their theme provider and vendor CSS.
// React, the lab UI, and the site's existing styles are outside this comparison.
const entries = {
  current: `
    import 'm3-expressive-react/tokens.css'
    export { Button } from 'm3-expressive-react/Button'
    export { Switch } from 'm3-expressive-react/Switch'
    export { Slider } from 'm3-expressive-react/Slider'
  `,
  spring: `
    import '@ibx34/m3x/styles.css'
    export { Button, Switch, Slider } from '@ibx34/m3x'
    export { ThemeProvider } from '@ibx34/m3x-primitives'
  `,
  expressive: `
    import '@language-lit/material3-expressive/styles.css'
    export { Button, Switch, Slider, Material3Provider } from '@language-lit/material3-expressive'
  `,
  web: `
    import '@m3e/web/theme'
    import '@m3e/web/button'
    import '@m3e/web/switch'
    import '@m3e/web/slider'
  `,
}

async function measure(entry, source, optimize = false) {
  assert.ok(entry, 'Missing test entry for ' + source)
  const input = 'virtual:lab-entry'
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'error',
    plugins: [optimize && languageLit(), {
      name: 'motion-lab-entry',
      resolveId(name) { if (name === input) return '\0' + input },
      load(name) { if (name === '\0' + input) return entry },
    }],
    build: {
      write: false,
      minify: true,
      rolldownOptions: {
        input,
        preserveEntrySignatures: 'strict',
        external: /^react(-dom)?(\/.*)?$/,
      },
    },
  })
  let js = 0
  let css = 0
  let styles = ''
  for (const file of result.output) {
    if (file.type === 'chunk') js += gzipSync(file.code).length
    else if (file.fileName.endsWith('.css')) {
      css += gzipSync(file.source).length
      styles += file.source
    }
  }
  assert.ok(js > 1000, 'Empty component bundle for ' + source)
  return { bytes: { source, js, css, total: js + css }, styles }
}

const results = []
for (const { id, source } of candidates) {
  const { bytes } = await measure(entries[id], source)
  assert.ok(bytes.css || id === 'web', 'Missing styles for ' + source)
  results.push(bytes)
}
console.log('Component bundle size in gzip bytes (M3E Web includes styles in JS)')
console.table(results)

const panel = `
  import '@language-lit/material3-expressive/styles.css'
  export { Button, ButtonGroup, Chip, IconButton, ListItem, NavigationDrawer, SegmentedButtonGroup,
    Slider, Switch, Tabs } from '@language-lit/material3-expressive'
`
const full = await measure(panel, 'Language Lit / all styles')
const trimmed = await measure(panel, 'Language Lit / site controls', true)
assert.ok(trimmed.bytes.js < full.bytes.js)
assert.ok(trimmed.bytes.css < full.bytes.css)
assert.ok(!trimmed.styles.includes('.m3e-carousel'))
for (const control of ['theme', 'button', 'button-group', 'chip', 'list-item', 'icon-button', 'navigation-drawer', 'segmented-button-group',
  'segmented-button__input', 'slider__input', 'switch__thumb', 'tabs__indicator']) {
  assert.ok(trimmed.styles.includes('.m3e-' + control), 'Missing panel style for ' + control)
}
console.log('Website controls only, gzip bytes')
console.table([full.bytes, trimmed.bytes])
