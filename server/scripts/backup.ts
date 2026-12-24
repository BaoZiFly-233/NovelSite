import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { config } from '../src/config.ts'

const backupDir = path.resolve(process.env.BACKUP_DIR ?? path.join(path.dirname(config.dbFile), 'backups'))
mkdirSync(backupDir, { recursive: true })
const args = process.argv.slice(2)

function verify(file: string, drill = false): void {
  const source = new DatabaseSync(file, { readOnly: true })
  let directory: string | undefined
  try {
    const checks = source.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>
    if (checks.length !== 1 || checks[0]?.integrity_check !== 'ok') throw new Error(`备份完整性检查失败：${file}`)
    if (source.prepare('PRAGMA foreign_key_check').all().length) throw new Error(`备份外键检查失败：${file}`)
    if (drill) {
      directory = mkdtempSync(path.join(tmpdir(), 'novelsite-restore-drill-'))
      const restored = path.join(directory, 'restored.db')
      source.exec(`VACUUM INTO '${restored.replaceAll("'", "''")}'`)
      const database = new DatabaseSync(restored, { readOnly: true })
      try {
        const tables = source.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'books_fts%' ORDER BY name").all() as Array<{ name: string }>
        for (const { name } of tables) {
          const identifier = `"${name.replaceAll('"', '""')}"`
          const original = source.prepare(`SELECT COUNT(*) AS total FROM ${identifier}`).get()?.total
          const recovered = database.prepare(`SELECT COUNT(*) AS total FROM ${identifier}`).get()?.total
          if (original !== recovered) throw new Error(`恢复演练行数不符：${name}`)
        }
        if (database.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('恢复演练完整性检查失败')
      } finally { database.close() }
    }
    console.log(`完整性：ok${drill ? ' · 恢复演练：ok' : ''} · ${file}`)
  } finally {
    source.close()
    if (directory) rmSync(directory, { recursive: true, force: true })
  }
}

function listBackups() {
  return readdirSync(backupDir).filter((name) => /^novelsite-[\w-]+\.db$/.test(name)).map((name) => {
    const stat = statSync(path.join(backupDir, name))
    return { name, size: stat.size, mtime: stat.mtime }
  }).sort((first, second) => second.mtime.getTime() - first.mtime.getTime())
}

function stamp(): string {
  return `${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${process.pid}`
}

const verifyIndex = args.indexOf('--verify')
const restoreIndex = args.indexOf('--restore')
if (args.includes('--list')) {
  for (const file of listBackups()) console.log(`${file.name}\t${(file.size / 1024 / 1024).toFixed(1)}MB\t${file.mtime.toISOString()}`)
} else if (args.includes('--verify-all')) {
  const files = listBackups()
  if (!files.length) throw new Error('没有可校验的备份')
  for (const file of files) verify(path.join(backupDir, file.name), args.includes('--restore-drill'))
} else if (verifyIndex >= 0) {
  const file = args[verifyIndex + 1]
  if (!file) throw new Error('用法：pnpm server:backup --verify <备份文件> [--restore-drill]')
  verify(path.isAbsolute(file) ? file : path.join(backupDir, file), args.includes('--restore-drill'))
} else if (restoreIndex >= 0) {
  const file = args[restoreIndex + 1]
  if (!file || !args.includes('--offline')) throw new Error('请先停止 API，再执行 --restore <备份文件> --offline')
  const source = path.resolve(path.isAbsolute(file) ? file : path.join(backupDir, file))
  if (source === path.resolve(config.dbFile)) throw new Error('备份源不能是当前数据库')
  verify(source, true)
  for (const suffix of ['-wal', '-shm']) {
    if (existsSync(config.dbFile + suffix)) throw new Error('数据库仍有 WAL/SHM 文件，请确认 API 已停止')
  }
  mkdirSync(path.dirname(config.dbFile), { recursive: true })
  const safety = `${config.dbFile}.before-restore-${stamp()}`
  if (existsSync(config.dbFile)) {
    try {
      const current = new DatabaseSync(config.dbFile)
      try { current.exec(`PRAGMA busy_timeout = 5000; VACUUM INTO '${safety.replaceAll("'", "''")}'`) } finally { current.close() }
    } catch {
      // 目标库已损坏时退回原始字节备份，不阻塞灾难恢复
      try { if (existsSync(safety)) unlinkSync(safety) } catch {}
      copyFileSync(config.dbFile, safety)
    }
  }
  const staged = `${config.dbFile}.restoring-${stamp()}`
  try {
    copyFileSync(source, staged)
    renameSync(staged, config.dbFile)
  } catch (error) {
    try { if (existsSync(staged)) unlinkSync(staged) } catch {}
    throw error
  }
  console.log(`已恢复：${source} · 恢复前快照：${safety}`)
} else if (args.includes('--prune')) {
  const days = Number(args[args.indexOf('--prune') + 1] ?? 14)
  if (!Number.isFinite(days) || days < 1) throw new Error('保留天数必须至少为 1')
  const files = listBackups()
  const cutoff = Date.now() - days * 86_400_000
  let removed = 0
  for (const file of files.slice(1)) {
    if (file.mtime.getTime() < cutoff) { unlinkSync(path.join(backupDir, file.name)); removed += 1 }
  }
  console.log(`已删除 ${removed} 个超过 ${days} 天的备份，至少保留最新一份`)
} else {
  const name = `novelsite-${stamp()}.db`
  const temp = path.join(backupDir, `.tmp-${name}`)
  const target = path.join(backupDir, name)
  if (!existsSync(config.dbFile)) throw new Error(`数据库不存在：${config.dbFile}`)
  try {
    const database = new DatabaseSync(config.dbFile)
    try { database.exec(`PRAGMA busy_timeout = 5000; VACUUM INTO '${temp.replaceAll("'", "''")}'`) } finally { database.close() }
    verify(temp)
    renameSync(temp, target)
  } catch (error) {
    try { if (existsSync(temp)) unlinkSync(temp) } catch {}
    throw error
  }
  console.log(`备份完成：${target} (${(statSync(target).size / 1024 / 1024).toFixed(1)}MB)`)
}
