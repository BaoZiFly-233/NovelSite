import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { HfError } from './errors.mjs'

const identity = 'id, name, handle, email, password_hash, password_salt, hue, bio, badges, joined_at, status, created_at, updated_at'
const linked = {
  verified_emails: 'user_id, email, verified_at',
  account_factors: 'user_id, sealed, pending_session, expires_at, last_counter, enabled_at',
  recovery_codes: 'user_id, digest',
  trusted_devices: 'id, user_id, digest, agent, expires_at',
  sessions: 'id, user_id, token_hash, user_agent, ip, expires_at, created_at, last_used_at, revoked_at',
}

export function localAccounts(profile) {
  return profile.profile === 'real-readonly' && profile.runMode === 'readonly'
}

function transfer(store, runDir, save) {
  const folder = path.join(store.dir, 'private')
  const archive = path.join(folder, 'readers.sqlite')
  const library = path.join(runDir, 'library.db')
  const temporary = archive + '.' + randomUUID() + '.tmp'
  let created = false
  if (!save && !existsSync(archive)) return
  let database
  try {
    if (path.dirname(runDir) !== store.runsDir || !lstatSync(runDir).isDirectory() || !lstatSync(library).isFile()) throw new Error()
    if (save) mkdirSync(folder, { recursive: true, mode: 0o700 })
    if (!lstatSync(folder).isDirectory() || (existsSync(archive) && !lstatSync(archive).isFile())) throw new Error()
    database = new DatabaseSync(library)
    database.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
    if (save) {
      if (!existsSync(archive) && !database.prepare('SELECT 1 FROM users WHERE password_hash IS NOT NULL').get()) return
      writeFileSync(temporary, '', { flag: 'wx', mode: 0o600 })
      created = true
    }
    database.prepare('ATTACH DATABASE ? AS readers').run(save ? temporary : archive)
    database.exec('BEGIN')
    if (save) {
      database.exec(`CREATE TABLE readers.users AS SELECT ${identity} FROM main.users
        WHERE role='reader' AND password_hash IS NOT NULL AND password_salt IS NOT NULL`)
      for (const [table, columns] of Object.entries(linked)) {
        database.exec(`CREATE TABLE readers.${table} AS SELECT ${columns} FROM main.${table}
          WHERE user_id IN (SELECT id FROM readers.users)`)
      }
    } else {
      database.exec(`INSERT INTO main.users (${identity}, role) SELECT ${identity}, 'reader' FROM readers.users`)
      for (const [table, columns] of Object.entries(linked)) {
        database.exec(`INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM readers.${table}
          WHERE user_id IN (SELECT id FROM readers.users)`)
      }
    }
    database.exec('COMMIT')
    database.close()
    database = null
    if (save) {
      renameSync(temporary, archive)
      created = false
    }
  } catch {
    throw new HfError('PREVIEW_ACCOUNTS_FAILED', save ? '本机账号保存失败，已保留运行副本' : '无法恢复本机预览账号，已保留原账号文件', {
      exitCode: 3, recovery: '请检查本机预览目录的权限和可用空间后重试',
    })
  } finally {
    database?.close()
    if (created) rmSync(temporary, { force: true })
  }
}

export function restoreReaders(store, runDir) {
  transfer(store, runDir, false)
}

export function saveReaders(store, state) {
  if (!state.runId || state.previewAccounts !== 'local' || state.profile !== 'real-readonly' || !state.readOnly) return
  if (state.runDir !== path.join(store.runsDir, state.runId)) throw new HfError('PREVIEW_ACCOUNTS_FAILED', '预览运行目录不匹配')
  transfer(store, state.runDir, true)
}
