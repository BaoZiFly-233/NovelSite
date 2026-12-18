import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

test('备份完整性、恢复演练、离线恢复与异常输入', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-backup-test-'))
  const databaseFile = path.join(directory, 'source.db')
  const backupDir = path.join(directory, 'backups')
  const database = new DatabaseSync(databaseFile)
  database.exec("CREATE TABLE sample(id INTEGER PRIMARY KEY, content TEXT); INSERT INTO sample VALUES(1, '原始内容')")
  database.close()
  const execute = (...args: string[]) => spawnSync(process.execPath, ['server/scripts/backup.ts', ...args], {
    cwd: path.resolve(import.meta.dirname, '../..'), env: { ...process.env, DB_FILE: databaseFile, UPLOAD_DIR: path.join(directory,'uploads'), BACKUP_DIR: backupDir }, encoding: 'utf8', windowsHide: true,
  })
  try {
    const backup = execute()
    assert.equal(backup.status, 0, backup.stderr)
    const filename = readdirSync(backupDir)[0]!
    assert.equal(execute('--verify-all', '--restore-drill').status, 0)
    assert.notEqual(execute('--prune', '0').status, 0)
    assert.notEqual(execute('--restore', filename).status, 0)
    const changed = new DatabaseSync(databaseFile)
    changed.exec("UPDATE sample SET content = '新内容'")
    changed.close()
    const restored = execute('--restore', filename, '--offline')
    assert.equal(restored.status, 0, restored.stderr)
    const result = new DatabaseSync(databaseFile, { readOnly: true })
    assert.equal(result.prepare('SELECT content FROM sample').get()?.content, '原始内容')
    result.close()
    assert.equal(execute('--verify', 'missing.db').status, 1)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
