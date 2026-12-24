import { appendFileSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'

import { HfError } from './errors.mjs'
import { runtimeDir } from './config.mjs'

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function atomicWrite(file, text, mode = 0o644) {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(tmp, text, { mode })
  try { renameSync(tmp, file) } catch {
    try {
      if (existsSync(file)) unlinkSync(file)
      renameSync(tmp, file)
    } catch {
      try { writeFileSync(file, text, { mode }) } finally { try { if (existsSync(tmp)) unlinkSync(tmp) } catch {} }
    }
  }
}

function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback }
}

const sensitiveKey = /(?:authorization|cookie|password|secret|token|ticket|api[-_]?key|session[-_]?id|body|payload|headers|credential|private[-_]?key)/i
const logFields = new Set(['time', 'timestamp', 'level', 'severity', 'message', 'msg', 'requestId', 'request_id', 'service', '__proto__'])

export function redact(value) {
  if (typeof value !== 'string') return value
  return stripVTControlCharacters(value)
    .replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\b(authorization|cookie|set-cookie|x-hf-token|(?:request[-_]?)?body|payload)["']?\s*[:=].*/gi, '$1: [redacted]')
    .replace(/\b(bearer|basic)\s+[^\s,;]+/gi, '$1 [redacted]')
    .replace(/\b([\w-]*(?:token|ticket|password|secret|api[-_]?key|session[-_]?id))["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|[^\s&#,;]+)/gi, '$1=[redacted]')
}

function logDetails(fields) {
  const safe = {}
  for (const [key, value] of Object.entries(fields)) {
    if (logFields.has(key) || sensitiveKey.test(key) || !/^[\w.-]+$/.test(key)) continue
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') safe[key] = redact(value)
  }
  return safe
}

export function normalizeLevel(level) {
  const value = String(level ?? 'info').toLowerCase()
  if (value === 'warning') return 'warn'
  if (['debug', 'info', 'warn', 'error'].includes(value)) return value
  return 'info'
}

export function parseLogLine(line, service, fallbackTime) {
  const raw = line.trimEnd()
  if (!raw) return null
  let parsed
  try { parsed = JSON.parse(raw) } catch { parsed = null }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const message = redact(String(parsed.message ?? parsed.msg ?? ''))
    const time = redact(String(parsed.time ?? parsed.timestamp ?? fallbackTime ?? new Date().toISOString()))
    const level = normalizeLevel(parsed.level ?? parsed.severity)
    const requestId = parsed.requestId ?? parsed.request_id ?? (/\breq_[a-zA-Z0-9_-]+/.exec(message)?.[0])
    const entry = { time, service, level, message }
    if (requestId) entry.requestId = redact(String(requestId))
    Object.assign(entry, logDetails(parsed))
    if (!message) entry.message = JSON.stringify(entry).slice(0, 500)
    return entry
  }
  const time = fallbackTime ?? new Date().toISOString()
  const message = redact(raw.slice(0, 1000))
  const requestId = /\breq_[a-zA-Z0-9_-]+/.exec(message)?.[0]
  const level = /\b(ERROR|error|Error)\b/.test(raw) ? 'error' : /\b(WARN|warn|Warning)\b/.test(raw) ? 'warn' : 'info'
  return { time, service, level, message, ...(requestId ? { requestId } : {}) }
}

export class RunStateStore {
  constructor({ dir = runtimeDir() } = {}) {
    this.dir = dir
    this.stateFile = path.join(this.dir, 'state.json')
    this.lockFile = path.join(this.dir, 'lock.json')
    this.jobFile = path.join(this.dir, 'sync-job.json')
    this.historyFile = path.join(this.dir, 'sync-history.json')
    this.tokenFile = path.join(this.dir, 'control-token')
    this.cacheFile = path.join(this.dir, 'snapshots-cache.json')
    this.logsDir = path.join(this.dir, 'logs')
    this.runsDir = path.join(this.dir, 'runs')
    this.tmpDir = path.join(this.dir, 'tmp')
    mkdirSync(this.dir, { recursive: true })
    mkdirSync(this.logsDir, { recursive: true })
    mkdirSync(this.runsDir, { recursive: true })
    mkdirSync(this.tmpDir, { recursive: true })
  }

  readState() {
    return readJson(this.stateFile, {
      schemaVersion: 1,
      profile: null,
      runId: null,
      snapshotId: null,
      readOnly: true,
      startedAt: null,
      ports: null,
      previewUrl: null,
      apiUrl: null,
      runDir: null,
      services: {},
    })
  }

  writeState(state) {
    atomicWrite(this.stateFile, JSON.stringify(state, null, 2) + '\n')
    return state
  }

  updateState(patch) {
    const next = { ...this.readState(), ...patch }
    return this.writeState(next)
  }

  readSyncJob() {
    return readJson(this.jobFile, null)
  }

  writeSyncJob(job) {
    atomicWrite(this.jobFile, JSON.stringify(job, null, 2) + '\n')
    return job
  }

  updateSyncJob(patch) {
    const current = this.readSyncJob() ?? {}
    const next = { ...current, ...patch }
    return this.writeSyncJob(next)
  }

  readHistory() {
    return readJson(this.historyFile, [])
  }

  appendHistory(entry) {
    const history = this.readHistory()
    history.unshift(entry)
    const trimmed = history.slice(0, 60)
    atomicWrite(this.historyFile, JSON.stringify(trimmed, null, 2) + '\n')
    return entry
  }

  readCache() {
    return readJson(this.cacheFile, {})
  }

  writeCache(cache) {
    atomicWrite(this.cacheFile, JSON.stringify(cache, null, 2) + '\n')
    return cache
  }

  getOrCreateToken() {
    if (existsSync(this.tokenFile)) {
      const token = readFileSync(this.tokenFile, 'utf8').trim()
      if (token) return token
    }
    const token = randomBytes(24).toString('base64url')
    atomicWrite(this.tokenFile, token + '\n', 0o600)
    try { writeFileSync(this.tokenFile, token + '\n', { mode: 0o600 }) } catch {}
    return token
  }

  readLock() {
    return readJson(this.lockFile, null)
  }

  acquireLock(operation, options = {}) {
    const token = options.token ?? randomBytes(16).toString('hex')
    const current = this.readLock()
    if (current) {
      if (options.token && current.token === token) return this.adoptLock(token, operation)
      if (isPidAlive(Number(current.pid))) {
        throw new HfError('LOCKED', '另一个生命周期操作正在进行', {
          exitCode: 4,
          httpStatus: 409,
          recovery: 'hf status --agent',
          details: { operation: current.operation, pid: current.pid, startedAt: current.createdAt },
        })
      }
      try { unlinkSync(this.lockFile) } catch {}
    } else if (existsSync(this.lockFile)) {
      // 清理进程异常中断遗留的 0 字节或损坏锁文件，避免永久死锁
      try {
        if (Date.now() - statSync(this.lockFile).mtimeMs > 5000) unlinkSync(this.lockFile)
      } catch {}
    }
    const data = { token, operation, pid: process.pid, createdAt: new Date().toISOString() }
    try {
      const fd = openSync(this.lockFile, 'wx', 0o600)
      try { writeFileSync(fd, JSON.stringify(data)) } finally { closeSync(fd) }
    } catch (error) {
      if (error?.code === 'EEXIST') {
        const latest = this.readLock()
        if (latest && options.token && latest.token === token) return this.adoptLock(token, operation)
        throw new HfError('LOCKED', '另一个生命周期操作正在进行', {
          exitCode: 4,
          httpStatus: 409,
          recovery: 'hf status --agent',
          details: { operation: latest?.operation, pid: latest?.pid },
        })
      }
      throw error
    }
    return {
      token,
      data,
      release: () => this.releaseLock(token),
    }
  }

  adoptLock(token, operation) {
    const current = this.readLock()
    if (!current || current.token !== token) {
      throw new HfError('LOCKED', '生命周期锁已失效或属于其它操作', {
        exitCode: 4,
        httpStatus: 409,
        recovery: 'hf status --agent',
        details: { operation: current?.operation, pid: current?.pid },
      })
    }
    const data = { ...current, pid: process.pid, operation: operation ?? current.operation }
    atomicWrite(this.lockFile, JSON.stringify(data), 0o600)
    return { token, data, release: () => this.releaseLock(token) }
  }

  setLockPid(token, pid) {
    const current = this.readLock()
    if (!current || current.token !== token) return false
    atomicWrite(this.lockFile, JSON.stringify({ ...current, pid }), 0o600)
    return true
  }

  releaseLock(token) {
    const current = this.readLock()
    if (current && current.token === token) {
      try { unlinkSync(this.lockFile) } catch {}
    }
  }

  logPath(service) {
    return path.join(this.logsDir, `${service}.log`)
  }

  appendLog(service, entry) {
    const line = JSON.stringify({
      time: redact(String(entry.time ?? new Date().toISOString())),
      service,
      level: normalizeLevel(entry.level),
      message: redact(String(entry.message ?? '')),
      ...(entry.requestId ? { requestId: redact(String(entry.requestId)) } : {}),
      ...logDetails(entry.details ?? {}),
    })
    appendFileSync(this.logPath(service), line + '\n')
  }

  readLogs(options = {}) {
    const services = options.service
      ? (Array.isArray(options.service) ? options.service : [options.service])
      : ['api', 'ssr', 'gateway', 'sync', 'control']
    const level = options.level ? normalizeLevel(options.level) : undefined
    const requestId = options.requestId ? String(options.requestId) : undefined
    const limit = Math.max(1, Math.min(5000, Number(options.limit) || 100))
    const entries = []
    let sequence = 0
    for (const service of services) {
      if (!/^[a-z0-9_-]+$/i.test(service)) continue
      const file = this.logPath(service)
      if (!existsSync(file)) continue
      let text = ''
      try { text = readFileSync(file, 'utf8') } catch { continue }
      let fallbackTime = new Date().toISOString()
      try { fallbackTime = statSync(file).mtime.toISOString() } catch {}
      for (const line of text.split(/\r?\n/)) {
        const entry = parseLogLine(line, service, fallbackTime)
        if (!entry) continue
        entry._seq = sequence++
        if (level && entry.level !== level) continue
        if (requestId && entry.requestId !== requestId && !String(entry.message).includes(requestId)) continue
        entries.push(entry)
      }
    }
    entries.sort((a, b) => String(a.time).localeCompare(String(b.time)) || a._seq - b._seq)
    let selected = entries
    if (!level && !requestId && options.errorsMode !== false) {
      const tail = entries.slice(-limit)
      const tailSet = new Set(tail)
      const errors = entries.filter(entry => entry.level === 'error' && !tailSet.has(entry)).slice(-Math.min(20, limit))
      selected = [...errors, ...tail]
    } else {
      selected = entries.slice(-limit)
    }
    return selected.map(({ _seq, ...entry }) => entry)
  }

  cleanupTmp() {
    try {
      for (const name of readdirSync(this.tmpDir)) {
        try { rmSync(path.join(this.tmpDir, name), { recursive: true, force: true }) } catch {}
      }
    } catch {}
  }

  readLogFile(service) {
    const file = this.logPath(service)
    try { return readFileSync(file, 'utf8') } catch { return '' }
  }
}
