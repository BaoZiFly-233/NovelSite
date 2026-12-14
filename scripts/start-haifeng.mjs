import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'

process.chdir(path.resolve(import.meta.dirname, '..'))
const host = '127.0.0.1'
const port = 6034
const url = `http://${host}:${port}`

function openPreview() {
  console.log(`海风团已启动  ${url}`)
  if (process.platform === 'win32' && process.env.NO_OPEN !== '1') {
    const browser = spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' })
    browser.on('error', () => console.log(`请在浏览器中打开 ${url}`))
    browser.unref()
  }
}

function findLibrary() {
  if (process.env.HAIFENG_LIBRARY) return path.resolve(process.env.HAIFENG_LIBRARY)
  if (!process.env.LOCALAPPDATA) return
  const root = path.join(process.env.LOCALAPPDATA, 'NovelSite', 'Haifeng')
  if (!existsSync(root)) return
  return readdirSync(root).map(name => path.join(root, name))
    .filter(folder => existsSync(path.join(folder, 'library.db')) && existsSync(path.join(folder, 'uploads')))
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0]
}

function changed(file, since) {
  const info = statSync(file)
  return info.mtimeMs > since || (info.isDirectory() && readdirSync(file).some(name => changed(path.join(file, name), since)))
}

async function start() {
  const running = await fetch(`${url}/__isolated_preview`, { signal: AbortSignal.timeout(1500) }).then(response => response.json()).catch(() => null)
  if (running?.isolated && running.library === 'migrated' && running.api === port + 1 && running.web === port + 2) return openPreview()
  const library = findLibrary()
  if (!library || !existsSync(path.join(library, 'library.db')) || !existsSync(path.join(library, 'uploads'))) {
    throw new Error('未找到本地海风文库，请将 HAIFENG_LIBRARY 指向包含 library.db 和 uploads 的文件夹。')
  }
  const listeners = []
  try {
    for (const target of [port, port + 1, port + 2]) {
      const listener = createServer(socket => socket.end())
      await new Promise((resolve, reject) => {
        listener.once('error', () => reject(new Error(`端口 ${target} 已被占用或正在启动，请稍后再试。`)))
        listener.listen(target, host, resolve)
      })
      listeners.push(listener)
    }
    const entry = 'build/server/index.js'
    const sources = ['src', 'app', 'public', 'shared', 'package.json', 'vite.config.ts', 'react-router.config.ts']
    const built = existsSync(entry) ? statSync(entry).mtimeMs : 0
    if (!built || !existsSync('build/client') || sources.some(file => existsSync(file) && changed(file, built))) {
      console.log('正在构建最新页面…')
      const result = spawnSync('pnpm build', { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, shell: true, windowsHide: true })
      if (result.status !== 0) {
        console.error((result.stderr || result.stdout || result.error?.message || '').slice(-1800))
        throw new Error('构建失败，请检查 Node.js、pnpm 和项目依赖。')
      }
    }
  } finally {
    await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))))
  }
  process.env.HAIFENG_LIBRARY = library
  process.env.PREVIEW_PORT = String(port)
  console.log('使用临时副本预览，重启后恢复文库快照。按 Ctrl+C 停止服务。')
  await import('./isolated-preview.mjs')
  openPreview()
}

start().catch(error => {
  console.error(error.message)
  process.exit(1)
})
