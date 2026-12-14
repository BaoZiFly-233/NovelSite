import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { colorThemes } from '../src/lib/color-themes.ts'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({ selectors: match[1].split(',').map((value) => value.trim()), values: Object.fromEntries([...match[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((entry) => [entry[1], entry[2].trim()])) }))

function tokens(selectors) {
  return Object.assign({}, ...rules.filter((rule) => rule.selectors.some((selector) => selectors.includes(selector))).map((rule) => rule.values))
}

function resolve(values, key) {
  const value = values[key]
  if (value?.startsWith('var(')) return resolve(values, value.slice(4, -1))
  assert.match(value ?? '', /^#[0-9a-f]{6}$/i, key)
  return value
}

function luminance(color) {
  const channels = color.slice(1).match(/../g).map((hex) => parseInt(hex, 16) / 255).map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

function check(values, foreground, background, minimum, label) {
  const first = luminance(resolve(values, foreground))
  const second = luminance(resolve(values, background))
  const ratio = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
  assert.ok(ratio >= minimum, `${label} ${foreground}/${background}: ${ratio.toFixed(2)} < ${minimum}`)
  return ratio
}

for (const { id: theme } of colorThemes) {
  for (const dark of [false, true]) {
    assert.ok(rules.some(rule => rule.selectors.includes(`${dark ? '.dark' : ''}[data-theme="${theme}"]`)), `Missing palette ${theme}`)
    const values = tokens([':root', `[data-theme="${theme}"]`, ...(dark ? ['.dark', `.dark[data-theme="${theme}"]`] : [])])
    const label = `${theme}/${dark ? 'dark' : 'light'}`
    for (const foreground of ['--foreground', '--muted-foreground', '--primary', '--success', '--warning', '--info', '--destructive']) check(values, foreground, '--background', 4.5, label)
    check(values, '--primary-foreground', '--primary', 4.5, label)
    check(values, '--input', '--background', 3, label)
    check(values, '--ring', '--background', 3, label)
    console.log(`✓ ${label} AA`)
  }
}
for (const theme of ['white', 'sepia', 'green', 'gray', 'night', 'ink']) {
  const values = tokens(['.reader-root', `[data-paper="${theme}"]`])
  check(values, '--reader-fg', '--reader-bg', 4.5, theme)
  check(values, '--reader-muted', '--reader-bg', 4.5, theme)
  check(values, '--primary', '--reader-bg', 4.5, theme)
  check(values, '--primary', '--reader-surface', 4.5, theme)
  check(values, '--primary-foreground', '--primary', 4.5, theme)
  check(values, '--ring', '--reader-bg', 3, theme)
  console.log(`✓ reader/${theme} AA`)
}
