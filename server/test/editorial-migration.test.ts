import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { SCHEMA } from '../src/db/schema.ts'

test('旧双审库升级、离线回退与安全副本恢复保留各阶段的审核记录和书架设置', async context => {
  const root = mkdtempSync(path.join(tmpdir(), 'novel-review-upgrade-'))
  const filename = path.join(root, 'old.db')
  Object.assign(process.env, { DB_FILE: filename, UPLOAD_DIR: path.join(root, 'uploads'), AUTO_SEED: 'false', NODE_ENV: 'test' })
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const previous = new DatabaseSync(filename)
  try {
    previous.exec(SCHEMA.replace(",'outline'", '').replaceAll("  illustrations TEXT NOT NULL DEFAULT '[]',", '').replace("  checks TEXT NOT NULL DEFAULT '[]',", ''))
    previous.exec(`INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES('u','作者','writer','author','','','');
      INSERT INTO books(id,title,author,author_id,category,created_at,updated_at) VALUES('b','书','作者','u','科幻','','');
      INSERT INTO chapter_revisions(id,book_id,author_id,title,content,created_at) VALUES('r','b','u','稿件','正文',''),('r2','b','u','目录','说明','');
      INSERT INTO editorial_submissions(id,author_id,book_id,kind,request_id,fingerprint,status,mode,created_at,updated_at)
      VALUES('r','u','b','chapter','req','hash','initial','immediate','','');
      INSERT INTO editorial_events(submission_id,actor_id,action,created_at) VALUES('r','u','submit','');`)
  } finally { previous.close() }
  const backupDir = path.join(root, 'snapshots')
  const backup = (...args: string[]) => execFileSync(process.execPath, ['server/scripts/backup.ts', ...args], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    env: { ...process.env, BACKUP_DIR: backupDir }, windowsHide: true, encoding: 'utf8',
  })
  backup()
  const original = readdirSync(backupDir)[0]!
  const { get, run, closeDatabase } = await import('../src/db/client.ts')
  try {
    assert.equal(get('PRAGMA foreign_keys')?.foreign_keys, 1)
    assert.equal(get('SELECT checks FROM editorial_events JOIN editorial_submissions s ON s.id=submission_id')?.checks, '[]')
    assert.equal(get('SELECT illustrations FROM chapter_revisions')?.illustrations, '[]')
    run(`INSERT INTO editorial_submissions(id,author_id,book_id,kind,request_id,fingerprint,status,mode,created_at,updated_at)
      VALUES('r2','u','b','outline','req2','hash','initial','immediate','','')`)
    assert.throws(() => run("DELETE FROM editorial_submissions WHERE id='r'"))
    run("INSERT INTO shelf_items(user_id,book_id,added_at) VALUES('u','b','')")
    run("INSERT INTO shelf_preferences(user_id,book_id,group_name,notify) VALUES('u','b','日常',0)")
    assert.equal(get('PRAGMA foreign_key_check'), undefined)
  } finally { closeDatabase() }
  backup('--restore', original, '--offline')
  const rolledBack = new DatabaseSync(filename, { readOnly: true })
  try {
    assert.equal(rolledBack.prepare('PRAGMA foreign_key_check').get(), undefined)
    assert.equal(rolledBack.prepare('SELECT action FROM editorial_events WHERE submission_id=?').get('r')?.action, 'submit')
    assert.equal(rolledBack.prepare('SELECT status FROM editorial_submissions WHERE id=?').get('r')?.status, 'initial')
    assert.equal(rolledBack.prepare('SELECT id FROM editorial_submissions WHERE id=?').get('r2'), undefined)
    assert.equal(rolledBack.prepare("SELECT name FROM pragma_table_info('editorial_events') WHERE name='checks'").get(), undefined)
  } finally { rolledBack.close() }
  const safety = readdirSync(root).find(name => name.startsWith('old.db.before-restore-'))
  assert.ok(safety)
  backup('--restore', path.join(root, safety), '--offline')
  const recovered = new DatabaseSync(filename, { readOnly: true })
  try {
    assert.equal(recovered.prepare('PRAGMA foreign_key_check').get(), undefined)
    assert.equal(recovered.prepare('SELECT kind FROM editorial_submissions WHERE id=?').get('r2')?.kind, 'outline')
    assert.equal(recovered.prepare('SELECT group_name FROM shelf_preferences WHERE user_id=? AND notify=0').get('u')?.group_name, '日常')
  } finally { recovered.close() }
})
