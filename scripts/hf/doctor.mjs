import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'

import { HfError } from './errors.mjs'
import { REPO_ROOT, validateProfile } from './config.mjs'
import { checkPortFree, findPortOwner } from './services.mjs'

function check(id, label, status, message, details) {
  return { id, label, status, message, ...(details === undefined ? {} : { details }) }
}

export async function runDoctor(core) {
  const checks = []
  const { activeProfile, profile } = core.configStore.active()
  const push = (item) => { checks.push(item); return item }

  // 1. 运行时与依赖
  try {
    const nodeMajor = Number(process.versions.node.split('.')[0])
    const nodeOk = nodeMajor >= 24
    const command = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'pnpm'
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'pnpm -v'] : ['-v']
    const pnpm = spawnSync(command, args, { encoding: 'utf8', timeout: 4000, windowsHide: true })
    const pnpmVersion = pnpm.status === 0 ? pnpm.stdout.trim() : null
    const depsOk = ['react-router', 'sharp', 'photoswipe'].every(name => existsSync(path.join(REPO_ROOT, 'node_modules', name)))
    push(check('runtime', 'Node / pnpm / 依赖', nodeOk && !!pnpmVersion && depsOk ? 'ok' : 'error',
      `Node ${process.versions.node} · pnpm ${pnpmVersion ?? '不可用'} · 依赖${depsOk ? '完整' : '缺失'}`,
      { node: process.versions.node, pnpm: pnpmVersion, dependencies: depsOk }))
  } catch (error) {
    push(check('runtime', 'Node / pnpm / 依赖', 'error', `检查失败：${error.message}`))
  }

  // 2. profile 配置
  try {
    validateProfile(profile)
    push(check('config', 'profile 配置', 'ok', `当前 profile：${activeProfile}（${profile.runMode}）`, { profile: activeProfile, ports: profile.ports, snapshotDir: profile.snapshotDir }))
  } catch (error) {
    push(check('config', 'profile 配置', 'error', error.message, error.details))
  }

  // 3. 快照与 manifest
  let snapshot = null
  let verification = null
  try {
    snapshot = core.snapshotManager.getCurrent(profile)
    verification = core.snapshotManager.verify(snapshot, { force: true })
    if (!verification.verified) {
      push(check('snapshot', '真实快照 manifest 与校验', 'error', `快照校验失败：${verification.errors[0] ?? '未知错误'}`, { snapshotId: verification.id, errors: verification.errors }))
    } else if (!verification.hasManifest) {
      push(check('snapshot', '真实快照 manifest 与校验', 'warn', `快照 ${verification.id} 来自迁移文库，缺少 manifest.json（数据校验通过）`, { snapshotId: verification.id, legacy: true }))
    } else {
      push(check('snapshot', '真实快照 manifest 与校验', 'ok', `快照 ${verification.id} 通过验证`, { snapshotId: verification.id, origin: verification.origin, books: verification.books, chapters: verification.chapters }))
    }
    push(check('library', 'library.db 完整性与外键', verification.integrity === 'ok' && verification.foreignKeyErrors === 0 ? 'ok' : 'error',
      verification.integrity === 'ok' && verification.foreignKeyErrors === 0 ? 'integrity_check=ok · 外键检查通过' : `完整性：${verification.integrity} · 外键错误 ${verification.foreignKeyErrors}`,
      { integrity: verification.integrity, foreignKeyErrors: verification.foreignKeyErrors }))
    push(check('images', '图片引用与 hash', verification.missingImages.length === 0 && verification.hashMismatches.length === 0 ? 'ok' : 'error',
      verification.missingImages.length === 0 && verification.hashMismatches.length === 0 ? `${verification.images} 张图片完整` : `缺失 ${verification.missingImages.length} · hash 不匹配 ${verification.hashMismatches.length}`,
      { images: verification.images, missing: verification.missingImages, mismatches: verification.hashMismatches }))
    let seeded = false
    const dbFile = path.join(snapshot.dir, 'library.db')
    if (existsSync(dbFile)) {
      const db = new DatabaseSync(dbFile, { readOnly: true })
      try {
        seeded = !!db.prepare("SELECT value FROM meta WHERE key = 'seed_version'").get()?.value
      } catch {} finally { db.close() }
    }
    push(check('fixtures', '是否混入 seed / fixture', seeded ? 'error' : 'ok', seeded ? '快照中存在 seed_version，混入了演示 fixture 数据' : '未发现 seed 标记', { seeded }))
  } catch (error) {
    push(check('snapshot', '真实快照 manifest 与校验', 'error', error.message, error instanceof HfError ? error.details : undefined))
    push(check('library', 'library.db 完整性与外键', 'error', '没有可用快照'))
    push(check('images', '图片引用与 hash', 'error', '没有可用快照'))
    push(check('fixtures', '是否混入 seed / fixture', 'error', '没有可用快照'))
  }

  // 4. 端口与服务真实 HTTP
  const status = await core.getStatusDetailed()
  const ports = status.runtime.ports ?? profile.ports
  const portChecks = []
  for (const name of ['gateway', 'api', 'ssr']) {
    const port = ports?.[name]
    const service = status.services?.[name]
    if (service?.status === 'healthy') { portChecks.push({ name, port, ok: true }); continue }
    const free = await checkPortFree(port)
    if (free) portChecks.push({ name, port, ok: true, free: true })
    else portChecks.push({ name, port, ok: false, pid: findPortOwner(port) })
  }
  const portErrors = portChecks.filter(item => !item.ok)
  push(check('ports', '端口空闲与占用', portErrors.length ? 'error' : 'ok',
    portErrors.length ? portErrors.map(item => `${item.port}${item.pid ? ` 已被 PID ${item.pid} 使用` : ' 被占用'}`).join('；') : '端口可用或已由当前预览服务监听',
    { ports: portChecks }))

  for (const name of ['gateway', 'api', 'ssr']) {
    const service = status.services?.[name]
    if (service?.status === 'healthy') {
      push(check(`http-${name}`, `${name.toUpperCase()} 真实 HTTP 响应`, 'ok', `HTTP ${service.healthStatus ?? 200} · ${service.lastHealthMs ?? '?'}ms · ${service.healthUrl}`, { port: service.port, pid: service.pid }))
    } else if (!service?.pid) {
      push(check(`http-${name}`, `${name.toUpperCase()} 真实 HTTP 响应`, 'warn', '预览服务未运行', { port: service?.port ?? ports?.[name] ?? null }))
    } else {
      push(check(`http-${name}`, `${name.toUpperCase()} 真实 HTTP 响应`, 'error', service.error ?? '健康检查失败', { port: service.port, pid: service.pid }))
    }
  }

  const hasErrors = checks.some(item => item.status === 'error')
  const hasWarnings = checks.some(item => item.status === 'warn')
  const summaryLines = checks.map(item => `${item.status === 'ok' ? '✓' : item.status === 'warn' ? '!' : '✗'} ${item.label}：${item.message}`)
  const summary = [`海风团预览诊断（${new Date().toISOString()}）`, ...summaryLines].join('\n')
  return {
    ok: !hasErrors,
    status: hasErrors ? 'error' : hasWarnings ? 'warn' : 'ok',
    checkedAt: new Date().toISOString(),
    profile: activeProfile,
    snapshot: snapshot ? { id: snapshot.id, verified: !!verification?.verified, books: snapshot.books, chapters: snapshot.chapters } : null,
    checks,
    summary,
    copyText: summary,
  }
}
