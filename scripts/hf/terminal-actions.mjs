import { Worker, parentPort, workerData } from 'node:worker_threads'
import { HfCore } from './core.mjs'
import { HfError, toHfError } from './errors.mjs'
import { redact } from './run-state.mjs'
import { SERVICE_NAMES } from './services.mjs'

export const commands = [
  ['open', '打开网站，未运行时启动'],
  ['open --auto-ports', '端口冲突时自动选用空闲端口'],
  ['status', '服务、端口和运行时间'],
  ['logs', '回到实时日志 · /logs api error'],
  ['search', '搜索日志 · Ctrl+F'],
  ['doctor', '诊断环境、快照和端口'],
  ['restart', '重启全部预览服务'],
  ...SERVICE_NAMES.map(name => ['restart ' + name, '单独重启 ' + name.toUpperCase()]),
  ['build', '强制重建，运行中将重启'],
  ['refresh', '同步公开数据，保留当前预览'],
  ['snapshot', '快照历史与切换'],
  ['stop', '停止预览并清理运行副本'],
  ['help', '键盘与命令帮助'],
  ['quit', '退出调试台，保留服务'],
]

export function progress(event) {
  if (event.type === 'build') return { running: '正在构建页面', done: '页面已构建', failed: '构建失败' }[event.status]
  if (event.type === 'service') return event.name.toUpperCase() + ' · ' + ({ starting: '启动中', healthy: '健康检查通过', stopped: '已停止' }[event.status] ?? event.status)
  if (event.type === 'job') return stageLabel(event.job)
}

export function stageLabel(job) {
  const stage = job?.stages?.find(item => item.id === job.stage)
  return stage?.label ?? '正在同步公开数据'
}

export async function terminalStatus(core, profileName, previous) {
  const probe = await core.serviceManager.probeState({ previous })
  const { state, services, runningCount, healthyCount } = probe
  for (const name of SERVICE_NAMES) {
    if (services[name].status === 'unhealthy' && state.services[name]?.status === 'starting') services[name].status = 'starting'
  }
  const { profile } = core.resolveProfile(profileName ?? (runningCount ? state.profile : undefined))
  const job = core.activeJobInfo(core.store.readSyncJob(), core.store.readLock())
  const active = runningCount ? state.snapshotId : null
  const latest = core.snapshotManager.readLatestPointer(profile)?.id ?? active
  return {
    runId: state.runId,
    running: runningCount > 0, healthy: healthyCount === SERVICE_NAMES.length,
    starting: SERVICE_NAMES.some(name => services[name].status === 'starting'),
    previewUrl: runningCount ? state.previewUrl : null, services,
    readOnly: runningCount ? state.readOnly : profile.runMode === 'readonly',
    profile: runningCount ? state.profile : profile.profile,
    active, latest, pending: active && latest && active !== latest ? latest : null,
    sync: job.active ? stageLabel(job) : null,
  }
}

export function failureMessage(error) {
  const detail = error.details?.invalidSnapshot?.errors?.[0] ?? error.details?.errors?.[0]
  return redact(detail && !error.message.includes(detail) ? error.message + '：' + detail : error.message)
}

export async function performAction(core, command, options) {
  const { profileName, autoPorts, forceBuild, target } = options
  const { profile } = core.resolveProfile(profileName)
  switch (command) {
    case 'up': {
      const result = await core.runUp({ profileName, autoPorts, forceBuild, protectWritable: !options.confirmed })
      return { message: result.reused ? '已连接运行中的预览' : '预览已就绪', url: result.state.previewUrl, open: profile.openBrowser, snapshot: result.state.snapshotId }
    }
    case 'stop':
      await core.runDown({ profileName })
      return { message: '预览已停止，已验证的快照保留' }
    case 'restart':
      if (target) {
        if (!SERVICE_NAMES.includes(target) || !core.store.readState().runId) throw new HfError('SERVICE_NOT_RUNNING', '请先用 /open 启动预览')
        await core.restartService(target)
      } else {
        core.snapshotManager.getCurrent(profile)
        await core.restartAll({ profileName, autoPorts })
      }
      return { message: (target?.toUpperCase() ?? '全部服务') + ' 已重启' }
    case 'build': {
      const result = await core.forceBuild({ profileName, autoPorts })
      return { message: result.restarted ? '已重新构建并重启' : '已重新构建' }
    }
    case 'refresh': {
      const result = await core.runRefresh({ profileName })
      return { message: '同步完成 · 新增 ' + result.diff.addedBooks + ' 部 · 更新 ' + result.diff.updatedChapters + ' 章' + (result.alreadyRunning ? ' · /snapshot 切换' : ' · /open 启动'), snapshot: result.snapshotId }
    }
    case 'snapshot': {
      const snapshots = core.snapshotManager.listSnapshots(profile).map(({ id, current, verified, books, chapters, images, errors }) => ({
        id, current, verified, books, chapters, images, reason: redact(errors?.[0]),
      }))
      return { message: snapshots.length ? 'Enter 切换选中快照' : '暂无快照 · /refresh 同步公开数据', snapshots }
    }
    case 'switch': {
      if (!target || !core.snapshotManager.listSnapshots(profile).some(item => item.verified && item.id === target)) throw new HfError('SNAPSHOT_INVALID', '请选择已验证的快照')
      const result = await core.switchSnapshot(target, { profileName, autoPorts })
      return { message: result.restarted ? '已切换快照并重启' : '已切换快照 · /open 启动', snapshot: target }
    }
    case 'doctor': {
      const result = await core.doctor()
      return { message: result.ok ? '诊断完成' : '诊断发现问题', checks: result.checks.map(item => ({ status: item.status, label: item.label, message: failureMessage(item) })) }
    }
    default: throw new HfError('INVALID_ACTION', '未知调试操作')
  }
}

export function launchAction(command, options, onProgress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { command, options }, execArgv: [], stdout: true, stderr: true })
    worker.stdout.resume()
    worker.stderr.resume()
    worker.on('message', data => {
      if (data.progress) onProgress(data.progress)
      else if (data.error) reject(new HfError(data.error.code, data.error.message, data.error))
      else resolve(data.result)
    })
    worker.once('error', reject)
    worker.once('exit', code => reject(new HfError('SERVICE_FAILED', '调试操作意外退出：' + code)))
  })
}

if (parentPort && workerData?.command) {
  const { command, options } = workerData
  try {
    if (options.profileName) process.env.HF_PROFILE = options.profileName
    const core = new HfCore()
    core.events.subscribe(event => {
      const message = progress(event)
      if (message) parentPort.postMessage({ progress: message })
    })
    const result = await performAction(core, command, options)
    parentPort.postMessage({ result })
  } catch (failure) {
    const error = toHfError(failure)
    parentPort.postMessage({ error: { code: error.code, message: failureMessage(error), exitCode: error.exitCode } })
  }
}
