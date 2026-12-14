import { BookOpen, LogIn, Smartphone } from 'lucide-react'
import { MaterialButton as Button, MaterialButtonGroup as ButtonGroup } from '../ui/material-button'
import './guest-shelf.css'

function BookMark() {
  return <svg className="shelf-art" viewBox="0 0 280 204" aria-hidden="true">
    <defs>
      <path id="star" d="M0-16Q2-2 16 0Q2 2 0 16Q-2 2-16 0Q-2-2 0-16" />
    </defs>
    <g className="bloom" fill="var(--md-sys-color-primary-container)">
      {Array.from({length: 12}, (_, index) => <circle key={index} cx="140" cy="42" r="32" transform={`rotate(${index * 30} 140 102)`} />)}
      <circle cx="140" cy="102" r="68" />
    </g>
    <g className="book" transform="rotate(-9 140 110)">
      <path fill="var(--md-sys-color-on-primary-fixed-variant)" d="M62 77Q62 70 69 70H210Q217 70 217 77V148Q217 155 210 155H154Q140 167 126 155H69Q62 155 62 148Z" />
      <path fill="var(--md-sys-color-primary-fixed-dim)" d="M69 67Q102 56 140 80Q173 56 210 67V146Q176 139 140 154Q104 139 69 146Z" />
      <path fill="var(--md-sys-color-primary-fixed)" d="M76 59Q107 51 140 80V151Q108 129 76 139Z" />
      <path fill="var(--md-sys-color-primary-fixed)" d="M140 80Q169 51 203 59V139Q171 128 140 151Z" />
      <path fill="var(--md-sys-color-secondary-fixed)" d="M140 80Q122 51 92 46V119Q125 126 140 151Z" />
      <path fill="var(--md-sys-color-on-tertiary-fixed-variant)" d="M169 62Q177 59 185 58V103L177 96L169 103Z" />
      <path fill="none" stroke="var(--md-sys-color-on-primary-fixed-variant)" strokeWidth="3" strokeLinecap="round" opacity=".5" d="M156 118Q173 110 189 113M156 128Q165 123 177 122M104 74Q119 79 129 90M104 86Q114 90 120 96" />
    </g>
    <g className="glints" fill="var(--md-sys-color-tertiary)">
      <use href="#star" transform="translate(214 43) scale(1.4)" />
      <use href="#star" transform="translate(44 133) scale(.84)" />
      <circle cx="236" cy="66" r="4" />
    </g>
    <g fill="var(--md-sys-color-primary)">
      <use href="#star" transform="translate(65 56)" />
      <use href="#star" transform="translate(219 159) scale(.65)" />
      <circle cx="43" cy="75" r="3" />
    </g>
  </svg>
}

export function GuestShelfIntro({ onLogin, onBrowse }: { onLogin: () => void; onBrowse: () => void }) {
  return <section className="guest-shelf breeze-m3">
    <BookMark />
    <h1>把喜欢的故事放进书架</h1>
    <p>登录后，换个设备也能从上次读到的地方继续。</p>
    <ButtonGroup variant="connected" size="md" aria-label="书架操作">
      <Button size="md" startIcon={<LogIn />} onClick={onLogin}>登录 / 注册</Button>
      <Button size="md" variant="tonal" startIcon={<BookOpen />} onClick={onBrowse}>去书库</Button>
    </ButtonGroup>
    <small><Smartphone size={16} aria-hidden />游客阅读进度仅保存在本机</small>
  </section>
}
