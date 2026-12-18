import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { ArrowUpRight, Moon, RotateCcw, Sun, Waves } from 'lucide-react'
import { useLabTheme } from './use-lab-theme'
import '@/index.css'
import { candidates, type Candidate, type Mode } from './candidates'
import { Controls } from './Controls'
import './motion-lab.css'

const modes = { all: '全部', button: '按钮', switch: '开关', slider: '滑杆' } as const

interface CardProps {
  candidate: Candidate
  dark: boolean
  mode: Mode
  checked: boolean
  toggle: (value: boolean) => void
}

function Card({ candidate, dark, mode, checked, toggle }: CardProps) {
  const [chapter, setChapter] = useState(1)
  const [size, setSize] = useState(18)
  return <section className="lab-card" aria-label={candidate.name} data-sample={candidate.id}>
    <header>
      <h2>{candidate.name}</h2>
      {candidate.id === 'expressive' && <span>站内版</span>}
      <a href={candidate.url} target="_blank" rel="noreferrer" aria-label={candidate.name + ' 源码'}>
        {candidate.source}<ArrowUpRight size={15} />
      </a>
    </header>
    <Controls id={candidate.id} mode={mode} dark={dark} chapter={chapter} next={() => setChapter(value => value + 1)}
      checked={checked} toggle={toggle} size={size} resize={setSize} />
  </section>
}

function MotionLab() {
  const [dark, setDark] = useState(false)
  const [mode, setMode] = useState<Mode>('all')
  const [revision, setRevision] = useState(0)
  const [reminders, setReminders] = useState<Partial<Record<Candidate['id'], boolean>>>({})
  const allOn = candidates.every(({ id }) => reminders[id])
  const [motion, setMotion] = useState(true)
  const reduced = useLabTheme(dark, motion)
  return <main className="lab">
    <div className="lab-inner">
      <header className="lab-top">
        <strong><Waves size={23} />海风团 <span> / 组件实验室</span></strong>
        <div>
          <button type="button" aria-label={dark ? '切换浅色' : '切换深色'} onClick={() => setDark(!dark)}>{dark ? <Sun /> : <Moon />}</button>
          <button type="button" onClick={() => {
            setReminders({})
            setRevision(value => value + 1)
          }}><RotateCcw />重置</button>
        </div>
      </header>
      <h1>交互动效对比</h1>
      <a className="lab-link" href="?id=language-lit--settings&viewMode=story">试用 Language Lit 设置面板 <ArrowUpRight size={16} /></a>
      <p>长按按钮再松开，快速切换开关，或来回拖动滑杆。选「开关」可同时对比四组回弹。</p>
      {reduced && <p className="lab-warning">系统已开启减少动态效果。要看完整动效，请在系统设置中启用动画。</p>}
      <div className="lab-tools">
        <div role="group" aria-label="比较控件">
          {Object.entries(modes).map(([value, label]) =>
            <button type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value as Mode)}>{label}</button>)}
        </div>
        {(mode === 'all' || mode === 'switch') &&
          <button className="lab-sync" type="button" onClick={() => setReminders(
            allOn ? {} : Object.fromEntries(candidates.map(({ id }) => [id, true])),
          )}>{allOn ? '同时关闭提醒' : '同时开启提醒'}</button>}
        <button className="lab-motion" type="button" aria-pressed={motion && !reduced} disabled={reduced} onClick={() => setMotion(!motion)}>
          {reduced ? '系统已减少动效' : motion ? '站内动效开' : '站内动效关'}
        </button>
      </div>
      <div className="lab-grid" key={revision}>
        {candidates.map(candidate => <Card key={candidate.id} candidate={candidate} dark={dark} mode={mode}
          checked={!!reminders[candidate.id]}
          toggle={value => setReminders(previous => ({ ...previous, [candidate.id]: value }))} />)}
      </div>
      <p className="lab-note">站内开关按现有网站规则控制动效。若关闭后仍有组件播放动画，说明该实现需要额外适配。</p>
    </div>
  </main>
}

const meta = {
  title: '海风团/动效实验室',
  id: 'motion-lab',
  component: MotionLab,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof MotionLab>

export default meta
export const Compare: StoryObj<typeof meta> = { name: '交互对比' }
