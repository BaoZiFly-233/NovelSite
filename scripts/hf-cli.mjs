#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { HfCore } from './hf/core.mjs'
import { HfError, EXIT, toHfError } from './hf/errors.mjs'
import { createLogReader, logServices } from './hf/log-tail.mjs'
import { startControlServer } from './hf/control-server.mjs'

function parseArgs(argv) {
  const command = argv[0] && !argv[0].startsWith('--') ? argv[0] : ''
  const rest = command ? argv.slice(1) : argv
  const flags = new Set()
  const options = {}
  const booleanFlags = new Set(['agent', 'refresh', 'follow', 'auto-ports', 'force-build', 'human', 'include-secrets', 'no-open', 'plain', 'help'])
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index]
    if (!arg.startsWith('--')) continue
    const without = arg.slice(2)
    const eq = without.indexOf('=')
    const key = eq >= 0 ? without.slice(0, eq) : without
    if (booleanFlags.has(key)) {
      flags.add(key)
      if (key === 'no-open') flags.add('no-open')
    } else if (eq >= 0) {
      options[key] = without.slice(eq + 1)
    } else {
      const next = rest[index + 1]
      if (next !== undefined && !next.startsWith('--')) { options[key] = next; index++ }
      else options[key] = true
    }
  }
  return { command, flags, options }
}

function openBrowser(url) {
  if (process.env.NO_OPEN === '1') return false
  try {
    let command
    let args
    if (process.platform === 'win32') { command = 'explorer.exe'; args = [url] }
    else if (process.platform === 'darwin') { command = 'open'; args = [url] }
    else { command = 'xdg-open'; args = [url] }
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', () => {})
    child.unref()
    return true
  } catch { return false }
}

function printJson(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n')
}

function printLogEntry(entry, agent) {
  if (agent) {
    process.stdout.write(JSON.stringify(entry) + '\n')
    return
  }
  const request = entry.requestId ? ` requestId=${entry.requestId}` : ''
  process.stdout.write(`[${entry.time}] [${entry.service}] ${String(entry.level).toUpperCase()} ${entry.message}${request}\n`)
}

function followLogs(core, options, agent) {
  const read = createLogReader(core.store, options)
  return new Promise((resolve, reject) => {
    function stop(error) {
      clearInterval(timer)
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      if (error instanceof Error) reject(error)
      else resolve(EXIT.OK)
    }
    function poll() {
      try {
        for (const entry of read()) printLogEntry(entry, agent)
      } catch (error) { stop(error) }
    }
    const timer = setInterval(poll, 300)
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
    poll()
  })
}

function humanUp(result) {
  const state = result.state
  const snapshot = result.snapshot
  console.log(`${result.reused ? '海风团预览已在运行' : '海风团预览已启动'}  ${state.previewUrl}`)
  console.log(`快照：${snapshot?.id ?? state.snapshotId} · 模式：${state.readOnly ? '真实只读' : '临时调试'}`)
}

async function runInternalSync(core, options) {
  const token = process.env.HF_LOCK_TOKEN
  const profileName = options.profile || process.env.HF_PROFILE
  try {
    await core.runInternalSync({ lockToken: token, profileName })
    return 0
  } catch (error) {
    const hf = toHfError(error)
    try { core.store.appendLog('sync', { level: 'error', message: `同步失败：${hf.message}` }) } catch {}
    process.stderr.write(JSON.stringify(hf.toJSON()) + '\n')
    return hf.code === 'LOCKED' ? EXIT.LOCKED : hf.exitCode ?? EXIT.CONFIG
  }
}

export async function runCli(argv = process.argv.slice(2)) {
  const { command: requested, flags, options } = parseArgs(argv)
  const agent = flags.has('agent')
  const terminal = process.platform === 'win32' || process.env.TERM !== 'dumb'
  const interactive = process.stdin.isTTY && process.stdout.isTTY && terminal && !agent && !flags.has('plain')
  const command = requested === 'tui' && !interactive ? 'status' : requested
  const core = new HfCore()
  try {
    if (options.help || flags.has('help')) {
      console.log(`用法：
  hf                              打开真实预览，在交互终端保留调试台
  hf tui                          仅连接调试台（Ctrl+P 命令 · Q 退出）
  hf --plain                      打开网站后输出文本并退出
  hf --no-open                    启动或复用预览，不自动打开浏览器
  hf ui                           打开可视化控制中心
  hf --agent                      启动/复用服务并输出 JSON（不打开浏览器）
  hf refresh [--agent]            同步真实公开数据并原子切换 latest（不打断旧预览）
  hf status [--agent]             查询状态
  hf logs [--service <api|ssr|gateway|sync|control>] [--follow] [--agent]
  hf down [--agent]               停止服务并清理临时运行副本
  hf doctor [--agent]             环境与真实数据诊断
  兼容旧入口：hf up --agent / hf up --refresh --agent / pnpm preview`)
      return EXIT.OK
    }
    if (interactive && (!command || command === 'tui')) {
      const { runTerminal } = await import('./hf/terminal.mjs')
      return await runTerminal(core, {
        autoStart: !command,
        profileName: options.profile ? String(options.profile) : undefined,
        autoPorts: flags.has('auto-ports') || undefined,
        forceBuild: flags.has('force-build'),
        autoOpen: !flags.has('no-open') && process.env.NO_OPEN !== '1',
        openBrowser,
      })
    }
    if (!command && flags.has('agent')) {
      const profileName = options.profile ? String(options.profile) : undefined
      const result = await core.runUp({ autoPorts: flags.has('auto-ports'), forceBuild: flags.has('force-build'), profileName })
      printJson(core.agentUpPayload(result))
      return EXIT.OK
    }
    if (!command) {
      const profileName = options.profile ? String(options.profile) : undefined
      const result = await core.runUp({ autoPorts: flags.has('auto-ports'), forceBuild: flags.has('force-build'), profileName })
      humanUp(result)
      const profile = core.resolveProfile(profileName).profile
      if (profile.openBrowser && !flags.has('no-open')) openBrowser(result.state.previewUrl)
      return EXIT.OK
    }
    if (command === 'ui') {
      const info = await startControlServer(core, {})
      if (info.alreadyRunning) {
        if (!flags.has('no-open')) openBrowser(info.url)
        console.log(`海风团预览控制中心已在运行  ${info.url}`)
        return EXIT.OK
      }
      if (!flags.has('no-open')) openBrowser(info.url)
      console.log(`海风团预览控制中心已启动  ${info.url}`)
      console.log('关闭浏览器标签页不会停止真实网站；按 Ctrl+C 结束控制中心（预览服务仍在后台运行）。')
      await new Promise((resolve) => {
        const stop = async () => {
          try { await info.close() } catch {}
          resolve()
        }
        process.on('SIGINT', stop)
        process.on('SIGTERM', stop)
      })
      return EXIT.OK
    }
    if (command === 'up') {
      const profileName = options.profile ? String(options.profile) : undefined
      const result = await core.runUp({
        refresh: flags.has('refresh'),
        autoPorts: flags.has('auto-ports'),
        forceBuild: flags.has('force-build'),
        profileName,
      })
      if (agent) { printJson(core.agentUpPayload(result)) }
      else {
        humanUp(result)
        const profile = core.resolveProfile(profileName).profile
        if (profile.openBrowser && !flags.has('no-open')) openBrowser(result.state.previewUrl)
      }
      return EXIT.OK
    }
    if (command === 'refresh') {
      const profileName = options.profile ? String(options.profile) : undefined
      const result = await core.runRefresh({ profileName })
      if (agent) printJson(result)
      else {
        console.log(`新快照已就绪  ${result.snapshotId}`)
        console.log(`差异：新增作品 ${result.diff?.addedBooks ?? 0} · 更新章节 ${result.diff?.updatedChapters ?? 0} · 新增图片 ${result.diff?.addedImages ?? 0} · 移除作品 ${result.diff?.removedBooks ?? 0}`)
        if (result.health?.running) console.log(`旧预览保持可用  ${result.previewUrl}（服务未重启；可在控制中心「高级与诊断」中切换并重启，或执行 hf down 后再次运行 hf）`)
        else console.log(`预览尚未启动，运行 hf 即可打开新快照。`)
      }
      return EXIT.OK
    }
    if (command === 'down') {
      const result = await core.runDown({ profileName: options.profile ? String(options.profile) : undefined })
      if (agent) printJson(result)
      else {
        console.log(`已停止预览服务${result.stopped?.length ? `：${result.stopped.join(', ')}` : ''}`)
        console.log(result.cleanedRun ? '已清理临时运行目录，有效快照保持不变。' : '未运行中的临时目录可保留。')
      }
      return EXIT.OK
    }
    if (command === 'status') {
      const payload = await core.agentStatus()
      if (agent) printJson(payload)
      else {
        const detailed = await core.getStatusDetailed()
        console.log(`状态：${detailed.status} · profile：${detailed.profile} · 快照：${detailed.snapshot?.id ?? '无'}`)
        if (detailed.snapshot) console.log(`数据：${detailed.snapshot.books} 部作品 · ${detailed.snapshot.chapters} 章 · ${detailed.snapshot.images} 张图片`)
        for (const name of ['gateway', 'api', 'ssr']) {
          const svc = detailed.services[name]
          console.log(`${name.toUpperCase()}：${svc?.status ?? 'stopped'} · 端口 ${svc?.port ?? '—'} · PID ${svc?.pid ?? '—'}`)
        }
        if (detailed.runtime?.runId) console.log(`预览：${detailed.previewUrl}`)
        if (detailed.job) console.log(`同步中：${detailed.job.stage}`)
      }
      return EXIT.OK
    }
    if (command === 'logs') {
      const service = options.service ? String(options.service) : undefined
      if (service && !logServices.includes(service)) {
        throw new HfError('CONFIG_INVALID', `未知日志服务：${service}`, { exitCode: 2, recovery: { command: 'hf ui', message: '可选 api / ssr / gateway / sync / control' } })
      }
      const level = options.level ? String(options.level) : undefined
      const requestId = options['request-id'] ?? options.requestId
      const limit = Number(options.limit) || 100
      if (flags.has('follow')) return await followLogs(core, { service, level, requestId, limit: Math.max(1, Math.min(500, limit)) }, agent)
      const entries = core.logs({ service, level, requestId, limit })
      for (const entry of entries) printLogEntry(entry, agent)
      return EXIT.OK
    }
    if (command === 'doctor') {
      const result = await core.doctor()
      if (agent) printJson(result)
      else console.log(result.summary)
      return result.ok ? EXIT.OK : EXIT.CONFIG
    }
    if (command === 'sync') {
      const result = await core.syncNow({ profileName: options.profile ? String(options.profile) : undefined })
      if (agent) printJson({ status: 'ok', snapshot: result.snapshot, diff: result.diff, previousSnapshotId: result.previousSnapshotId, job: result.job })
      else console.log(`同步完成：${result.snapshot.id}（+${result.diff.addedBooks} 作品 / ${result.diff.updatedChapters} 章节 / +${result.diff.addedImages} 图片）`)
      return EXIT.OK
    }
    if (command === 'internal-sync') {
      return await runInternalSync(core, options)
    }
    throw new HfError('INVALID_ACTION', `未知命令：${command}`, { exitCode: 2, recovery: 'hf --help' })
  } catch (error) {
    const hf = error instanceof HfError ? error : toHfError(error)
    if (agent || command === 'internal-sync') {
      if (command !== 'internal-sync') process.stdout.write(JSON.stringify(hf.toJSON()) + '\n')
      else process.stderr.write(JSON.stringify(hf.toJSON()) + '\n')
    } else {
      process.stderr.write(`❌ ${hf.code}：${hf.message}\n`)
      if (hf.recovery) {
        const recovery = typeof hf.recovery === 'string' ? hf.recovery : [hf.recovery.message, hf.recovery.command ? `运行：${hf.recovery.command}` : ''].filter(Boolean).join(' · ')
        if (recovery) process.stderr.write(`恢复建议：${recovery}\n`)
      }
    }
    return hf.exitCode ?? EXIT.CONFIG
  }
}

const invokedPath = (() => {
  if (!process.argv[1]) return ''
  try {
    return pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return pathToFileURL(path.resolve(process.argv[1])).href
  }
})()
if (import.meta.url === invokedPath || process.argv[1]?.endsWith('hf-cli.mjs')) {
  const code = await runCli(process.argv.slice(2))
  process.exitCode = code
}
