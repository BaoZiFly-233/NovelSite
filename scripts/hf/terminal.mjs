import { createElement as element, useEffect, useReducer, useState } from 'react'
import { Box, Text, render, useAnimation, useApp, useInput, useWindowSize } from 'ink'
import { commands } from './terminal-actions.mjs'
import { TerminalSession, logMessage } from './terminal-session.mjs'
import { isPidAlive, redact } from './run-state.mjs'

const sea = 'cyanBright'
const tones = { error: 'redBright', warn: 'yellow', debug: 'gray', healthy: 'greenBright', unhealthy: 'redBright', starting: 'yellow', stopped: 'gray', ok: 'greenBright' }
const labels = { healthy: '就绪', unhealthy: '异常', error: '故障', starting: '启动中', stopped: '停止' }
const pages = { logs: '实时日志', help: '命令帮助', status: '服务详情', doctor: '环境诊断', snapshot: '快照历史' }
const services = ['gateway', 'api', 'ssr']
const span = (value, color, bold) => element(Text, { color, bold }, value)
const line = (...children) => element(Text, { wrap: 'truncate-end' }, ...children)
const muted = value => span(value, 'gray')
const badge = value => element(Text, { color: 'black', backgroundColor: sea, bold: true }, ' ' + value + ' ')
const title = (selected, label) => selected ? span(' ▶ ' + label, sea, true) : '   ' + label

function Activity({ message }) {
  const { frame } = useAnimation({ interval: 120 })
  return line(span('⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[frame % 10] + ' ', sea), message)
}

function Welcome({ session, height, narrow }) {
  const running = session.info?.running
  const failed = session.error && !running
  const headline = failed ? '预览尚未就绪' : running ? '等待第一条日志' : '海风团 · 预览调试台'
  const shortcuts = failed ? [['/snapshot', '查看校验原因'], ['/refresh', '同步公开数据'], ['/doctor', '检查环境']] :
    running ? [['/status', '查看服务状态'], ['/doctor', '检查环境']] : [['/open', '启动真实预览'], ['/snapshot', '查看本地快照'], ['/doctor', '检查环境']]
  return element(Box, { flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height },
    line(span(headline, failed ? 'yellow' : sea, true)),
    height >= 8 && !narrow && line(muted(failed ? session.hint : 'Ctrl+P 查找操作    / 输入命令    ? 帮助')),
    height >= 6 && element(Box, { marginTop: 1, flexDirection: 'column' }, ...shortcuts.map(([command, action]) =>
      element(Text, { key: command, wrap: 'truncate-end' }, span(command.padEnd(11), sea, true), muted(' · '), action))))
}

function Header({ session, narrow, compact }) {
  const info = session.info
  const state = !info ? '检查中' : info.healthy ? '运行正常' : info.starting ? '启动中' : info.running ? '部分异常' : '未启动'
  const snapshot = info?.active || info?.latest || session.snapshot
  const mode = info ? (info.readOnly ? '真实只读' : '临时调试') : ''
  return element(Box, { flexDirection: 'column' },
    line(badge('海风团'), span(narrow ? ' ' : '  HF  /  预览调试台    ', sea, true), span('● ' + state, info?.healthy ? 'greenBright' : 'yellow'), muted('  ' + mode)),
    !compact && line(' ', span(redact(info?.previewUrl ?? '等待服务就绪'), sea), !narrow && muted('    快照  ' + redact(snapshot ?? '未加载')), info?.pending && span('  有待切换快照', 'yellow')),
    !compact && line(' ', ...services.flatMap(name => {
      const service = info?.services[name]
      return [span('● ', tones[service?.status] ?? 'gray'), name.toUpperCase(), narrow ? '  ' : muted(' :' + (service?.port ?? '—') + '  ' + (labels[service?.status] ?? '检查中') + '    ')]
    })))
}

function content(session, height, narrow, columns) {
  const palette = session.input?.type === 'palette'
  if (session.detail && !palette) {
    const lines = session.detailLines(columns)
    const start = Math.min(session.detail.scroll, Math.max(0, lines.length - height))
    return lines.slice(start, start + height).map(value => line('  ', value))
  }
  if (palette || session.page === 'help') {
    const items = palette ? session.matches : commands
    const cursor = palette ? session.input.index : session.cursor
    const start = Math.max(0, cursor - height + 1)
    return items.slice(start, start + height).map(([name, label], offset) => line(title(cursor === offset + start, '/' + name.padEnd(narrow ? 0 : 17)), muted(' · ' + label)))
  }
  if (session.page === 'status') {
    const info = session.info
    if (!info) return []
    const rows = [line('  配置  ', redact(info.profile), '  ', info.readOnly ? '只读' : '可写'),
      line('  运行  ', redact(info.active ?? '—')), line('  最新  ', redact(info.latest ?? session.snapshot ?? '—')),
      ...services.flatMap(name => {
        const service = info.services[name]
        const summary = name.toUpperCase().padEnd(8) + ' ' + (labels[service.status] ?? service.status) + '  :' + (service.port ?? '—')
        const runtime = 'PID ' + (service.pid ?? '—') + '  ·  ' + (service.uptimeSeconds ?? 0) + 's  ·  ' + (service.lastHealthMs ?? '—') + 'ms'
        return narrow ? [line('  ', span(summary, tones[service.status])), line('    ', muted(runtime))] : [line('  ', span(summary.padEnd(26), tones[service.status]), muted(runtime))]
      })]
    const start = Math.min(session.cursor, Math.max(0, rows.length - height))
    return rows.slice(start, start + height)
  }
  if (session.page === 'doctor' || session.page === 'snapshot') {
    const records = session.page === 'doctor' ? session.checks : session.snapshots
    const start = Math.max(0, session.cursor - height + 1)
    return records.slice(start, start + height).map((item, index) => {
      const chosen = index + start === session.cursor
      if (item.label) return line(title(chosen, item.label), span('  · ' + item.message, tones[item.status]))
      const flag = !item.verified ? '无效' : item.id === session.info?.active ? '运行' : item.current ? '最新' : '可用'
      return line(title(chosen, flag + '  ' + redact(item.id)), item.reason ? span(' · ' + item.reason, 'redBright') : muted('   ' + item.books + ' 部  ' + item.chapters + ' 章  ' + item.images + ' 图'))
    })
  }
  const entries = session.entries
  const end = Math.max(0, entries.length - session.cursor)
  return entries.slice(Math.max(0, end - height), end).map((entry, index, rows) => {
    const selected = session.paused && rows.length === index + 1
    const time = new Date(entry.time)
    const clock = Number.isNaN(time.valueOf()) ? '--:--:--' : time.toTimeString().slice(0, 8)
    return line(span(selected ? '▶ ' : '  ', sea), !narrow && muted(clock + '  '), span(entry.service.padEnd(8), sea),
      span(narrow ? entry.level[0].toUpperCase() + ' ' : entry.level.toUpperCase().padEnd(7), tones[entry.level] ?? 'gray'),
      span(logMessage(entry), selected ? sea : tones[entry.level]), entry.requestId && muted('  ' + entry.requestId))
  })
}

function Body({ session, height, narrow, columns }) {
  const palette = session.input?.type === 'palette'
  const rows = content(session, height, narrow, columns)
  const filters = Object.values(session.filter).filter(Boolean)
  const heading = palette ? '命令面板' : session.detail ? '日志详情' : session.page === 'logs' && session.paused ? '日志已暂停' : pages[session.page]
  const subtitle = session.page === 'logs' && !palette && !session.detail ? filters.join(' · ') : ''
  const welcome = session.page === 'logs' && !palette && !session.detail && !subtitle && !session.paused
  const empty = palette ? '没有匹配的命令' : subtitle ? '无匹配日志 · Esc 清除筛选' : '暂无记录'
  return element(Box, { flexDirection: 'column', height: height + 1, overflow: 'hidden' },
    element(Box, { height: 1 }, line(span(' ── ' + heading + ' ', sea, true), muted(subtitle + ' ')),
      element(Box, { flexGrow: 1, borderStyle: 'single', borderColor: sea, borderBottom: false, borderRight: false, borderLeft: false })),
    rows.length ? rows.map((row, index) => element(Box, { key: index, height: 1 }, row)) :
      welcome ? element(Welcome, { session, height, narrow }) : line(muted('   ' + empty))
  )
}

function Prompt({ session, narrow }) {
  const { input, pending } = session
  if (pending) return element(Box, { flexDirection: 'column' },
    line(span(' ! ' + pending.message, 'yellow', true)),
    line(' ', pending.command === 'switch' ? redact(pending.target) : pending.command === 'restart' && pending.target ? '保留当前运行副本' : session.info?.readOnly ? '保留已验证的快照' : '临时调试数据可能丢失'),
    line(badge('Y 确认'), '  N / Esc 取消'))
  const prefix = input?.type === 'palette' ? '搜索命令  ' : input?.type === 'search' ? '搜索日志  ' : '/'
  const suggestion = input?.type === 'command' && input.value ? session.matches[0]?.[0].slice(input.value.length) : ''
  const letters = [...(input?.value ?? '')]
  const label = input ? element(Text, { wrap: 'truncate-start' }, span(' ❯ ' + prefix, sea), letters.slice(0, input.caret).join(''), span('▏', sea), letters.slice(input.caret).join(''), muted(suggestion)) : line(span(' ❯ ', sea), muted(narrow ? '/ 命令  ·  Ctrl+P 面板' : '输入 / 命令  ·  Ctrl+P 命令面板'))
  const keys = { logs: 'Ctrl+F 搜索  空格 暂停  ↑↓ 滚动  → 详情  Enter 追踪', status: '/status 重新检查  ↑↓ 滚动', snapshot: '↑↓ 选择快照  Enter 切换', doctor: '↑↓ 查看诊断项', help: '↑↓ 选择  Enter 执行  / 输入命令' }
  const inputKeys = { command: ' Enter 执行  ↑↓ 历史  Tab 补全  Esc 返回', palette: ' Enter 执行  ↑↓ 选择  Esc 返回', search: ' Enter 搜索  Esc 返回' }
  const shortcuts = input ? inputKeys[input.type] : session.detail ? ' ↑↓ 滚动  Esc 返回  Q 退出' : narrow ? ' ? 帮助   Esc 返回   Q 退出' : ' ' + keys[session.page] + '  Esc 返回  ? 帮助  Q 退出'
  const activity = session.busy || session.info?.sync
  const selected = session.page === 'doctor' ? session.checks[session.cursor]?.message : session.page === 'snapshot' ? session.snapshots[session.cursor]?.reason : null
  return element(Box, { flexDirection: 'column' },
    activity ? element(Activity, { message: (session.leaving ? '完成后退出 · ' : '') + redact(activity) }) : line(span(' ' + (selected ?? session.hint), session.error ? 'redBright' : 'green')),
    label, line(muted(shortcuts)))
}

export function Dashboard({ session, columns, rows }) {
  const compact = rows < 15
  const narrow = columns < 78
  const height = Math.max(1, rows - (compact ? 6 : 8))
  if (columns < 30 || rows < 7) return line('海风团 · 放大终端 · Q 退出')
  return element(Box, { width: columns, height: rows - 1, flexDirection: 'column' },
    element(Header, { session, compact, narrow }),
    element(Body, { session, height, narrow, columns }),
    element(Prompt, { session, narrow }))
}

function Terminal({ core, options }) {
  const { exit } = useApp()
  const { columns, rows } = useWindowSize()
  const [, update] = useReducer(value => value + 1, 0)
  const [session] = useState(() => new TerminalSession(core, options, update, exit))
  useInput((text, key) => session.key(text, key, Math.max(1, rows - (rows < 15 ? 6 : 8)), columns))
  useEffect(() => {
    session.start()
    const leave = () => session.requestExit()
    process.on('SIGTERM', leave)
    process.on('SIGINT', leave)
    return () => {
      process.off('SIGTERM', leave)
      process.off('SIGINT', leave)
      session.close()
    }
  }, [session, exit])
  return element(Dashboard, { session, columns, rows })
}

export async function runTerminal(core, options) {
  const app = render(element(Terminal, { core, options }), { alternateScreen: true, interactive: true, exitOnCtrlC: false, maxFps: 20 })
  let code
  try { code = await app.waitUntilExit() }
  finally { app.cleanup() }
  const state = core.store.readState()
  const running = Object.values(state.services ?? {}).some(service => isPidAlive(service?.pid))
  console.log(running ? '调试台已退出，预览服务仍在运行 · ' + redact(state.previewUrl ?? '') + ' · 停止用 hf down' : '调试台已退出 · 预览未运行')
  return code ?? 0
}
