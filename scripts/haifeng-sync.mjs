import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

import { syncContent } from './hf/content-sync.mjs'
import { validateSnapshotDir } from './hf/snapshots.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')

function mediaSync(directory, uploads, apply) {
  const created = []
  const seen = new Set()
  let missing = 0
  const copy = (zone, filename, expected) => {
    if (seen.has(filename)) return
    seen.add(filename)
    const source = path.join(directory, 'uploads', zone, filename)
    const folder = path.join(uploads, zone)
    const destination = path.join(folder, filename)
    if (realpathSync(source) !== source || (existsSync(folder) && realpathSync(folder) !== folder)) throw new Error('媒体路径不能包含链接')
    const bytes = readFileSync(source)
    const digest = hash(bytes)
    if (expected && digest !== expected) throw new Error('图片校验失败')
    if (existsSync(destination)) {
      if (!lstatSync(destination).isFile() || hash(readFileSync(destination)) !== digest) throw new Error('本地存在同名不同内容的媒体')
      return
    }
    missing++
    if (!apply) return
    mkdirSync(folder, { recursive: true })
    writeFileSync(destination, bytes, { flag: 'wx' })
    created.push(destination)
  }
  return {
    includeMedia(url, cover) {
      const match = /^\/uploads\/([a-f0-9]{2})\/([a-f0-9]{64})\.webp$/.exec(url)
      if (!match || !match[2].startsWith(match[1])) throw new Error('无效的公开图片路径')
      copy(match[1], match[2] + '.webp', match[2])
      if (cover) copy(match[1], match[2] + '-480.webp')
    },
    get missing() { return missing },
    undo() { for (const file of created) unlinkSync(file) },
  }
}

async function main() {
  const { values: { apply, offline }, positionals } = parseArgs({
    options: { apply: { type: 'boolean', default: false }, offline: { type: 'boolean', default: false } }, allowPositionals: true,
  })
  if (!process.env.DB_FILE?.trim() || !process.env.UPLOAD_DIR?.trim() || positionals.length !== 1 || (apply && !offline)) {
    throw new Error('请指定独立 DB_FILE、UPLOAD_DIR，运行 pnpm server:sync <快照目录> [--apply --offline]')
  }
  const directory = realpathSync(positionals[0])
  const dbFile = realpathSync(process.env.DB_FILE)
  const uploads = realpathSync(process.env.UPLOAD_DIR)
  const within = (parent, file) => !path.relative(parent, file).startsWith('..') && !path.isAbsolute(path.relative(parent, file))
  if (within(directory, dbFile) || within(directory, uploads) || within(uploads, directory) || within(uploads, dbFile) ||
    !lstatSync(uploads).isDirectory() || !lstatSync(dbFile).isFile()) throw new Error('业务库、上传目录和快照必须分离')
  const validated = validateSnapshotDir(directory)
  if (!validated.verified || !validated.books || !validated.manifest?.librarySha256 || !validated.manifest.origin) {
    throw new Error('仅支持通过完整性检查、包含来源与数据库哈希的受管快照')
  }
  const library = path.join(directory, 'library.db')
  if (realpathSync(library) !== library || existsSync(library + '-wal')) throw new Error('快照必须是独立的只读数据库文件')
  const source = new DatabaseSync(library, { readOnly: true })
  const media = mediaSync(directory, uploads, apply)
  let target
  try {
    source.exec('BEGIN')
    let relocate
    if (apply) {
      const { db } = await import('../server/src/db/client.ts')
      target = db
      const { relocateParagraphComments } = await import('../server/src/services/comment-anchors.service.ts')
      relocate = relocateParagraphComments
    } else target = new DatabaseSync(dbFile, { readOnly: true })
    target.exec(apply ? 'BEGIN IMMEDIATE' : 'BEGIN')
    const report = syncContent(source, target, { apply, relocate, includeMedia: media.includeMedia })
    if (target.prepare('PRAGMA foreign_key_check').get()) throw new Error('目标库外键检查未通过')
    target.exec('COMMIT')
    return { mode: apply ? 'apply' : 'preview', ...report, media: media.missing }
  } catch (error) {
    if (target?.isTransaction) target.exec('ROLLBACK')
    media.undo()
    throw error
  } finally {
    target?.close()
    source.close()
  }
}

try {
  console.log(JSON.stringify(await main()))
} catch (error) {
  console.error(JSON.stringify({ code: 'CONTENT_SYNC_FAILED', message: error.message }))
  process.exitCode = 1
}
