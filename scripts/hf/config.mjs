import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statfsSync, statSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

import { HfError } from './errors.mjs'
import { DEFAULT_CONTROL_PORT, DEFAULT_PORTS, SNAPSHOT_ORIGIN } from './constants.mjs'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../..')
export const SECRET_MASK = '••••••••'
export const SECRET_FIELDS = ['anonCacheSecret', 'lanPassword', 'metricsToken']

export function runtimeDir() {
  return path.resolve(process.env.HF_HOME ? path.resolve(REPO_ROOT, process.env.HF_HOME) : path.join(REPO_ROOT, '.haifeng'))
}

export function legacySnapshotDir() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'NovelSite', 'Haifeng')
  return path.join(os.homedir(), '.local', 'share', 'NovelSite', 'Haifeng')
}

export function defaultSnapshotDir() {
  for (const key of ['HF_SNAPSHOT_DIR', 'HAIFENG_SNAPSHOT_DIR']) {
    if (process.env[key]?.trim()) return path.resolve(REPO_ROOT, process.env[key].trim())
  }
  if (process.env.HAIFENG_LIBRARY?.trim()) {
    const resolved = path.resolve(REPO_ROOT, process.env.HAIFENG_LIBRARY.trim())
    if (existsSync(path.join(resolved, 'library.db'))) return path.dirname(resolved)
    return resolved
  }
  const legacy = legacySnapshotDir()
  if (existsSync(legacy)) return legacy
  return path.join(runtimeDir(), 'snapshots')
}

export function resolveSnapshotDir(profile) {
  for (const key of ['HF_SNAPSHOT_DIR', 'HAIFENG_SNAPSHOT_DIR']) {
    if (process.env[key]?.trim()) return path.resolve(REPO_ROOT, process.env[key].trim())
  }
  if (process.env.HAIFENG_LIBRARY?.trim()) {
    const resolved = path.resolve(REPO_ROOT, process.env.HAIFENG_LIBRARY.trim())
    return existsSync(path.join(resolved, 'library.db')) ? path.dirname(resolved) : resolved
  }
  const configured = profile?.snapshotDir?.trim()
  if (!configured) return defaultSnapshotDir()
  return path.resolve(REPO_ROOT, configured)
}

export function currentProfileName() {
  return process.env.HF_PROFILE?.trim() || undefined
}

export function defaultProfile(name = 'real-readonly') {
  const runMode = name === 'real-readonly' ? 'readonly' : 'writable'
  return {
    profile: name,
    snapshotDir: defaultSnapshotDir(),
    ports: { gateway: DEFAULT_PORTS.gateway, api: DEFAULT_PORTS.api, ssr: DEFAULT_PORTS.ssr },
    autoPorts: false,
    controlPort: DEFAULT_CONTROL_PORT,
    openBrowser: true,
    allowOffline: true,
    buildMode: 'auto',
    logLevel: 'info',
    runMode,
    keepSnapshots: 2,
    syncConcurrency: { pages: 4, images: 4 },
    advanced: {
      apiUrl: '',
      publicSiteUrl: '',
      publicApiUrl: '',
      corsOrigins: '',
      trustProxy: false,
      anonCacheSecret: '',
      metricsToken: '',
      httpTimeoutMs: 45000,
      httpRetries: 2,
      hotReload: false,
      customEnvFile: '',
      snapshotRetentionDays: 30,
      logRetentionDays: 7,
      lanEnabled: false,
      lanBind: '127.0.0.1',
      lanPassword: '',
    },
  }
}

export function defaultConfig() {
  return {
    schemaVersion: 1,
    activeProfile: 'real-readonly',
    profiles: {
      'real-readonly': defaultProfile('real-readonly'),
      'real-lab': defaultProfile('real-lab'),
      dev: defaultProfile('dev'),
    },
  }
}

function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function mergeProfile(base, incoming) {
  const source = isObject(incoming) ? incoming : {}
  const result = {
    ...base,
    ...source,
    ports: { ...(base.ports ?? {}), ...(isObject(source.ports) ? source.ports : {}) },
    syncConcurrency: { ...(base.syncConcurrency ?? {}), ...(isObject(source.syncConcurrency) ? source.syncConcurrency : {}) },
    advanced: { ...(base.advanced ?? {}), ...(isObject(source.advanced) ? source.advanced : {}) },
  }
  if (source.profile) result.profile = String(source.profile)
  return result
}

export function normalizeConfig(raw) {
  const base = defaultConfig()
  if (!isObject(raw)) return base
  const profiles = {}
  const inputProfiles = isObject(raw.profiles) ? raw.profiles : {}
  for (const [name, value] of Object.entries(inputProfiles)) {
    profiles[name] = mergeProfile(defaultProfile(name), value)
    profiles[name].profile = name
  }
  for (const [name, value] of Object.entries(base.profiles)) {
    if (!profiles[name]) profiles[name] = value
  }
  let activeProfile = typeof raw.activeProfile === 'string' && profiles[raw.activeProfile] ? raw.activeProfile : 'real-readonly'
  const envProfile = currentProfileName()
  if (envProfile && profiles[envProfile]) activeProfile = envProfile
  return { schemaVersion: 1, activeProfile, profiles }
}

function ensureParentWritable(target) {
  let current = path.resolve(target)
  if (existsSync(current)) return current
  while (!existsSync(current)) {
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  return current
}

export function validateProfile(profile, _options = {}) {
  const errors = {}
  const name = profile?.profile
  if (!name || typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,40}$/.test(name)) errors.profile = 'profile 名称只能包含字母、数字、短横线和下划线'
  const ports = profile?.ports ?? {}
  for (const key of ['gateway', 'api', 'ssr']) {
    const value = Number(ports[key])
    if (!Number.isInteger(value) || value < 1 || value > 65535) errors[`ports.${key}`] = `${key} 端口必须是 1-65535 的整数`
  }
  const values = ['gateway', 'api', 'ssr'].map(key => Number(ports[key]))
  if (new Set(values).size < 3) errors.ports = '网关、API、SSR 端口不能重复'
  const controlPort = Number(profile?.controlPort)
  if (!Number.isInteger(controlPort) || controlPort < 1 || controlPort > 65535) errors.controlPort = '控制中心端口必须是 1-65535 的整数'
  else if (values.includes(controlPort)) errors.controlPort = '控制中心端口不能与预览服务端口重复'
  if (typeof profile?.autoPorts !== 'boolean') errors.autoPorts = '自动分配端口必须为布尔值'
  if (typeof profile?.openBrowser !== 'boolean') errors.openBrowser = '启动后打开网页必须为布尔值'
  if (typeof profile?.allowOffline !== 'boolean') errors.allowOffline = '允许离线启动必须为布尔值'
  if (!['auto', 'force', 'never'].includes(profile?.buildMode)) errors.buildMode = '构建模式无效'
  if (!['debug', 'info', 'warn', 'error'].includes(profile?.logLevel)) errors.logLevel = '日志级别无效'
  if (!['readonly', 'writable'].includes(profile?.runMode)) errors.runMode = '运行模式无效'
  const keep = Number(profile?.keepSnapshots)
  if (!Number.isInteger(keep) || keep < 1 || keep > 50) errors.keepSnapshots = '保留快照数必须是 1-50 的整数'
  for (const key of ['pages', 'images']) {
    const value = Number(profile?.syncConcurrency?.[key])
    if (!Number.isInteger(value) || value < 1 || value > 16) errors[`syncConcurrency.${key}`] = `同步并发必须是 1-16 的整数`
  }
  if (typeof profile?.snapshotDir !== 'string' || !profile.snapshotDir.trim()) errors.snapshotDir = '快照目录不能为空'
  else {
    const target = path.resolve(REPO_ROOT, profile.snapshotDir)
    if (existsSync(target)) {
      try {
        if (!statSync(target).isDirectory()) errors.snapshotDir = '快照目录路径不是目录'
        else readdirSync(target)
      } catch { errors.snapshotDir = '快照目录不可读' }
    } else {
      const existing = ensureParentWritable(target)
      if (!existsSync(existing)) errors.snapshotDir = '快照目录的上级路径不存在'
    }
    try {
      const probe = ensureParentWritable(target)
      const stats = statfsSync(probe)
      const free = Number(stats.bavail) * Number(stats.bsize)
      if (Number.isFinite(free) && free < 20 * 1024 * 1024) errors.snapshotDir = '磁盘可用空间不足 20 MB'
    } catch { /* 某些平台不支持 statfs，不影响保存 */ }
  }
  const advanced = profile?.advanced ?? {}
  for (const [key, label] of [['apiUrl', 'API_URL'], ['publicSiteUrl', 'PUBLIC_SITE_URL'], ['publicApiUrl', 'PUBLIC_API_URL']]) {
    const value = advanced[key]
    if (value != null && String(value).trim()) {
      try {
        const parsed = new URL(String(value))
        if (!/^https?:$/.test(parsed.protocol)) errors[`advanced.${key}`] = `${label} 必须是 http/https 地址`
      } catch { errors[`advanced.${key}`] = `${label} 不是合法 URL` }
    }
  }
  const timeout = Number(advanced.httpTimeoutMs)
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) errors['advanced.httpTimeoutMs'] = 'HTTP 超时必须是 1000-120000 毫秒'
  const retries = Number(advanced.httpRetries)
  if (!Number.isInteger(retries) || retries < 0 || retries > 10) errors['advanced.httpRetries'] = '重试次数必须是 0-10'
  if (advanced.customEnvFile) {
    const file = path.resolve(REPO_ROOT, advanced.customEnvFile)
    if (!existsSync(file)) errors['advanced.customEnvFile'] = '自定义环境文件不存在'
  }
  for (const key of ['snapshotRetentionDays', 'logRetentionDays']) {
    const value = Number(advanced[key])
    if (!Number.isInteger(value) || value < 1 || value > 3650) errors[`advanced.${key}`] = '保留天数必须是 1-3650 的整数'
  }
  for (const [key, label] of [['trustProxy', 'TRUST_PROXY'], ['hotReload', '启用热更新'], ['lanEnabled', 'LAN 访问']]) {
    if (advanced[key] !== undefined && typeof advanced[key] !== 'boolean') {
      errors[`advanced.${key}`] = `${label} 必须为布尔值`
    }
  }
  if (advanced.lanEnabled === true) {
    const bind = String(advanced.lanBind ?? '')
    if (!bind || bind === '0.0.0.0' || bind === '::') errors['advanced.lanBind'] = 'LAN 模式必须指定明确的监听地址，不能使用 0.0.0.0'
    if (!advanced.lanPassword || advanced.lanPassword === SECRET_MASK) errors['advanced.lanPassword'] = 'LAN 模式必须设置独立访问密码'
  }
  if (Object.keys(errors).length) {
    throw new HfError('CONFIG_INVALID', '配置校验失败：' + Object.values(errors)[0], {
      exitCode: 2,
      httpStatus: 400,
      recovery: { command: 'hf ui', message: '请检查端口、路径、磁盘和高级环境变量设置' },
      details: { fields: errors },
    })
  }
  return true
}

function readHeadText(file, bytes = 2048) {
  try {
    const fd = openSync(file, 'r')
    try {
      const buffer = Buffer.alloc(bytes)
      const read = readSync(fd, buffer, 0, bytes, 0)
      return buffer.subarray(0, read).toString('utf8')
    } finally { closeSync(fd) }
  } catch { return '' }
}

export function readCatalogOrigin(dir) {
  const file = path.join(dir, 'catalog.json')
  if (!existsSync(file)) return null
  const head = readHeadText(file, 512)
  const match = /"origin"\s*:\s*"([^"]+)"/.exec(head)
  if (!match) return null
  return match[1]
}

export function profileToPublic(profile) {
  const copy = structuredClone(profile)
  for (const key of SECRET_FIELDS) {
    const value = copy.advanced?.[key]
    copy.advanced[key] = value ? SECRET_MASK : ''
  }
  return copy
}

export function maskProfileForExport(profile, includeSecrets = false) {
  const copy = structuredClone(profile)
  if (!includeSecrets) for (const key of SECRET_FIELDS) delete copy.advanced?.[key]
  return copy
}

export function mergeProfileSave(existing, incoming) {
  const merged = mergeProfile(existing, incoming)
  for (const key of SECRET_FIELDS) {
    if (incoming?.advanced?.[key] === SECRET_MASK) merged.advanced[key] = existing?.advanced?.[key] ?? ''
  }
  return merged
}

export class ConfigStore {
  constructor({ store } = {}) {
    this.store = store
    this.file = path.join(runtimeDir(), 'config.json')
  }

  load() {
    mkdirSync(runtimeDir(), { recursive: true })
    if (!existsSync(this.file)) {
      const config = defaultConfig()
      this.saveNormalized(config)
      return config
    }
    try {
      return normalizeConfig(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch {
      const config = defaultConfig()
      this.saveNormalized(config)
      return config
    }
  }

  saveNormalized(config) {
    mkdirSync(runtimeDir(), { recursive: true })
    const tmp = `${this.file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
    try { renameSync(tmp, this.file) } catch {
      try { writeFileSync(this.file, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 }) } finally { try { if (existsSync(tmp)) writeFileSync(tmp, '') } catch {} }
    }
    return config
  }

  active() {
    const config = this.load()
    const activeProfile = currentProfileName() || config.activeProfile
    const profile = config.profiles[activeProfile] ?? config.profiles['real-readonly']
    return { config, activeProfile, profile }
  }

  save(config) {
    return this.saveNormalized(normalizeConfig(config))
  }

  saveProfile(profile, options = {}) {
    const config = this.load()
    const name = profile.profile
    validateProfile(profile, { existing: config.profiles[name] })
    config.profiles[name] = { ...profile, profile: name }
    if (options.active) config.activeProfile = name
    this.save(config)
    return config
  }

  resetProfile(name) {
    const config = this.load()
    if (!config.profiles[name]) throw new HfError('NOT_FOUND', `profile 不存在：${name}`, { httpStatus: 404 })
    const fresh = defaultProfile(name)
    config.profiles[name] = fresh
    this.save(config)
    return fresh
  }

  importProfile(payload, options = {}) {
    const raw = payload?.profile && typeof payload.profile === 'object' ? payload.profile : payload
    if (!isObject(raw)) throw new HfError('CONFIG_INVALID', '导入的 profile JSON 格式不正确', { exitCode: 2, httpStatus: 400 })
    const name = options.name || raw.profile || 'imported'
    const config = this.load()
    const merged = mergeProfile(defaultProfile(name), raw)
    merged.profile = name
    if (!merged.snapshotDir) merged.snapshotDir = defaultSnapshotDir()
    validateProfile(merged)
    config.profiles[name] = merged
    if (options.active) config.activeProfile = name
    this.save(config)
    return config
  }

  exportProfile(name, includeSecrets = false) {
    const config = this.load()
    const profile = config.profiles[name || config.activeProfile]
    if (!profile) throw new HfError('NOT_FOUND', `profile 不存在：${name}`, { httpStatus: 404 })
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      profile: maskProfileForExport(profile, includeSecrets),
    }
  }

  setActive(name) {
    const config = this.load()
    if (!config.profiles[name]) throw new HfError('NOT_FOUND', `profile 不存在：${name}`, { httpStatus: 404 })
    config.activeProfile = name
    this.save(config)
    return config
  }

  readEnvFile(file) {
    const target = path.resolve(REPO_ROOT, file)
    if (!existsSync(target)) throw new HfError('CONFIG_INVALID', `自定义环境文件不存在：${file}`, { exitCode: 2, httpStatus: 400 })
    const result = {}
    for (const line of readFileSync(target, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const index = trimmed.indexOf('=')
      if (index <= 0) continue
      const key = trimmed.slice(0, index).trim()
      let value = trimmed.slice(index + 1).trim()
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) result[key] = value
    }
    return { path: target, env: result }
  }
}

export function gitCommit() {
  if (process.env.HF_COMMIT?.trim()) return process.env.HF_COMMIT.trim()
  try {
    const gitDir = path.join(REPO_ROOT, '.git')
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
    if (head.startsWith('ref: ')) {
      const ref = head.slice(5).trim()
      const refFile = path.join(gitDir, ref)
      if (existsSync(refFile)) return readFileSync(refFile, 'utf8').trim().slice(0, 12)
      const packed = readFileSync(path.join(gitDir, 'packed-refs'), 'utf8')
      const match = new RegExp(`^([a-f0-9]{40}) ${ref}$`, 'm').exec(packed)
      if (match) return match[1].slice(0, 12)
    }
    return head.slice(0, 12)
  } catch { return 'unknown' }
}

export function snapshotOriginDefault() {
  return SNAPSHOT_ORIGIN
}
