import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Moon, Sun } from 'lucide-react'
import { MaterialTheme } from '../../src/components/ui/material-theme'
import { IconButton } from '../../src/components/ui/icon-button'
import { GuestShelfIntro } from '../../src/components/common/GuestShelfIntro'
import { DefaultCover } from '../../src/components/common/DefaultCover'
import './shelf.css'

function Preview() {
  const [dark, setDark] = useState(true)
  const label = dark ? '切换到浅色' : '切换到深色'
  return <MaterialTheme className="preview" seedColor="#007D98" variant="vibrant" mode={dark ? 'dark' : 'light'}>
    <header>
      <IconButton icon={<ArrowLeft />} label="返回首页" onClick={() => location.assign('/')} />
      <strong>我的书架</strong>
      <IconButton label={label} icon={dark ? <Sun /> : <Moon />} onClick={() => setDark(!dark)} />
    </header>
    <main><GuestShelfIntro onLogin={() => location.assign('/login')} onBrowse={() => location.assign('/browse')} /></main>
  </MaterialTheme>
}

try {
  document.documentElement.dataset.motion = JSON.parse(localStorage.getItem('zhiyuan-ui'))?.state?.motion === 'off' ? 'off' : 'full'
} catch {}

function JacketPreview() {
  const [title, setTitle] = useState('致那遥远的指北星')
  const [author, setAuthor] = useState('海风文学组')
  return <main className="jacket-preview">
    <div><DefaultCover title={title} author={author} priority /></div>
    <section>
      <h1>海风团 · 默认封面预览</h1>
      <label>书名<input value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>作者<input value={author} onChange={event => setAuthor(event.target.value)} /></label>
      <button onClick={() => setTitle('穿过夏日的海风，再一次遇见遥远的你')}>试试长标题</button>
      <button onClick={() => setTitle('风起时')}>短标题</button>
    </section>
  </main>
}

createRoot(document.getElementById('root')).render(location.hash === '#cover' ? <JacketPreview /> : <Preview />)
