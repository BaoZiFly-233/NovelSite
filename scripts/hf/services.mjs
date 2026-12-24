import { spawn, spawnSync } from 'node:child_process'
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

import { HfError } from './errors.mjs'
import { REPO_ROOT, gitCommit } from './config.mjs'
import { isPidAlive } from './run-state.mjs'
import { localAccounts, restoreReaders, saveReaders } from './preview-accounts.mjs'

const HOST = '127.0.0.1'
const SERVICE_NAMES = ['gateway', 'api', 'ssr']

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }

export async function checkPortFree(port) {
  return new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, HOST, () => server.close(() => resolve(true)))
  })
}

async function reserveTriple(ports) {
  const servers = []
  try {
    for (const port of ports) {
      await new Promise((resolve, reject) => {
        const server = createServer()
        server.once('error', (error) => reject(error))
        server.listen(port, HOST, () => { servers.push({ port, server }); resolve() })
      })
    }
    return {
      ports: [...ports],
      closePort(port) {
        const index = servers.findIndex(item => item.port === port)
        if (index < 0) return Promise.resolve()
        const [{ server }] = servers.splice(index, 1)
        return new Promise((resolve) => {
          try { server.close(() => resolve()) } catch { resolve() }
        })
      },
      release() {
        while (servers.length) {
          const { server } = servers.pop()
          try { server.close() } catch {}
        }
      },
    }
  } catch (error) {
    while (servers.length) {
      const { server } = servers.pop()
      try { server.close() } catch {}
    }
    throw error
  }
}

export function findPortOwner(port) {
  try {
    if (process.platform === 'win32') {
      const result = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 2500, maxBuffer: 8 * 1024 * 1024 })
      if (result.status !== 0) return null
      for (const line of result.stdout.split(/\r?\n/)) {
        if (!line.includes('LISTENING')) continue
        if (!new RegExp(`(?:127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::\\]|\\[::1\\]):${port}\\s`).test(line)) continue
        const columns = line.trim().split(/\s+/)
        const pid = Number(columns[columns.length - 1])
        if (Number.isInteger(pid) && pid > 0) return pid
      }
      return null
    }
    const lsof = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8', timeout: 2000 })
    if (lsof.status === 0) {
      const pid = Number(lsof.stdout.trim().split(/\s+/)[0])
      if (Number.isInteger(pid) && pid > 0) return pid
    }
    const ss = spawnSync('ss', ['-ltnp'], { encoding: 'utf8', timeout: 2000 })
    if (ss.status === 0) {
      const match = new RegExp(`:${port}\\s.*pid=(\\d+)`).exec(ss.stdout)
      if (match) return Number(match[1])
    }
  } catch {}
  return null
}

async function findAutoPorts(start = 6100) {
  for (let base = start; base <= 6900; base++) {
    const ports = [base, base + 1, base + 2]
    if (await Promise.all(ports.map(checkPortFree)).then(values => values.every(Boolean))) return ports
  }
  throw new HfError('PORT_IN_USE', '没有可用的连续三个端口（6100-6900）', { exitCode: 3, recovery: 'hf --agent --auto-ports' })
}

function portConflictError(port, suggested = [6100, 6101, 6102]) {
  const owner = findPortOwner(port)
  const ownerText = owner ? `PID ${owner}` : '未知进程'
  return new HfError('PORT_IN_USE', `${port} 已被 ${ownerText} 使用`, {
    exitCode: 3,
    httpStatus: 409,
    recovery: 'hf --agent --auto-ports',
    details: { port, pid: owner, suggestedPorts: suggested },
  })
}

function sourceChangedDir(dir, since) {
  if (!existsSync(dir)) return false
  const stack = [dir]
  while (stack.length) {
    const current = stack.pop()
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.isFile()) {
        try { if (statSync(full).mtimeMs > since) return true } catch {}
      }
    }
  }
  return false
}

async function runCapture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? REPO_ROOT,
      env: options.env ?? process.env,
      shell: options.shell ?? false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    const append = (chunk) => {
      output += chunk.toString('utf8')
      if (output.length > 200_000) output = output.slice(-200_000)
      if (options.onOutput) options.onOutput(chunk.toString('utf8'))
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    const timer = setTimeout(() => {
      if (process.platform === 'win32' && child.pid) {
        try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 3000 }) } catch {}
      }
      child.kill('SIGKILL')
      reject(new Error('命令执行超时'))
    }, options.timeoutMs ?? 240_000)
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('exit', code => {
      clearTimeout(timer)
      resolve({ code: code ?? 1, output })
    })
  })
}

function getSecret(store, name) {
  const file = path.join(store.dir, name)
  if (existsSync(file)) {
    const value = readFileSync(file, 'utf8').trim()
    if (value) return value
  }
  const value = randomBytes(24).toString('base64url')
  try { writeFileSync(file, value + '\n', { mode: 0o600 }) } catch {}
  return value
}

export class ServiceManager {
  constructor({ store, snapshotManager, configStore, emit } = {}) {
    this.store = store
    this.snapshotManager = snapshotManager
    this.configStore = configStore
    this.emit = typeof emit === 'function' ? emit : () => {}
  }

  activeProfile() {
    return this.configStore.active()
  }

  buildEnv(profile, snapshot, runDir, ports, runId) {
    const custom = profile.advanced?.customEnvFile ? this.configStore.readEnvFile(profile.advanced.customEnvFile).env : {}
    const previewBase = `http://${HOST}:${ports.gateway}`
    const publicSiteUrl = profile.advanced?.publicSiteUrl?.trim() || previewBase
    const publicApiUrl = profile.advanced?.publicApiUrl?.trim() || previewBase
    const corsOrigins = profile.advanced?.corsOrigins?.trim() || previewBase
    const apiUrl = `http://${HOST}:${ports.api}`
    const anonSecret = profile.advanced?.anonCacheSecret || getSecret(this.store, 'anon-cache-secret')
    const common = {
      ...process.env,
      ...custom,
      HF_RUN_ID: runId,
      LOG_LEVEL: profile.logLevel,
    }
    const apiEnv = {
      ...common,
      NODE_ENV: 'production',
      HOST,
      PORT: String(ports.api),
      DB_FILE: path.join(runDir, 'library.db'),
      UPLOAD_DIR: path.join(runDir, 'uploads'),
      BACKUP_DIR: path.join(runDir, 'backups'),
      AUTO_SEED: 'false',
      ALLOW_DEMO_LOGIN: 'false',
      HF_PREVIEW_ACCOUNTS: localAccounts(profile) ? 'local' : 'temporary',
      PUBLIC_SITE_URL: publicSiteUrl,
      PUBLIC_API_URL: publicApiUrl,
      CORS_ORIGINS: corsOrigins,
      TRUST_PROXY: profile.advanced?.trustProxy === true ? 'true' : 'false',
      METRICS_TOKEN: profile.advanced?.metricsToken || '',
      RESEND_API_KEY: custom.RESEND_API_KEY ?? '',
      MAIL_FROM: custom.MAIL_FROM ?? '',
      EMAIL_VERIFICATION_REQUIRED: custom.EMAIL_VERIFICATION_REQUIRED ?? '',
    }
    const ssrEnv = {
      ...common,
      NODE_ENV: 'production',
      HOST,
      PORT: String(ports.ssr),
      API_URL: profile.profile === 'dev' ? profile.advanced?.apiUrl?.trim() || apiUrl : apiUrl,
      PUBLIC_SITE_URL: publicSiteUrl,
      PUBLIC_API_URL: publicApiUrl,
      ANON_CACHE_SECRET: anonSecret,
      VITE_API_URL: '',
    }
    const gatewayEnv = {
      ...common,
      HF_GATEWAY_PORT: String(ports.gateway),
      HF_API_PORT: String(ports.api),
      HF_SSR_PORT: String(ports.ssr),
      HF_RUN_ID: runId,
    }
    return { previewBase, apiEnv, ssrEnv, gatewayEnv }
  }

  codeSignature() {
    const info = this.buildArtifacts()
    let buildMtime = 0
    try { buildMtime = existsSync(info.entry) ? statSync(info.entry).mtimeMs : 0 } catch {}
    return { codeCommit: gitCommit(), buildMtime, stale: info.stale || !info.built }
  }

  buildArtifacts() {
    const entry = path.join(REPO_ROOT, 'build/server/index.js')
    const client = path.join(REPO_ROOT, 'build/client')
    if (!existsSync(entry) || !existsSync(client)) return { built: false, stale: true, entry }
    const built = statSync(entry).mtimeMs
    let stale = false
    for (const dir of ['src', 'app', 'public', 'shared']) {
      if (sourceChangedDir(path.join(REPO_ROOT, dir), built)) { stale = true; break }
    }
    for (const file of ['package.json', 'vite.config.ts', 'react-router.config.ts']) {
      const full = path.join(REPO_ROOT, file)
      if (existsSync(full) && statSync(full).mtimeMs > built) { stale = true; break }
    }
    return { built: true, stale, entry }
  }

  async ensureBuild(profile, options = {}) {
    const mode = options.force ? 'force' : profile.buildMode
    if (mode === 'never') {
      const info = this.buildArtifacts()
      if (!info.built) throw new HfError('SERVICE_FAILED', '构建产物不存在，但配置禁止构建', { exitCode: 3, recovery: 'hf ui' })
      return { built: false, skipped: true }
    }
    const info = this.buildArtifacts()
    if (mode !== 'force' && !options.force && info.built && !info.stale) return { built: false, skipped: true }
    this.emit('build', { status: 'running', force: mode === 'force' || !!options.force })
    this.store.appendLog('control', { level: 'info', message: '正在构建最新页面…' })
    const command = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'pnpm'
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'pnpm build'] : ['build']
    const result = await runCapture(command, args, {
      cwd: REPO_ROOT,
      env: { ...process.env, NODE_ENV: 'production' },
      shell: false,
      timeoutMs: 300_000,
    })
    if (result.code !== 0) {
      const tail = result.output.trim().split(/\r?\n/).slice(-30).join('\n')
      this.store.appendLog('control', { level: 'error', message: `构建失败：${tail.slice(-1200)}` })
      this.emit('build', { status: 'failed' })
      throw new HfError('SERVICE_FAILED', '构建失败，请检查 Node.js、pnpm 和项目依赖', {
        exitCode: 3,
        recovery: 'hf ui',
        details: { output: tail },
      })
    }
    for (const line of result.output.split(/\r?\n/).slice(-80)) {
      if (line.trim()) this.store.appendLog('control', { level: 'debug', message: line.trim() })
    }
    this.emit('build', { status: 'done' })
    return { built: true, skipped: false }
  }

  healthUrl(name, port) {
    if (name === 'gateway') return `http://${HOST}:${port}/__hf/health`
    if (name === 'api') return `http://${HOST}:${port}/api/health`
    return `http://${HOST}:${port}/`
  }

  async probe(name, port, runId) {
    const started = performance.now()
    try {
      const response = await fetch(this.healthUrl(name, port), { signal: AbortSignal.timeout(1800), redirect: 'manual' })
      const text = name === 'ssr' ? '' : await response.text().catch(() => '')
      if (name === 'ssr') await response.body?.cancel?.().catch(() => {})
      let ok = response.ok
      if (name === 'api' && ok) {
        try {
          const payload = JSON.parse(text)
          const status = payload?.data?.status ?? payload?.status
          if (status && status !== 'ok') ok = false
        } catch { ok = false }
      }
      if (name === 'gateway' && ok) {
        try {
          const payload = JSON.parse(text)
          if (payload?.runId && runId && payload.runId !== runId) ok = false
        } catch { ok = false }
      }
      return { healthy: ok, statusCode: response.status, ms: Math.round((performance.now() - started) * 100) / 100, checkedAt: new Date().toISOString() }
    } catch (error) {
      return { healthy: false, statusCode: null, ms: Math.round((performance.now() - started) * 100) / 100, checkedAt: new Date().toISOString(), error: String(error?.message ?? error) }
    }
  }

  async resolvePorts(profile, requested = {}) {
    const auto = requested.autoPorts ?? profile.autoPorts
    let ports
    if (auto) {
      ports = await findAutoPorts(Number(requested.startPort) || 6100)
    } else {
      const raw = profile.ports ?? {}
      ports = [
        Number(requested.gateway ?? raw.gateway ?? 6034),
        Number(requested.api ?? raw.api ?? 6035),
        Number(requested.ssr ?? raw.ssr ?? 6036),
      ]
      for (const port of ports) {
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HfError('CONFIG_INVALID', `端口配置无效：${port}`, { exitCode: 2 })
        if (!await checkPortFree(port)) throw portConflictError(port)
      }
    }
    let reservation
    try {
      reservation = await reserveTriple(ports)
    } catch {
      const suggested = await findAutoPorts(6100).catch(() => [6100, 6101, 6102])
      for (const port of ports) {
        if (!await checkPortFree(port)) throw portConflictError(port, suggested)
      }
      throw portConflictError(ports[0], suggested)
    }
    return {
      ports: { gateway: ports[0], api: ports[1], ssr: ports[2] },
      suggestedPorts: [6100, 6101, 6102],
      release: () => reservation.release(),
      closePort: (port) => reservation.closePort(port),
    }
  }

  spawnService(name, ports, env, runId, logService = name) {
    const logFile = this.store.logPath(logService)
    mkdirSync(path.dirname(logFile), { recursive: true })
    const fd = openSync(logFile, 'a')
    let args
    if (name === 'api') {
      args = ['--import', './server/seed-loader.mjs', './server/src/index.ts']
    } else if (name === 'ssr') {
      args = [path.join(REPO_ROOT, 'node_modules/@react-router/serve/bin.js'), path.join(REPO_ROOT, 'build/server/index.js')]
    } else {
      args = [path.join(REPO_ROOT, 'scripts/hf/gateway.mjs')]
    }
    const child = spawn(process.execPath, args, {
      cwd: REPO_ROOT,
      env,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', fd, fd],
    })
    try { closeSync(fd) } catch {}
    const pid = child.pid
    child.unref()
    const port = ports[name]
    this.store.appendLog(name, { level: 'info', message: `service started pid=${pid} port=${port} run=${runId}` })
    return {
      name,
      status: 'starting',
      port,
      pid,
      startedAt: new Date().toISOString(),
      healthUrl: this.healthUrl(name, port),
      logFile,
      lastHealthAt: null,
      lastHealthMs: null,
      error: null,
    }
  }

  async waitHealthy(name, service, runId, timeoutMs = 45_000) {
    const deadline = Date.now() + timeoutMs
    let last = null
    while (Date.now() < deadline) {
      if (!isPidAlive(service.pid)) {
        throw new HfError('SERVICE_FAILED', `${name} 服务启动后异常退出`, { exitCode: 3, details: { service: name, pid: service.pid } })
      }
      last = await this.probe(name, service.port, runId)
      if (last.healthy) {
        return {
          ...service,
          status: 'healthy',
          lastHealthAt: last.checkedAt,
          lastHealthMs: last.ms,
          healthStatus: last.statusCode,
          error: null,
        }
      }
      await sleep(150)
    }
    throw new HfError('SERVICE_FAILED', `${name} 健康检查超时`, {
      exitCode: 3,
      recovery: 'hf logs --agent',
      details: { service: name, url: service.healthUrl, last },
    })
  }

  async start(profile, options = {}) {
    const snapshot = this.snapshotManager.getCurrent(profile)
    if (!snapshot.verified) throw new HfError('SNAPSHOT_INVALID', '当前快照未通过校验', { exitCode: 2, recovery: 'hf refresh --agent', details: { errors: snapshot.errors } })
    const reservation = await this.resolvePorts(profile, options)
    try {
      await this.ensureBuild(profile, { force: options.forceBuild })
    } catch (error) {
      reservation.release()
      throw error
    }
    let runDir = null
    const spawned = {}
    const runId = `run_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
    const ports = reservation.ports
    const previewUrl = `http://${HOST}:${ports.gateway}`
    const apiUrl = `${previewUrl}/api/v1`
    try {
      runDir = path.join(this.store.runsDir, runId)
      mkdirSync(runDir, { recursive: true })
      cpSync(path.join(snapshot.dir, 'library.db'), path.join(runDir, 'library.db'))
      cpSync(path.join(snapshot.dir, 'uploads'), path.join(runDir, 'uploads'), { recursive: true })
      if (localAccounts(profile)) restoreReaders(this.store, runDir)
      const env = this.buildEnv(profile, snapshot, runDir, ports, runId)
      const code = this.codeSignature()
      const state = {
        schemaVersion: 1,
        profile: profile.profile,
        runId,
        snapshotId: snapshot.id,
        snapshotSha256: snapshot.librarySha256,
        previewAccounts: env.apiEnv.HF_PREVIEW_ACCOUNTS,
        readOnly: profile.runMode === 'readonly',
        startedAt: new Date().toISOString(),
        ports,
        previewUrl,
        apiUrl,
        runDir,
        codeCommit: code.codeCommit,
        buildMtime: code.buildMtime,
        services: {},
      }
      this.store.writeState(state)
      for (const name of ['api', 'ssr', 'gateway']) {
        await reservation.closePort(ports[name])
        const serviceEnv = name === 'api' ? env.apiEnv : name === 'ssr' ? env.ssrEnv : env.gatewayEnv
        const info = this.spawnService(name, ports, serviceEnv, runId)
        spawned[name] = info
        state.services[name] = info
        this.store.writeState(state)
        this.emit('service', { name, status: 'starting', port: ports[name], pid: info.pid })
      }
      await Promise.all(['api', 'ssr', 'gateway'].map(async name => {
        const service = spawned[name]
        const healthy = await this.waitHealthy(name, service, runId)
        state.services[name] = healthy
        this.store.writeState(state)
        this.emit('service', { name, status: 'healthy', port: ports[name], pid: service.pid })
        return healthy
      }))
      reservation.release()
      this.store.writeState(state)
      this.emit('state', { status: 'healthy', runId, snapshotId: snapshot.id })
      return state
    } catch (error) {
      reservation.release()
      for (const service of Object.values(spawned)) {
        if (service?.pid) await this.killPid(service.pid)
      }
      if (runDir) { try { rmSync(runDir, { recursive: true, force: true }) } catch {} }
      try {
        const previous = this.store.readState()
        const services = { ...previous.services }
        for (const name of Object.keys(spawned)) {
          services[name] = { ...(services[name] ?? {}), status: error instanceof HfError && error.code === 'PORT_IN_USE' ? 'stopped' : 'error', pid: null, error: error.message }
        }
        this.store.writeState({ ...previous, runId: null, runDir: null, startedAt: null, services })
      } catch {}
      this.emit('state', { status: 'error', error: error.message })
      if (error instanceof HfError) throw error
      throw new HfError('SERVICE_FAILED', `启动预览服务失败：${error.message ?? error}`, {
        exitCode: 3,
        recovery: 'hf logs --agent',
        details: { service: 'startup' },
      })
    }
  }

  async killPid(pid) {
    if (!isPidAlive(pid)) return false
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 })
    } else {
      try { process.kill(-pid, 'SIGTERM') } catch { try { process.kill(pid, 'SIGTERM') } catch {} }
    }
    const deadline = Date.now() + 5000
    while (Date.now() < deadline && isPidAlive(pid)) await sleep(100)
    if (isPidAlive(pid)) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 3000 })
      else {
        try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch {} }
      }
      const killDeadline = Date.now() + 1500
      while (Date.now() < killDeadline && isPidAlive(pid)) await sleep(100)
    }
    return !isPidAlive(pid)
  }

  async stopAll(options = {}) {
    const state = this.store.readState()
    const stopped = []
    const services = { ...(state.services ?? {}) }
    for (const name of SERVICE_NAMES) {
      const service = services[name]
      if (service?.pid && isPidAlive(service.pid)) {
        if (!await this.killPid(service.pid) && isPidAlive(service.pid)) throw new HfError('SERVICE_RUNNING', '受管服务尚未停止，保留运行副本')
        stopped.push(name)
      }
      services[name] = { ...(service ?? {}), status: 'stopped', pid: null, startedAt: null, lastHealthAt: null, lastHealthMs: null, error: null }
    }
    saveReaders(this.store, state)
    const runId = state.runId ?? null
    let cleanedRun = false
    const cleanup = options.cleanup !== false
    if (runId) {
      const target = state.runDir ?? path.join(this.store.runsDir, runId)
      if (cleanup && target && path.resolve(target).startsWith(path.resolve(this.store.runsDir) + path.sep)) {
        try { rmSync(target, { recursive: true, force: true }); cleanedRun = true } catch {}
      }
    }
    if (options.cleanupAllRuns) {
      try {
        for (const name of readdirSync(this.store.runsDir)) {
          rmSync(path.join(this.store.runsDir, name), { recursive: true, force: true })
          cleanedRun = true
        }
      } catch {}
    }
    const next = {
      ...state,
      runId: null,
      runDir: cleanedRun ? null : state.runDir,
      startedAt: null,
      services,
    }
    this.store.writeState(next)
    this.emit('state', { status: 'stopped', stopped, runId })
    return { ...state, runId, stopped, cleanedRun, services }
  }

  async stopService(name) {
    if (!SERVICE_NAMES.includes(name)) throw new HfError('SERVICE_NOT_RUNNING', `未知服务：${name}`, { exitCode: 2 })
    const state = this.store.readState()
    const service = state.services?.[name]
    if (!service) throw new HfError('SERVICE_NOT_RUNNING', `${name} 服务未运行`, { exitCode: 3, httpStatus: 409 })
    let stopped = false
    if (service.pid && isPidAlive(service.pid)) {
      await this.killPid(service.pid)
      stopped = true
    }
    state.services = { ...state.services, [name]: { ...service, status: 'stopped', pid: null, startedAt: null, lastHealthAt: null, lastHealthMs: null, error: null } }
    this.store.writeState(state)
    this.emit('service', { name, status: 'stopped', stopped })
    return { name, stopped, state }
  }

  async startService(name, profile = null) {
    if (!SERVICE_NAMES.includes(name)) throw new HfError('SERVICE_FAILED', `未知服务：${name}`, { exitCode: 2 })
    const state = this.store.readState()
    if (!state.runId || !state.runDir || !existsSync(state.runDir)) {
      const active = this.activeProfile()
      return this.start(profile ?? active.profile, {})
    }
    const service = state.services?.[name]
    if (service?.pid && isPidAlive(service.pid)) return { name, started: false, state }
    const active = this.activeProfile()
    const profileData = profile ?? (state.profile ? this.configStore.load()?.profiles?.[state.profile] : null) ?? active.profile
    const ports = state.ports
    const env = this.buildEnv(profileData, null, state.runDir, ports, state.runId)
    if (name === 'api' || name === 'ssr' || name === 'gateway') {
      // 无需额外端口预留；若端口被别的进程占用，spawn 后健康检查会失败。
    }
    const info = this.spawnService(name, ports, name === 'api' ? env.apiEnv : name === 'ssr' ? env.ssrEnv : env.gatewayEnv, state.runId)
    state.services = { ...state.services, [name]: info }
    this.store.writeState(state)
    this.emit('service', { name, status: 'starting', port: info.port, pid: info.pid })
    try {
      const healthy = await this.waitHealthy(name, info, state.runId)
      state.services[name] = healthy
      this.store.writeState(state)
      this.emit('service', { name, status: 'healthy', port: info.port, pid: info.pid })
      return { name, started: true, state }
    } catch (error) {
      await this.killPid(info.pid).catch(() => {})
      state.services[name] = { ...info, status: 'error', pid: null, error: error.message }
      this.store.writeState(state)
      throw error
    }
  }

  async restartService(name) {
    const state = this.store.readState()
    if (!state.runId) {
      const active = this.activeProfile()
      return this.start(active.profile, {})
    }
    await this.stopService(name)
    return this.startService(name)
  }

  async cleanupRuns() {
    const state = this.store.readState()
    const active = SERVICE_NAMES.filter(name => {
      const service = state.services?.[name]
      return service?.pid && isPidAlive(service.pid)
    })
    if (active.length) throw new HfError('SERVICE_RUNNING', '服务仍在运行，请先停止预览再删除临时运行副本', { exitCode: 3, httpStatus: 409, recovery: 'hf down --agent' })
    saveReaders(this.store, state)
    let removed = 0
    try {
      for (const name of readdirSync(this.store.runsDir)) {
        rmSync(path.join(this.store.runsDir, name), { recursive: true, force: true })
        removed += 1
      }
    } catch {}
    this.store.writeState({ ...state, runId: null, runDir: null })
    this.emit('state', { status: 'cleaned', removed })
    return { removedRuns: removed }
  }

  async probeState({ previous } = {}) {
    const state = this.store.readState()
    const services = {}
    let healthyCount = 0
    let runningCount = 0
    for (const name of SERVICE_NAMES) {
      const service = state.services?.[name]
      if (!service) {
        services[name] = { name, status: 'stopped', port: state.ports?.[name] ?? null, pid: null, healthUrl: state.ports?.[name] ? this.healthUrl(name, state.ports[name]) : null }
        continue
      }
      if (!service.pid || !isPidAlive(service.pid)) {
        services[name] = { ...service, status: service.error ? 'error' : 'stopped', pid: null, uptimeSeconds: 0 }
        continue
      }
      runningCount++
      const cached = previous?.runId === state.runId ? previous?.services?.[name] : null
      const uptimeSeconds = service.startedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(service.startedAt)) / 1000)) : 0
      if (cached?.status === 'healthy' && cached.pid === service.pid && cached.port === service.port &&
        Date.now() - Date.parse(cached.lastHealthAt) < (name === 'ssr' ? 30000 : 5000)) {
        services[name] = { ...cached, uptimeSeconds }
        healthyCount++
        continue
      }
      const probe = await this.probe(name, service.port, state.runId)
      if (probe.healthy) healthyCount++
      services[name] = {
        ...service,
        status: probe.healthy ? 'healthy' : 'unhealthy',
        healthStatus: probe.statusCode,
        lastHealthAt: probe.checkedAt,
        lastHealthMs: probe.ms,
        uptimeSeconds,
        memoryBytes: service.memoryBytes ?? null,
        error: probe.healthy ? null : probe.error ?? `HTTP ${probe.statusCode}`,
      }
    }
    return { state, services, healthyCount, runningCount }
  }
}

export { SERVICE_NAMES }
