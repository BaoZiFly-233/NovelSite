import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import path from 'node:path'

import { config } from '../src/config.ts'
import { db, get } from '../src/db/client.ts'

/**
 * SQLite 备份 / 恢复工具。
 *   pnpm server:backup              生成一致性快照
 *   pnpm server:backup --list       查看备份
 *   pnpm server:backup --prune 14   只保留最近 14 天
 *   pnpm server:backup --restore <file>
 */
const backupDir = process.env.BACKUP_DIR ?? path.join(path.dirname(config.dbFile), 'backups')
mkdirSync(backupDir, { recursive: true })

const args = process.argv.slice(2)

if (args.includes('--list')) {
  const files = listBackups()
  if (!files.length) console.log('没有备份')
  for (const file of files) console.log(`${file.name}\t${(file.size / 1024 / 1024).toFixed(1)}MB\t${file.mtime.toISOString()}`)
  process.exit(0)
}

const restoreIndex = args.indexOf('--restore')
if (restoreIndex >= 0) {
  const file = args[restoreIndex + 1]
  if (!file) {
    console.error('用法：pnpm server:backup --restore <备份文件>')
    process.exit(1)
  }
  const source = path.isAbsolute(file) ? file : path.join(backupDir, file)
  if (!existsSync(source)) {
    console.error(`备份不存在：${source}`)
    process.exit(1)
  }
  const safety = `${config.dbFile}.before-restore-${stamp()}`
  if (existsSync(config.dbFile)) copyFileSync(config.dbFile, safety)
  copyFileSync(source, config.dbFile)
  console.log(`已从 ${source} 恢复。恢复前副本：${safety}`)
  process.exit(0)
}

const pruneIndex = args.indexOf('--prune')
if (pruneIndex >= 0) {
  const days = Number(args[pruneIndex + 1] ?? 14)
  const cutoff = Date.now() - days * 86_400_000
  let removed = 0
  for (const file of listBackups()) {
    if (file.mtime.getTime() < cutoff) {
      unlinkSync(path.join(backupDir, file.name))
      removed += 1
    }
  }
  console.log(`已删除 ${removed} 个超过 ${days} 天的备份`)
  process.exit(0)
}

// 一致性快照：VACUUM INTO 会等待当前写入完成并生成完整副本
const integrity = get<{ integrity_check: string }>('PRAGMA integrity_check')
if (integrity?.integrity_check !== 'ok') {
  console.error(`数据库完整性检查失败：${integrity?.integrity_check}`)
  process.exit(1)
}
const target = path.join(backupDir, `novelsite-${stamp()}.db`)
db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`)
const size = statSync(target).size
console.log(`备份完成：${target} (${(size / 1024 / 1024).toFixed(1)}MB)`)
console.log(`完整性：ok · 表数量：${get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'")?.n ?? 0}`)

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function listBackups(): Array<{ name: string; size: number; mtime: Date }> {
  return readdirSync(backupDir)
    .filter((f: string) => f.endsWith('.db'))
    .map((name: string) => {
      const stat = statSync(path.join(backupDir, name))
      return { name, size: stat.size, mtime: stat.mtime }
    })
    .sort((a: { mtime: Date }, b: { mtime: Date }) => b.mtime.getTime() - a.mtime.getTime())
}
