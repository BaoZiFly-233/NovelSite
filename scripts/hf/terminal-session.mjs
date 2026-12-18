import wrapAnsi from 'wrap-ansi'
import { commands, launchAction, terminalStatus } from './terminal-actions.mjs'
import { createLogReader, logServices } from './log-tail.mjs'
import { redact } from './run-state.mjs'

const hints = {
  SNAPSHOT_NOT_FOUND: '运行 hf refresh', SNAPSHOT_INVALID: '/snapshot 检查历史快照',
  PORT_IN_USE: '/open --auto-ports 使用可用端口', LOCKED: '其他操作正在执行，稍后重试',
  SERVICE_FAILED: '/logs error 查看错误', CONFIG_INVALID: '/doctor 检查配置',
}
const confirmations = {
  stop: '停止服务并清理运行副本？',
  restart: '重启全部服务并重建副本？',
  build: '强制构建并重启运行中的预览？',
  switch: '切换快照并重启运行中的预览？',
  up: '替换当前可写运行副本？',
}
const actions = { up: '检查真实快照与服务', restart: '重启服务', build: '构建页面', stop: '停止服务', doctor: '检查运行环境', snapshot: '检查快照历史', refresh: '同步公开数据', switch: '切换快照' }
const levels = ['debug', 'info', 'warn', 'error']
const maxLogs = 2000

export function logMessage(entry) {
  if (!entry.method || !entry.path) return entry.message
  return [entry.method, entry.path, entry.status, typeof entry.ms === 'number' ? entry.ms + 'ms' : null].filter(Boolean).join(' ')
}

export function filterLogs(entries, filters) {
  const { service, level, requestId, search } = filters
  if (!service && !level && !requestId && !search) return entries
  const query = search?.toLowerCase()
  return entries.filter(entry => (!service || service === entry.service) && (!level || level === entry.level) &&
    (!requestId || entry.requestId === requestId) && (!query || [logMessage(entry), entry.message, entry.requestId, entry.service, entry.level].join(' ').toLowerCase().includes(query)))
}

export class TerminalSession {
  constructor(core, options, notify, quit, run = launchAction) {
    this.core = core
    this.options = options
    this.notify = notify
    this.quit = quit
    this.run = run
    this.read = createLogReader(core.store, { limit: maxLogs })
    this.logs = []
    this.filter = {}
    this.page = 'logs'
    this.cursor = 0
    this.history = []
    this.hint = options.autoStart ? '启动预览…' : '已连接调试台 · /open 打开预览'
    this.busy = ''
    this.error = false
    this.snapshot = null
    this.info = null
    this.checks = []
    this.snapshots = []
    this.exitCode = 0
    this.pending = null
    this.input = null
    this.detail = null
  }

  start() {
    this.tail()
    this.logTimer = setInterval(() => this.tail(), 300)
    void this.probe()
    if (this.options.autoStart) void this.action('up', undefined, true)
  }

  close() {
    this.closed = true
    clearTimeout(this.probeTimer)
    clearInterval(this.logTimer)
  }

  requestExit() {
    if (this.busy) {
      this.leaving = true
      this.pending = this.input = null
      this.notify()
    } else this.quit(this.exitCode)
  }

  tail() {
    try {
      const entries = this.read()
      if (entries.length) {
        this.logs = this.logs.concat(entries).slice(-maxLogs)
        if (!this.paused && this.page === 'logs') this.notify()
      }
    } catch (failure) {
      this.feedback('读取日志失败：' + failure.message, true)
    }
  }

  async probe(force = true) {
    if (this.closed) return
    if (this.probing) { this.probeAgain = true; return }
    clearTimeout(this.probeTimer)
    this.probing = true
    try {
      const info = await terminalStatus(this.core, this.options.profileName, force ? null : this.info)
      if (!this.closed) this.info = info
    } catch (error) {
      this.info = null
      this.feedback(error.message, true)
    } finally {
      this.probing = false
      if (!this.closed) {
        this.notify()
        this.probeTimer = this.probeAgain ? setTimeout(() => void this.probe(), 0) : setTimeout(() => void this.probe(false), 2000)
        this.probeAgain = false
      }
    }
  }

  feedback(hint, error = false) {
    this.hint = redact(hint)
    this.error = error
    if (!this.closed) this.notify()
  }

  show(page) {
    this.page = page
    this.cursor = 0
    this.paused = null
    this.input = null
    this.detail = null
    this.notify()
  }

  open(url) {
    if (this.options.openBrowser(url) === false) return this.feedback('浏览器未打开 · ' + url)
    this.feedback('已请求浏览器打开网站')
  }

  async action(command, target, initial = false, confirmed = false) {
    if (this.busy) return this.feedback('正在执行其他操作，请等待完成')
    const { profileName, autoPorts, forceBuild, autoOpen } = this.options
    const profile = profileName ?? (!initial && this.info?.running ? this.info.profile : undefined)
    this.busy = actions[command]
    this.feedback(this.busy)
    try {
      const result = await this.run(command, { profileName: profile, target, autoPorts: target === '--auto-ports' || autoPorts, forceBuild: command === 'up' && forceBuild, confirmed }, status => {
        this.busy = redact(status)
        if (!this.closed) this.notify()
      })
      if (this.closed) return
      if (command === 'up' || command === 'restart') {
        this.exitCode = 0
        this.startupIssue = null
      }
      if (command === 'up' && target === '--auto-ports') this.options.autoPorts = true
      if (result.snapshot) this.snapshot = result.snapshot
      if (command === 'switch') this.show('logs')
      if (command === 'refresh' && this.page === 'snapshot') this.show('logs')
      if (result.snapshots) { this.snapshots = result.snapshots; this.show('snapshot') }
      if (result.checks) { this.checks = result.checks; this.show('doctor') }
      this.feedback(result.message, result.checks?.some(item => item.status === 'error'))
      if (!this.leaving && command === 'up' && (!initial || (autoOpen && result.open))) this.open(result.url)
    } catch (error) {
      if (error.code === 'WRITABLE_RESTART') this.confirm('up', target, initial)
      else {
        if (initial) this.exitCode = error.exitCode ?? 3
        const hint = hints[error.code]
        const message = error.code === 'SNAPSHOT_NOT_FOUND' ? error.message.replace(/^没有已验证的真实数据快照：/, '') : error.message
        this.feedback([message, hint, error.code].filter(Boolean).join(' · '), true)
        if (initial) this.startupIssue = this.hint
      }
    } finally {
      this.busy = ''
      if (this.leaving) this.requestExit()
      else void this.probe()
      if (!this.closed) this.notify()
    }
  }

  confirm(command, target, initial = false) {
    const message = command === 'restart' && target ? '单独重启 ' + target.toUpperCase() + ' 服务？' : confirmations[command]
    this.pending = { command, target, message, initial }
    this.notify()
  }

  execute(value) {
    const line = value.trim().replace(/^\//, '').replace(/\s+/g, ' ')
    const [command, ...args] = line.split(/\s+/)
    const target = args[0]
    if (!line) return
    if (command === 'quit') return this.requestExit()
    if (command === 'search') return this.prompt('search', args.join(' '))
    if (command === 'logs') {
      const filter = {}
      for (const word of args) {
        if (logServices.includes(word)) filter.service = word
        else if (levels.includes(word)) filter.level = word
        else if (word.startsWith('id:') && word.length > 3) filter.requestId = word.slice(3)
        else return this.feedback('用法：/logs [api|ssr|gateway|sync|control] [info|warn|error|debug] [id:请求ID]', true)
      }
      this.filter = filter
      this.show('logs')
      this.feedback(args.length ? '已筛选 · Esc 清除条件' : '实时跟踪中')
    } else if (command === 'open' && (args.length === 0 || line === 'open --auto-ports')) {
      if (this.info?.healthy && this.info.previewUrl && (!this.options.profileName || this.info.profile === this.options.profileName)) {
        this.open(this.info.previewUrl)
      } else void this.action('up', target)
    } else if (!commands.some(([name]) => name === line)) return this.feedback('未知命令 · Ctrl+P 搜索操作', true)
    else if (command === 'status' || command === 'help') {
      this.show(command)
      if (command === 'status') void this.probe()
    } else if (this.busy) return this.feedback('当前操作尚未完成')
    else if (confirmations[command]) this.confirm(command, target)
    else void this.action(command)
    if (this.history.at(-1) !== line) this.history = this.history.concat(line).slice(-50)
  }

  get entries() {
    return filterLogs(this.paused ?? this.logs, this.filter)
  }

  detailLines(columns) {
    const { entry } = this.detail
    const data = [entry.time + '  ·  ' + entry.service + '  ·  ' + entry.level.toUpperCase(), entry.message]
    for (const name of ['requestId', 'method', 'path', 'status', 'ms', 'code', 'error']) {
      if (entry[name] !== undefined) data.push(name + '  ' + entry[name])
    }
    return wrapAnsi(data.join('\n'), Math.max(1, columns - 4), { hard: true, wordWrap: false }).split('\n')
  }

  get matches() {
    const query = this.input?.value.toLowerCase().replace(/^\//, '') ?? ''
    return commands.filter(([name, title]) => name.startsWith(query) ||
      (this.input?.type === 'palette' && (name.includes(query) || title.includes(query))))
  }

  prompt(type, value = '') {
    const initial = [...redact(value)].slice(0, 180)
    this.input = { type, value: initial.join(''), caret: initial.length, index: 0, history: this.history.length }
    this.notify()
  }

  edit(text, key) {
    const input = this.input
    const letters = [...input.value]
    if (key.escape) this.input = null
    else if (key.return) {
      const value = input.type === 'palette' ? this.matches[input.index]?.[0] : input.value
      this.input = null
      if (input.type === 'search') {
        this.filter = { ...this.filter, search: value.trim() }
        this.show('logs')
        this.feedback('已更新日志搜索 · Esc 清除条件')
      } else if (value) this.execute(value)
    } else if (key.home || (key.ctrl && text === 'a')) input.caret = 0
    else if (key.end || (key.ctrl && text === 'e')) input.caret = letters.length
    else if (key.leftArrow) input.caret = Math.max(0, input.caret - 1)
    else if (key.rightArrow) input.caret = Math.min(letters.length, input.caret + 1)
    else if (key.upArrow || key.downArrow) {
      const delta = key.upArrow ? -1 : 1
      if (input.type === 'palette') input.index = Math.max(0, Math.min(this.matches.length - 1, input.index + delta))
      else if (input.type === 'command') {
        input.history = Math.min(this.history.length, Math.max(0, input.history + delta))
        input.value = this.history[input.history] ?? ''
        input.caret = [...input.value].length
      }
    } else if (key.tab && input.type !== 'search') {
      if (this.matches[input.index]) input.value = this.matches[input.index][0]
      input.caret = [...input.value].length
      input.index = 0
    } else {
      if (key.ctrl && text === 'u') {
        letters.splice(0, input.caret)
        input.caret = 0
      } else if (key.backspace && input.caret > 0) letters.splice(--input.caret, 1)
      else if (key.delete) letters.splice(input.caret, 1)
      else if (text && !key.ctrl && !key.meta && !key.backspace) {
        const insert = [...redact(text)].slice(0, 180 - letters.length)
        letters.splice(input.caret, 0, ...insert)
        input.caret += insert.length
      }
      input.value = letters.join('')
      input.index = 0
    }
    this.notify()
  }

  key(text, key, height, columns = 80) {
    if (this.leaving) return
    if (key.ctrl && text === 'c') return this.requestExit()
    if (this.pending) {
      if (text.toLowerCase() === 'q') return this.requestExit()
      const { command, target, initial } = this.pending
      if (key.escape || text.toLowerCase() === 'n') {
        this.pending = null
        this.feedback('已取消 · 预览状态不变')
      }
      else if (text.toLowerCase() === 'y') {
        this.pending = null
        void this.action(command, target, initial, true)
      }
      return this.notify()
    }
    if (key.ctrl && text === 'p') return this.prompt('palette')
    if (this.input) return this.edit(text, key)
    if (text.toLowerCase() === 'q') return this.requestExit()
    if (this.detail) {
      const max = Math.max(0, this.detailLines(columns).length - height)
      this.detail.scroll = Math.min(this.detail.scroll, max)
      if (key.escape || key.leftArrow || key.return) this.detail = null
      else if (key.upArrow || key.pageUp || key.home) this.detail.scroll = Math.max(0, key.home ? 0 : this.detail.scroll - (key.pageUp ? height : 1))
      else if (key.downArrow || key.pageDown || key.end) this.detail.scroll = Math.min(max, key.end ? max : this.detail.scroll + (key.pageDown ? height : 1))
      return this.notify()
    }
    if (text === '?') return this.show('help')
    if (text === ':' || text.startsWith('/')) return this.prompt('command', text.slice(1))
    if (key.ctrl && text === 'f') return this.prompt('search', this.filter.search)
    if (key.escape) {
      if (!this.info?.running && this.startupIssue) {
        this.filter = {}
        this.feedback(this.startupIssue, true)
      } else if (this.page === 'logs') {
        this.filter = {}
        this.feedback('实时跟踪中')
      }
      return this.show('logs')
    }
    if (this.page === 'logs' && text === ' ') {
      this.paused = this.paused ? null : this.logs
      this.cursor = 0
    } else if ((key.return || key.rightArrow) && this.page === 'logs') {
      const entry = this.entries.at(-1 - this.cursor)
      if (!entry) return this.feedback('暂无日志')
      if (key.return && entry.requestId) {
        this.filter = { requestId: entry.requestId }
        this.show('logs')
        return this.feedback('追踪同一请求 · Esc 返回全部日志')
      }
      this.paused ??= this.logs
      this.detail = { entry, scroll: 0 }
    } else if (key.return && this.page === 'help') {
      return this.execute(commands[this.cursor][0])
    } else if (key.return && this.page === 'snapshot') {
      const record = this.snapshots[this.cursor]
      if (this.busy) return this.feedback('请等待当前操作完成')
      if (!record?.verified) return this.feedback(record?.reason ?? '只能选择已验证的快照', true)
      if (record.current && (!this.info?.running || record.id === this.info.active)) return this.feedback('已在使用该快照')
      return this.confirm('switch', record.id)
    } else if (key.upArrow || key.downArrow || key.pageUp || key.pageDown || key.home || key.end) {
      const logs = this.page === 'logs'
      const counts = { snapshot: this.snapshots.length, doctor: this.checks.length, status: Math.max(1, (columns < 78 ? 10 : 7) - height), help: commands.length }
      const count = logs ? this.entries.length : counts[this.page]
      const step = key.pageUp || key.pageDown ? Math.max(1, height - 1) : 1
      const delta = (key.upArrow || key.pageUp ? -step : step) * (logs ? -1 : 1)
      const target = key.home ? (logs ? count - 1 : 0) : key.end ? (logs ? 0 : count - 1) : this.cursor + delta
      this.cursor = Math.max(0, Math.min(count - 1, target))
      if (logs) this.paused = this.cursor === 0 ? null : this.paused ?? this.logs
    } else if (text && !key.ctrl && !key.meta) return this.prompt('command', redact(text))
    this.notify()
  }
}
