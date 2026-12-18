import { createElement, type ReactNode } from 'react'
import { Button as MaterialButton } from 'm3-expressive-react/Button'
import { Switch } from 'm3-expressive-react/Switch'
import { Slider } from 'm3-expressive-react/Slider'
import 'm3-expressive-react/tokens.css'
import * as Spring from '@ibx34/m3x'
import { ThemeProvider } from '@ibx34/m3x-primitives'
import '@ibx34/m3x/styles.css'
import * as Expressive from '@language-lit/material3-expressive'
import '@language-lit/material3-expressive/styles.css'
import '@m3e/web/theme'
import '@m3e/web/button'
import '@m3e/web/switch'
import '@m3e/web/slider'

import type { Candidate, Mode } from './candidates'

interface SampleProps {
  id: Candidate['id']
  mode: Mode
  dark: boolean
  chapter: number
  next: () => void
  checked: boolean
  toggle: (value: boolean) => void
  size: number
  resize: (value: number) => void
}

const seed = '#00677e'
const range = { min: 14, max: 32, 'aria-label': '阅读字号' }

export function Controls({ id, mode, dark, chapter, next, checked, toggle, size, resize }: SampleProps) {
  const scheme = dark ? 'dark' : 'light'
  const reminder = { 'aria-label': '更新提醒', checked }
  const rows = (button: ReactNode, control: ReactNode, slider: ReactNode) =>
    <div className="lab-rows">
      {(mode === 'button' || mode === 'all') && <div className="lab-row" data-control="button">
        <span>章节切换 <small>第 {chapter} 章</small></span>{button}
      </div>}
      {(mode === 'switch' || mode === 'all') && <div className="lab-row" data-control="switch">
        <span>更新提醒 <small>{checked ? '已开启' : '已关闭'}</small></span>{control}
      </div>}
      {(mode === 'slider' || mode === 'all') && <div className="lab-range" data-control="slider">
        <div className="lab-row"><span>阅读字号</span><output>{size} px</output></div>
        {slider}
        <div className="lab-excerpt" style={{ fontSize: size }}>风吹过书页。</div>
      </div>}
    </div>
  switch (id) {
    case 'current':
      return rows(
        <MaterialButton className="breeze-m3" onClick={next}>下一章</MaterialButton>,
        <Switch {...reminder} onChange={(_, selected) => toggle(selected)} />,
        <Slider {...range} value={size} onChange={(_, nextSize) => { if (typeof nextSize === 'number') resize(nextSize) }} />,
      )
    case 'spring':
      return <ThemeProvider seedColor={seed} dark={dark} motionScheme="expressive">
        {rows(
          <Spring.Button onClick={next}>下一章</Spring.Button>,
          <Spring.Switch {...reminder} onChange={event => toggle(event.target.checked)} />,
          <Spring.Slider {...range} value={size} onChange={resize} />,
        )}
      </ThemeProvider>
    case 'expressive':
      return <Expressive.Material3Provider colorMode={scheme}>
        {rows(
          <Expressive.Button onClick={next}>下一章</Expressive.Button>,
          <Expressive.Switch {...reminder} onCheckedChange={toggle} />,
          <Expressive.Slider {...range} steps={17} value={size} onValueChange={resize} />,
        )}
      </Expressive.Material3Provider>
    case 'web':
      return createElement('m3e-theme', { color: seed, scheme, motion: 'expressive' }, rows(
        createElement('m3e-button', { variant: 'filled', onClick: next }, '下一章'),
        createElement('m3e-switch', { ...reminder, oninput: (event: Event) => toggle((event.currentTarget as HTMLInputElement).checked) }),
        createElement('m3e-slider', { min: range.min, max: range.max, step: 1 },
          createElement('m3e-slider-thumb', { 'aria-label': range['aria-label'], value: size,
            oninput: (event: Event) => resize(Number((event.currentTarget as HTMLInputElement).value)) })),
      ))
  }
}
