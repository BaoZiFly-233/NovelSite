import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

import { HfError } from './errors.mjs'
import {
  ConfigStore,
  REPO_ROOT,
  gitCommit,
  mergeProfileSave,
  normalizeConfig,
  profileToPublic,
  runtimeDir,
  validateProfile,
  maskProfileForExport,
  defaultProfile,
} from './config.mjs'
import { EventBus } from './events.mjs'
import { RunStateStore, isPidAlive } from './run-state.mjs'
import { SnapshotManager } from './snapshots.mjs'
import { ServiceManager, SERVICE_NAMES } from './services.mjs'
import { runDoctor } from './doctor.mjs'

function snapshotSummaryOf(record) {
  if (!record) return null
  return {
    id: record.id,
    verified: !!record.verified,
    verifiedAt: record.verifiedAt ?? null,
    syncedAt: record.syncedAt ?? record.createdAt ?? null,
    createdAt: record.createdAt ?? null,
    origin: record.origin ?? null,
    codeCommit: record.codeCommit ?? null,
    books: Number(record.books ?? 0),
    chapters: Number(record.chapters ?? 0),
    images: Number(record.images ?? 0),
    schemaVersion: record.schemaVersion ?? null,
    librarySha256: record.librarySha256 ?? null,
    hasManifest: !!record.hasManifest,
    legacy: !record.hasManifest,
    source: record.hasManifest ? 'managed-snapshot' : 'legacy-migrated',
    fallbackFrom: record.fallbackFrom ?? null,
    offline: true,
    errors: record.errors ?? [],
  }
}

export class HfCore {
  constructor({ store, configStore, events } = {}) {
    this.store = store ?? new RunStateStore({ dir: runtimeDir() })
    this.configStore = configStore ?? new ConfigStore({ store: this.store })
    this.events = events ?? new EventBus()
    this.snapshotManager = new SnapshotManager({
      store: this.store,
      emit: (type, payload) => this.emit(type, payload),
      getRuntimeState: () => this.store.readState(),
      onRestartServices: async () => { await this.restartServicesLocked() },
    })
    this.serviceManager = new ServiceManager({
      store: this.store,
      snapshotManager: this.snapshotManager,
      configStore: this.configStore,
      emit: (type, payload) => this.emit(type, payload),
    })
  }

  emit(type, payload = {}) {
    return this.events.emit(type, payload)
  }

  resolveProfile(name) {
    const active = this.configStore.active()
    if (!name) return { ...active, profileName: active.activeProfile }
    const profile = active.config.profiles[name]
    if (!profile) {
      throw new HfError('CONFIG_INVALID', `profile 不存在：${name}`, { exitCode: 2, httpStatus: 404, recovery: 'hf ui' })
    }
    return { config: active.config, activeProfile: name, profile, profileName: name }
  }

  async withLock(operation, fn) {
    const lock = this.store.acquireLock(operation)
    try { return await fn(lock) } finally { lock.release() }
  }

  async startServicesLocked(profile, options = {}) {
    const state = this.store.readState()
    const current = this.snapshotManager.getCurrent(profile)
    const running = Object.values(state.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
    if (running) {
      const probe = await this.serviceManager.probeState()
      const code = this.serviceManager.codeSignature()
      const sameProfile = state.profile === profile.profile
      const sameMode = (state.readOnly ?? false) === (profile.runMode === 'readonly')
      const sameCode = !code.stale && state.codeCommit === code.codeCommit && state.buildMtime === code.buildMtime
      if (sameProfile && sameMode && sameCode && !options.forceRestart && probe.healthyCount === SERVICE_NAMES.length && probe.runningCount === SERVICE_NAMES.length) {
        const activeRecord = (current.snapshots ?? []).find(item => item.id === state.snapshotId && item.verified)
          ?? (current.id === state.snapshotId ? current : null)
          ?? current
        const reusedState = { ...probe.state, services: probe.services }
        return { state: reusedState, snapshot: activeRecord, reused: true }
      }
      await this.serviceManager.stopAll({ cleanup: true })
    } else if (state.runId || Object.values(state.services ?? {}).some(service => service?.pid)) {
      await this.serviceManager.stopAll({ cleanup: true })
    }
    const started = await this.serviceManager.start(profile, options)
    const code = this.serviceManager.codeSignature()
    const enriched = {
      ...started,
      snapshotId: current.id,
      profile: profile.profile,
      readOnly: profile.runMode === 'readonly',
      codeCommit: code.codeCommit,
      buildMtime: code.buildMtime,
      ports: started.ports,
      previewUrl: started.previewUrl,
      apiUrl: started.apiUrl,
    }
    this.store.writeState({ ...this.store.readState(), ...enriched })
    return { state: enriched, snapshot: current, reused: false }
  }

  async restartServicesLocked(profile = null) {
    const active = profile ? { profile } : this.configStore.active()
    const currentState = this.store.readState()
    const hadServices = currentState.runId || Object.values(currentState.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
    await this.serviceManager.stopAll({ cleanup: true })
    if (!hadServices) {
      // 同步任务在未运行预览时只需切换快照，不必强行启动服务。
      return { skipped: true }
    }
    return this.startServicesLocked(active.profile, {})
  }

  async runUp(options = {}) {
    return this.withLock(options.lockHeld ? 'up' : 'up', async () => {
      const { profile, profileName } = this.resolveProfile(options.profileName)
      validateProfile(profile)
      if (options.refresh) {
        await this.snapshotManager.sync(profile, { restartServices: false })
      }
      const result = await this.startServicesLocked(profile, {
        autoPorts: options.autoPorts,
        forceBuild: options.forceBuild,
        forceRestart: !!options.refresh,
      })
      return { ...result, profileName }
    })
  }

  agentUpPayload(result) {
    const services = {}
    for (const name of SERVICE_NAMES) {
      const service = result.state.services?.[name]
      services[name] = {
        status: service?.status ?? 'healthy',
        port: Number(service?.port ?? result.state.ports?.[name]),
        pid: service?.pid ?? null,
      }
    }
    const snapshot = result.snapshot
    return {
      schemaVersion: 1,
      status: 'ready',
      alreadyRunning: result.reused === true,
      profile: result.profileName,
      snapshotId: snapshot?.id ?? result.state.snapshotId,
      origin: snapshot?.origin ?? 'https://haifengtuan.com',
      previewUrl: result.state.previewUrl,
      apiUrl: result.state.apiUrl,
      services,
      runtime: {
        readOnly: result.state.readOnly,
        runId: result.state.runId,
      },
    }
  }

  async runRefresh(options = {}) {
    return this.withLock('refresh', async () => {
      const { profile, profileName } = this.resolveProfile(options.profileName)
      validateProfile(profile)
      const syncResult = await this.snapshotManager.sync(profile, { restartServices: false })
      const state = this.store.readState()
      const probe = await this.serviceManager.probeState()
      const running = probe.runningCount > 0
      const healthy = probe.runningCount === SERVICE_NAMES.length && probe.healthyCount === SERVICE_NAMES.length
      const previewUrl = state.previewUrl ?? `http://127.0.0.1:${state.ports?.gateway ?? profile.ports?.gateway ?? 6034}`
      return {
        status: 'ready',
        profile: profileName,
        snapshotId: syncResult.snapshot.id,
        previousSnapshotId: syncResult.previousSnapshotId,
        diff: syncResult.diff,
        previewUrl,
        activeSnapshotId: running ? state.snapshotId ?? null : null,
        restarted: false,
        newSnapshotReady: true,
        alreadyRunning: running,
        health: { running, healthy, checkedAt: new Date().toISOString() },
        services: Object.fromEntries(SERVICE_NAMES.map(name => {
          const service = probe.services[name]
          return [name, { status: service?.status ?? 'stopped', port: service?.port ?? state.ports?.[name] ?? profile.ports?.[name] ?? null, pid: service?.pid ?? null }]
        })),
        snapshot: syncResult.snapshot,
        job: syncResult.job,
      }
    })
  }

  async runDown(options = {}) {
    return this.withLock('down', async () => {
      const stateBefore = this.store.readState()
      const stoppedResult = await this.serviceManager.stopAll({ cleanup: true })
      let removedRuns = 0
      try {
        const result = await this.serviceManager.cleanupRuns()
        removedRuns = result.removedRuns
      } catch {}
      this.store.cleanupTmp()
      const { profileName } = this.resolveProfile(options.profileName)
      // 仅返回实际发现并尝试停止的服务，不把从未启动的服务算作已停止。
      const actualStopped = stoppedResult.stopped
      return {
        status: 'stopped',
        profile: profileName,
        snapshotId: stateBefore.snapshotId ?? null,
        runId: stoppedResult.runId ?? null,
        stopped: actualStopped,
        cleanedRun: !!stoppedResult.cleanedRun || removedRuns > 0 || !stateBefore.runId,
        services: Object.fromEntries(SERVICE_NAMES.map(name => [name, 'stopped'])),
      }
    })
  }

  async restartAll(options = {}) {
    return this.withLock('restart', async () => {
      const { profile, profileName } = this.resolveProfile(options.profileName)
      validateProfile(profile)
      await this.serviceManager.stopAll({ cleanup: true })
      try { await this.serviceManager.cleanupRuns() } catch {}
      const result = await this.serviceManager.start(profile, { forceBuild: options.forceBuild, autoPorts: options.autoPorts })
      const enriched = { ...result, profile: profile.profile, readOnly: profile.runMode === 'readonly' }
      this.store.writeState({ ...this.store.readState(), ...enriched })
      const snapshot = this.snapshotManager.getCurrent(profile)
      return { ...enriched, snapshot, profileName }
    })
  }

  async restartService(name) {
    return this.withLock('service-restart', async () => {
      const { profile } = this.resolveProfile()
      const state = this.store.readState()
      const anyRunning = Object.values(state.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
      if (!anyRunning && !state.runId) {
        const result = await this.startServicesLocked(profile, {})
        return { ...result.state, restarted: name, startedAll: true }
      }
      const result = await this.serviceManager.restartService(name)
      return result?.state ?? this.store.readState()
    })
  }

  async stopService(name) {
    return this.withLock('service-stop', async () => {
      const result = await this.serviceManager.stopService(name)
      return result.state
    })
  }

  async startService(name) {
    return this.withLock('service-start', async () => {
      const { profile } = this.resolveProfile()
      const state = this.store.readState()
      const anyRunning = Object.values(state.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
      if (!anyRunning && !state.runId) {
        const result = await this.startServicesLocked(profile, {})
        return result.state
      }
      const result = await this.serviceManager.startService(name, profile)
      return result?.state ?? this.store.readState()
    })
  }

  async startBackgroundSync(options = {}) {
    const { profile, profileName } = this.resolveProfile(options.profileName)
    validateProfile(profile)
    const lock = this.store.acquireLock('snapshot-sync')
    let previous = null
    try { previous = this.snapshotManager.getCurrent(profile) } catch { previous = null }
    const startedAt = new Date().toISOString()
    const initial = {
      id: `sync_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
      type: 'snapshot-sync',
      status: 'running',
      pid: lock.data.pid,
      stage: 'queued',
      stages: [
        ['catalog', '读取公开作品目录'],
        ['download', '元数据与章节下载完成'],
        ['images', '图片与 hash 校验完成'],
        ['import', '导入新的 library.db'],
        ['validate', 'integrity_check / foreign_key_check'],
        ['switch', '原子切换 latest'],
        ['restart', '重启预览服务'],
      ].map(([id, label]) => ({ id, label, status: 'pending' })),
      startedAt,
      finishedAt: null,
      currentSnapshot: previous?.id ?? null,
      result: null,
      error: null,
    }
    this.store.writeSyncJob(initial)
    this.emit('job', { job: initial })
    let logFd
    try {
      logFd = openSync(this.store.logPath('sync'), 'a')
      const child = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts/hf-cli.mjs'), 'internal-sync', '--profile', profileName], {
        cwd: REPO_ROOT,
        env: { ...process.env, HF_HOME: this.store.dir, HF_PROFILE: profileName, HF_LOCK_TOKEN: lock.token },
        detached: true,
        windowsHide: true,
        stdio: ['ignore', logFd, logFd],
      })
      try { closeSync(logFd) } catch {}
      child.unref()
      if (!child.pid) throw new Error('无法启动同步进程')
      this.store.setLockPid(lock.token, child.pid)
      this.store.writeSyncJob({ ...initial, pid: child.pid })
      this.emit('job', { job: { ...initial, pid: child.pid } })
      return { status: 'accepted', job: { ...initial, pid: child.pid } }
    } catch (error) {
      if (logFd !== undefined) try { closeSync(logFd) } catch {}
      lock.release()
      this.store.writeSyncJob({ ...initial, status: 'failed', finishedAt: new Date().toISOString(), error: { code: 'SYNC_FAILED', message: error.message } })
      throw new HfError('SYNC_FAILED', `无法启动后台同步任务：${error.message ?? error}`, { exitCode: 3, recovery: 'hf logs --agent' })
    }
  }

  async syncNow(options = {}) {
    return this.withLock('snapshot-sync', async () => {
      const { profile } = this.resolveProfile(options.profileName)
      validateProfile(profile)
      return this.snapshotManager.sync(profile, { restartServices: false })
    })
  }

  async runInternalSync({ lockToken, profileName } = {}) {
    let lock = null
    try {
      if (lockToken) lock = this.store.adoptLock(lockToken, 'snapshot-sync')
      else lock = this.store.acquireLock('snapshot-sync')
      const { profile } = this.resolveProfile(profileName)
      validateProfile(profile)
      return await this.snapshotManager.sync(profile, { restartServices: false })
    } catch (error) {
      if (!this.store.readSyncJob() || this.store.readSyncJob()?.status === 'running') {
        try {
          const job = this.store.readSyncJob() ?? {}
          const hf = error instanceof HfError ? error : new HfError('SYNC_FAILED', error.message ?? String(error), { exitCode: 2 })
          const failedId = job.failedId ?? `hf-failed-${randomBytes(3).toString('hex')}`
          this.store.writeSyncJob({ ...job, id: job.id ?? failedId, type: 'snapshot-sync', status: 'failed', finishedAt: new Date().toISOString(), error: hf.toJSON() })
          if (!job.failedId) {
            this.store.appendHistory({ id: failedId, snapshotId: failedId, status: 'failed', finishedAt: new Date().toISOString(), error: { code: hf.code, message: hf.message }, currentSnapshot: job.currentSnapshot ?? null })
          }
        } catch {}
      }
      throw error
    } finally {
      if (lock) lock.release()
    }
  }

  async verifySnapshot(id, options = {}) {
    const { profile } = this.resolveProfile(options.profileName)
    const target = id || this.snapshotManager.getCurrent(profile).id
    return this.snapshotManager.verifySnapshot(profile, target, { force: options.force !== false })
  }

  async switchSnapshot(id, options = {}) {
    return this.withLock('switch-snapshot', async () => {
      const { profile, profileName } = this.resolveProfile(options.profileName)
      const state = this.store.readState()
      const running = Object.values(state.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
      const { verification, pointer } = this.snapshotManager.activate(profile, id, { reason: options.reason ?? 'switch' })
      let restarted = false
      if (running && options.restart !== false) {
        await this.restartServicesLocked(profile)
        restarted = true
      }
      const snapshot = this.snapshotManager.getSnapshotSummary(profile, verification)
      return { status: 'ok', profile: profileName, snapshot, pointer, restarted }
    })
  }

  async rollbackSnapshot(options = {}) {
    return this.withLock('rollback-snapshot', async () => {
      const { profile, profileName } = this.resolveProfile(options.profileName)
      const state = this.store.readState()
      const running = Object.values(state.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
      const result = this.snapshotManager.rollback(profile)
      let restarted = false
      if (running && options.restart !== false) {
        await this.restartServicesLocked(profile)
        restarted = true
      }
      return { status: 'ok', profile: profileName, ...result, restarted }
    })
  }

  async deleteTemporaryRuns() {
    return this.withLock('cleanup-runs', async () => {
      const result = await this.serviceManager.cleanupRuns()
      this.store.cleanupTmp()
      return { status: 'ok', ...result }
    })
  }

  async forceBuild(options = {}) {
    return this.withLock('build', async () => {
      const { profile, profileName } = this.resolveProfile(options.profileName)
      const state = this.store.readState()
      const running = Object.values(state.services ?? {}).some(service => service?.pid && isPidAlive(service.pid))
      const build = await this.serviceManager.ensureBuild(profile, { force: true })
      let restarted = false
      if (running && options.restart !== false) {
        await this.restartServicesLocked(profile)
        restarted = true
      }
      return { status: 'ok', profile: profileName, built: build.built, restarted }
    })
  }

  async snapshotDetail(options = {}) {
    const { profile } = this.resolveProfile(options.profileName)
    return this.snapshotManager.getDetail(profile, options.id)
  }

  async updateConfig(payload = {}) {
    return this.withLock('config', async () => {
      const action = payload.action ?? 'save'
      let config
      if (action === 'save') {
        const name = payload.profileName || payload.values?.profile || this.configStore.active().activeProfile
        const current = this.configStore.load()
        const existingBase = current.profiles[name] ?? defaultProfile(name)
        const incoming = { ...(payload.values ?? {}), profile: name }
        const merged = mergeProfileSave(existingBase, incoming)
        validateProfile(merged)
        current.profiles[name] = merged
        if (payload.active !== false && payload.setActive) current.activeProfile = name
        config = this.configStore.save(current)
      } else if (action === 'create') {
        const name = String(payload.name ?? '').trim()
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,40}$/.test(name)) throw new HfError('CONFIG_INVALID', 'profile 名称不合法', { exitCode: 2, httpStatus: 400 })
        const current = this.configStore.load()
        if (current.profiles[name]) throw new HfError('SNAPSHOT_EXISTS', `profile 已存在：${name}`, { exitCode: 2, httpStatus: 409 })
        const sourceName = payload.from || current.activeProfile
        const copy = mergeProfileSave(defaultProfile(name), { ...current.profiles[sourceName], profile: name })
        copy.profile = name
        validateProfile(copy)
        current.profiles[name] = copy
        if (payload.setActive) current.activeProfile = name
        config = this.configStore.save(current)
      } else if (action === 'import') {
        const raw = payload.profileData ?? payload.profile
        const rawProfile = raw && typeof raw === 'object' && raw.profile && typeof raw.profile === 'object' ? raw.profile : raw
        const name = String(payload.name || (typeof rawProfile?.profile === 'string' ? rawProfile.profile : 'imported')).trim() || 'imported'
        const imported = this.configStore.importProfile(raw, { name, active: !!payload.setActive })
        config = imported
      } else if (action === 'reset') {
        const name = payload.profileName || this.configStore.active().activeProfile
        this.configStore.resetProfile(name)
        config = this.configStore.load()
      } else if (action === 'setActive') {
        config = this.configStore.setActive(String(payload.profileName ?? payload.name ?? ''))
      } else if (action === 'export') {
        const name = payload.profileName || this.configStore.active().activeProfile
        return { status: 'ok', export: this.configStore.exportProfile(name, !!payload.includeSecrets) }
      } else {
        throw new HfError('INVALID_ACTION', `不支持的配置操作：${action}`, { exitCode: 2, httpStatus: 400 })
      }
      this.emit('config', { activeProfile: config.activeProfile })
      return { status: 'ok', config: this.configSnapshot() }
    })
  }

  configSnapshot() {
    const active = this.configStore.active()
    const profiles = {}
    for (const name of Object.keys(active.config.profiles)) profiles[name] = profileToPublic(active.config.profiles[name])
    return {
      activeProfile: active.activeProfile,
      profiles,
      secretsMasked: true,
      meta: {
        runtimeDir: this.store.dir,
        repoRoot: REPO_ROOT,
        snapshotDir: active.profile.snapshotDir,
        resolvedSnapshotDir: this.snapshotManager.rootFor(active.profile),
        gitCommit: gitCommit(),
      },
    }
  }

  exportProfile(name, includeSecrets = false) {
    return this.configStore.exportProfile(name, includeSecrets)
  }

  activeJobInfo(job, lock) {
    const jobRunning = job?.status === 'running' && (job.pid ? isPidAlive(Number(job.pid)) : false)
    const lockRunning = lock?.operation === 'snapshot-sync' && isPidAlive(Number(lock.pid))
    if (jobRunning || lockRunning) {
      return {
        active: true,
        type: 'snapshot-sync',
        id: job?.id ?? null,
        stage: job?.stage ?? 'queued',
        stages: job?.stages ?? [],
        status: 'running',
        startedAt: job?.startedAt ?? lock?.createdAt ?? null,
        currentSnapshot: job?.currentSnapshot ?? null,
        pid: job?.pid ?? lock?.pid ?? null,
      }
    }
    if (job && job.status === 'running' && !jobRunning) {
      return {
        active: false,
        job: { ...job, status: 'failed', finishedAt: job.finishedAt ?? new Date().toISOString(), error: job.error ?? { status: 'error', code: 'SYNC_FAILED', message: '同步进程已异常退出', recovery: 'hf refresh --agent' } },
      }
    }
    return { active: false, job: job ?? null }
  }

  snapshotHighlights(record, previewUrl) {
    if (!record?.dir) return []
    const dbFile = path.join(record.dir, 'library.db')
    if (!existsSync(dbFile)) return []
    try {
      const db = new DatabaseSync(dbFile, { readOnly: true })
      try {
        return db.prepare('SELECT id, title, author, cover_url AS coverUrl, format, updated_at AS updatedAt FROM books ORDER BY updated_at DESC LIMIT 6').all().map(row => ({
          id: row.id,
          title: row.title,
          author: row.author,
          format: row.format,
          updatedAt: row.updatedAt,
          coverUrl: row.coverUrl ? (String(row.coverUrl).startsWith('http') ? row.coverUrl : `${previewUrl}${row.coverUrl}`) : null,
        }))
      } finally { db.close() }
    } catch { return [] }
  }

  async getStatusDetailed() {
    const active = this.configStore.active()
    const profile = active.profile
    const state = this.store.readState()
    const probe = await this.serviceManager.probeState()
    const job = this.store.readSyncJob()
    const lock = this.store.readLock()
    const jobInfo = this.activeJobInfo(job, lock)
    let snapshots = []
    try { snapshots = this.snapshotManager.listSnapshots(profile) } catch {}
    let currentRecord = null
    const runningAny = probe.runningCount > 0
    if (runningAny && state.snapshotId) currentRecord = snapshots.find(item => item.id === state.snapshotId && item.verified) ?? null
    const latestPointer = this.snapshotManager.readLatestPointer(profile)
    const pointerRecord = latestPointer?.id ? snapshots.find(item => item.id === latestPointer.id) : null
    const fallbackFrom = pointerRecord && !pointerRecord.verified ? { id: pointerRecord.id, errors: pointerRecord.errors ?? [] } : null
    if (!currentRecord && pointerRecord?.verified) currentRecord = pointerRecord
    if (!currentRecord) currentRecord = snapshots.find(item => item.verified) ?? null
    let currentSnapshot = currentRecord ? snapshotSummaryOf({ ...currentRecord, fallbackFrom: fallbackFrom ?? undefined }) : null
    if (!currentSnapshot) {
      try { currentSnapshot = this.snapshotManager.getSnapshotSummary(profile) } catch {}
    }
    const latestRecord = pointerRecord?.verified ? pointerRecord : currentRecord
    let pendingSnapshot = null
    if (runningAny && latestRecord && state.snapshotId && latestRecord.id !== state.snapshotId) {
      let diff = null
      try { diff = this.snapshotManager.compareSnapshots(profile, latestRecord.id, state.snapshotId) } catch {}
      pendingSnapshot = {
        id: latestRecord.id,
        previousSnapshotId: state.snapshotId,
        diff,
        snapshot: snapshotSummaryOf(latestRecord),
        readyAt: latestRecord.verifiedAt ?? latestRecord.createdAt ?? null,
      }
    }
    const history = this.store.readHistory()
    const failedHistory = history.filter(entry => entry.status === 'failed' && !snapshots.some(snapshot => snapshot.id === entry.id || snapshot.id === entry.snapshotId))
    const lastSuccess = history.find(entry => entry.status === 'success') ?? null
    const lastFailed = history.find(entry => entry.status === 'failed') ?? null
    let fallbackDiff = lastSuccess?.diff ?? null
    let fallbackDiffFrom = lastSuccess?.previousSnapshotId ?? null
    if (!fallbackDiff && currentRecord) {
      const previousVerified = snapshots.find(item => item.verified && item.id !== currentRecord.id)
      if (previousVerified) {
        try {
          fallbackDiff = this.snapshotManager.compareSnapshots(profile, currentRecord.id, previousVerified.id)
          fallbackDiffFrom = previousVerified.id
        } catch {}
      }
    }
    const snapshotsPublic = snapshots.map(item => ({
      ...snapshotSummaryOf(item),
      dir: item.dir,
      current: !!item.current,
      active: runningAny ? item.id === state.snapshotId : item.id === (currentRecord?.id ?? null),
      canRollback: !!item.canRollback,
      verified: !!item.verified,
      errors: item.errors ?? [],
      imageRefs: item.imageRefs ?? 0,
      unresolvedParagraphs: item.unresolvedParagraphs ?? 0,
      foreignKeyErrors: item.foreignKeyErrors ?? 0,
      integrity: item.integrity ?? null,
      uploadFiles: item.uploadFiles ?? item.images ?? 0,
    }))
    const ports = state.ports ?? profile.ports ?? null
    const services = {}
    for (const name of SERVICE_NAMES) {
      const service = probe.services[name]
      services[name] = {
        ...service,
        port: service.port ?? ports?.[name] ?? null,
        healthUrl: service.healthUrl ?? (ports?.[name] ? this.serviceManager.healthUrl(name, ports[name]) : null),
      }
    }
    let overall = 'stopped'
    if (jobInfo.active) overall = 'busy'
    else if (probe.runningCount === 0) overall = 'stopped'
    else if (probe.healthyCount === SERVICE_NAMES.length && probe.runningCount === SERVICE_NAMES.length) overall = 'healthy'
    else overall = 'degraded'
    const build = this.serviceManager.buildArtifacts()
    const previewUrl = state.previewUrl ?? `http://127.0.0.1:${ports?.gateway ?? 6034}`
    return {
      status: overall,
      profile: active.activeProfile,
      snapshot: currentSnapshot,
      latestSnapshotId: latestRecord?.id ?? null,
      activeSnapshotId: runningAny ? state.snapshotId ?? null : null,
      pendingSnapshot,
      previewHighlights: this.snapshotHighlights(currentRecord, previewUrl),
      services,
      previewUrl,
      apiUrl: state.apiUrl ?? `http://127.0.0.1:${ports?.gateway ?? 6034}/api/v1`,
      runtime: {
        readOnly: state.readOnly ?? (profile.runMode === 'readonly'),
        runId: state.runId ?? null,
        startedAt: state.startedAt ?? null,
        ports,
        runDir: state.runDir ?? null,
        offline: true,
        build: { built: build.built, stale: build.stale, mode: profile.buildMode },
      },
      job: jobInfo.active ? {
        type: 'snapshot-sync',
        id: jobInfo.id,
        stage: jobInfo.stage,
        stages: jobInfo.stages,
        status: 'running',
        startedAt: jobInfo.startedAt,
        currentSnapshot: jobInfo.currentSnapshot ?? state.snapshotId ?? currentSnapshot?.id ?? null,
        pid: jobInfo.pid,
      } : null,
      lastJob: job && !jobInfo.active ? job : null,
      syncHistory: {
        snapshots: snapshotsPublic,
        failed: failedHistory,
        lastSuccess,
        lastFailed,
        lastSyncFailed: history[0]?.status === 'failed' ? history[0] : null,
        diff: fallbackDiff,
        diffFrom: fallbackDiff ? fallbackDiffFrom : null,
        diffTo: fallbackDiff ? currentRecord?.id ?? null : null,
      },
      lock: lock ? { operation: lock.operation, pid: lock.pid, createdAt: lock.createdAt } : null,
      profileConfig: profileToPublic(profile),
      configMeta: {
        runtimeDir: this.store.dir,
        repoRoot: REPO_ROOT,
        snapshotDir: profile.snapshotDir,
        resolvedSnapshotDir: this.snapshotManager.rootFor(profile),
        gitCommit: gitCommit(),
      },
    }
  }

  async agentStatus() {
    const detailed = await this.getStatusDetailed()
    const services = Object.fromEntries(SERVICE_NAMES.map(name => {
      const service = detailed.services[name] ?? {}
      return [name, { status: service.status ?? 'stopped', port: service.port ?? null, pid: service.pid ?? null }]
    }))
    const snapshot = detailed.snapshot ? {
      id: detailed.snapshot.id,
      origin: detailed.snapshot.origin,
      verified: detailed.snapshot.verified,
      verifiedAt: detailed.snapshot.verifiedAt,
      books: detailed.snapshot.books,
      chapters: detailed.snapshot.chapters,
      images: detailed.snapshot.images,
    } : null
    let status = 'notRunning'
    if (detailed.job) status = 'syncing'
    else if (detailed.lock && ['build', 'up', 'restart', 'refresh', 'switch-snapshot', 'rollback-snapshot'].includes(detailed.lock.operation) && detailed.runtime.runId) status = 'building'
    else if (detailed.runtime.runId && detailed.services && SERVICE_NAMES.every(name => detailed.services[name]?.status === 'healthy')) status = 'running'
    else if (detailed.runtime.runId && SERVICE_NAMES.some(name => detailed.services[name]?.pid || detailed.services[name]?.status === 'unhealthy')) status = 'error'
    else status = 'notRunning'
    return {
      status,
      profile: detailed.profile,
      snapshot,
      latestSnapshotId: detailed.latestSnapshotId,
      activeSnapshotId: detailed.activeSnapshotId,
      services,
      previewUrl: detailed.previewUrl,
      apiUrl: detailed.apiUrl,
      ...(detailed.job ? { job: { type: detailed.job.type, stage: detailed.job.stage, currentSnapshot: detailed.job.currentSnapshot, startedAt: detailed.job.startedAt } } : {}),
      ...(detailed.pendingSnapshot ? { pendingSnapshot: { id: detailed.pendingSnapshot.id, previousSnapshotId: detailed.pendingSnapshot.previousSnapshotId, diff: detailed.pendingSnapshot.diff } } : {}),
    }
  }

  logs(options = {}) {
    return this.store.readLogs(options)
  }

  async doctor() {
    return runDoctor(this)
  }
}
