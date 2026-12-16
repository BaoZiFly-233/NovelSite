import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

import { HfError } from './errors.mjs'
import { REPO_ROOT, gitCommit, readCatalogOrigin, resolveSnapshotDir } from './config.mjs'
import { SNAPSHOT_ORIGIN } from './constants.mjs'

const DATE_STAGE_LABELS = [
  ['catalog', '读取公开作品目录'],
  ['download', '元数据与章节下载完成'],
  ['images', '图片与 hash 校验完成'],
  ['import', '导入新的 library.db'],
  ['validate', 'integrity_check / foreign_key_check'],
  ['switch', '原子切换 latest'],
  ['restart', '重启预览服务'],
]

function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function sha256File(file) {
  return sha256Buffer(readFileSync(file))
}

function imageDimensions(buffer) {
  if (!buffer || buffer.length < 10) return null
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && buffer.length >= 24) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  if (buffer.toString('ascii', 0, 6) === 'GIF87a' || buffer.toString('ascii', 0, 6) === 'GIF89a') {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) }
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset++; continue }
      const marker = buffer[offset + 1]
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue }
      const length = buffer.readUInt16BE(offset + 2)
      if (length < 2) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5) }
      }
      offset += 2 + length
    }
    return null
  }
  if (buffer.length < 20 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null
  let offset = 12
  while (offset + 8 <= buffer.length) {
    const chunk = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const data = offset + 8
    if (data + size > buffer.length) break
    if (chunk === 'VP8X' && size >= 10) {
      const width = 1 + (buffer[data + 4] | (buffer[data + 5] << 8) | (buffer[data + 6] << 16))
      const height = 1 + (buffer[data + 7] | (buffer[data + 8] << 8) | (buffer[data + 9] << 16))
      return { width, height }
    }
    if (chunk === 'VP8L' && size >= 5 && buffer[data] === 0x2f) {
      const b1 = buffer[data + 1], b2 = buffer[data + 2], b3 = buffer[data + 3], b4 = buffer[data + 4]
      const width = 1 + (b1 | ((b2 & 0x3f) << 8))
      const height = 1 + (((b2 >> 6) & 0x03) | (b3 << 2) | ((b4 & 0x0f) << 10))
      return { width, height }
    }
    if (chunk === 'VP8 ' && size >= 10 && buffer[data + 3] === 0x9d && buffer[data + 4] === 0x01 && buffer[data + 5] === 0x2a) {
      const width = buffer.readUInt16LE(data + 6) & 0x3fff
      const height = buffer.readUInt16LE(data + 8) & 0x3fff
      return { width, height }
    }
    offset = data + size + (size % 2)
  }
  return null
}

function dateStamp(date = new Date()) {
  return date.toISOString().slice(0, 10).replaceAll('-', '')
}

function snapshotDirDate(dir) {
  try { return dateStamp(statSync(path.join(dir, 'library.db')).mtime) } catch { return dateStamp() }
}

function listUploadFiles(uploadsDir) {
  const files = []
  if (!existsSync(uploadsDir)) return files
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) {
        const relative = path.relative(uploadsDir, full).replaceAll('\\', '/')
        const info = statSync(full)
        files.push({ relative, full, size: info.size, mtimeMs: info.mtimeMs })
      }
    }
  }
  walk(uploadsDir)
  files.sort((a, b) => a.relative.localeCompare(b.relative))
  return files
}

function readManifest(dir) {
  const file = path.join(dir, 'manifest.json')
  if (!existsSync(file)) return { manifest: null, error: null, mtimeMs: 0, size: 0 }
  try {
    const stat = statSync(file)
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return { manifest: null, error: 'manifest.json 格式不正确', mtimeMs: stat.mtimeMs, size: stat.size }
    return { manifest, error: null, mtimeMs: stat.mtimeMs, size: stat.size }
  } catch (error) {
    return { manifest: null, error: `manifest.json 无法解析：${error.message}`, mtimeMs: 0, size: 0 }
  }
}

function folderSnapshotId(dir, folderName, manifest, dbStat) {
  if (manifest && typeof manifest.id === 'string' && manifest.id.trim()) return manifest.id.trim()
  if (/^hf-[0-9]{8}-[a-z0-9]{6}$/i.test(folderName)) return folderName
  if (/^hf-/.test(folderName)) return folderName
  const folderDate = /^\d{8}/.test(folderName) ? folderName.slice(0, 8) : null
  const stamp = folderDate ?? snapshotDirDate(dir)
  const seed = `${folderName}:${dbStat?.size ?? 0}:${Math.floor(dbStat?.mtimeMs ?? 0)}`
  return `hf-${stamp}-${sha256Buffer(Buffer.from(seed)).slice(0, 6)}`
}

function readOriginFromCatalog(dir) {
  return readCatalogOrigin(dir)
}

function collectImageReferences(db) {
  const refs = new Set()
  const add = (value) => {
    if (typeof value !== 'string') return
    for (const match of value.matchAll(/\/uploads\/[A-Za-z0-9_./%-]+\.(?:webp|png|jpe?g|gif|svg)/gi)) refs.add(match[0])
  }
  const queries = [
    'SELECT cover_url AS v FROM books WHERE cover_url IS NOT NULL',
    'SELECT pictures AS v FROM chapter_art',
    'SELECT avatar_url AS v FROM users WHERE avatar_url IS NOT NULL',
    'SELECT image AS v FROM promos WHERE image IS NOT NULL',
    'SELECT url AS v FROM profile_banners',
    'SELECT url AS v FROM comic_assets',
    'SELECT url AS v FROM comment_media',
  ]
  for (const sql of queries) {
    try {
      for (const row of db.prepare(sql).all()) add(row.v)
    } catch { /* 兼容旧库缺失可选表 */ }
  }
  return [...refs].sort()
}

function validateSnapshotDir(dir, options = {}) {
  const errors = []
  const dbFile = path.join(dir, 'library.db')
  const uploadsDir = path.join(dir, 'uploads')
  const folderName = path.basename(dir)
  const manifestInfo = readManifest(dir)
  const manifest = manifestInfo.manifest
  if (manifestInfo.error) errors.push(manifestInfo.error)
  if (!existsSync(dbFile)) errors.push('缺少 library.db')
  if (!existsSync(uploadsDir)) errors.push('缺少 uploads 目录')
  if (!existsSync(dbFile)) return { dir, id: folderName, folderName, verified: false, errors, books: 0, chapters: 0, images: 0, schemaVersion: null, origin: manifest?.origin ?? null, librarySha256: null, manifest, manifestError: manifestInfo.error }
  let dbStat
  try { dbStat = statSync(dbFile) } catch { dbStat = null }
  const id = options.id ?? folderSnapshotId(dir, folderName, manifest, dbStat)
  const files = listUploadFiles(uploadsDir)
  const fileSignature = sha256Buffer(Buffer.from(files.map(file => `${file.relative}:${file.size}:${Math.round(file.mtimeMs)}`).join('\n'))).slice(0, 16)
  const cacheKey = `${id}|${dbStat?.size ?? 0}|${Math.round(dbStat?.mtimeMs ?? 0)}|${Math.round(manifestInfo.mtimeMs)}|${manifestInfo.size}|${fileSignature}`
  let cache = null
  if (!options.force) {
    try { cache = (options.store?.readCache?.() ?? {})[id] } catch {}
    if (cache && cache.key === cacheKey && cache.result?.verified !== undefined && !options.ignoreCache) {
      return { ...cache.result, dir, folderName, cached: true }
    }
  }
  const uploadsRelative = files.map(file => file.relative)
  const uploadsSet = new Set(uploadsRelative)
  let schemaVersion = 1
  let books = 0
  let chapters = 0
  let unresolvedParagraphs = 0
  let foreignKeyErrors = 0
  let integrity = 'unknown'
  let librarySha256 = null
  const missingImages = []
  const missingThumbnails = []
  const invalidThumbnails = []
  const hashMismatches = []
  const dimensionMismatches = []
  const imageDimensionErrors = []
  const uuidErrors = []
  const orderErrors = []
  const comicErrors = []
  const privacyErrors = []
  const expectedDimensions = new Map()
  const imageInfo = new Map()
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  let imageRefs = []
  try {
    librarySha256 = sha256File(dbFile)
    const db = new DatabaseSync(dbFile, { readOnly: true })
    try {
      const integrityRows = db.prepare('PRAGMA integrity_check').all()
      integrity = integrityRows.map(row => row.integrity_check).join(',')
      if (integrity !== 'ok') errors.push(`SQLite integrity_check 失败：${integrity}`)
      foreignKeyErrors = db.prepare('PRAGMA foreign_key_check').all().length
      if (foreignKeyErrors) errors.push(`SQLite 外键检查失败：${foreignKeyErrors} 条`)
      books = Number(db.prepare('SELECT COUNT(*) AS n FROM books').get()?.n ?? 0)
      chapters = Number(db.prepare('SELECT COUNT(*) AS n FROM chapters').get()?.n ?? 0)
      try {
        const meta = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()
        schemaVersion = Number(meta?.value ?? 1)
      } catch { schemaVersion = 1 }
      if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
        schemaVersion = 1
        errors.push('schema_version 无效')
      }
      const bookColumns = new Set(db.prepare('PRAGMA table_info(books)').all().map(row => row.name))
      const chapterColumns = new Set(db.prepare('PRAGMA table_info(chapters)').all().map(row => row.name))
      if (!bookColumns.has('format') || !bookColumns.has('page_count') || !chapterColumns.has('page_count')) {
        errors.push('快照 schema 缺少 format/page_count 字段')
      }
      // 真实来源 UUID、归属与顺序校验
      try {
        const badBooks = db.prepare('SELECT id FROM books').all().filter(row => !uuidPattern.test(String(row.id)))
        const badChapters = db.prepare('SELECT id, book_id FROM chapters').all().filter(row => !uuidPattern.test(String(row.id)))
        if (badBooks.length) uuidErrors.push(`作品 ID 不是 UUID：${badBooks.slice(0, 3).map(row => row.id).join(', ')}`)
        if (badChapters.length) uuidErrors.push(`章节 ID 不是 UUID：${badChapters.slice(0, 3).map(row => row.id).join(', ')}`)
        const badAuthors = db.prepare("SELECT id FROM users WHERE role = 'author'").all().filter(row => !uuidPattern.test(String(row.id)))
        if (badAuthors.length) uuidErrors.push(`作者 ID 不是 UUID：${badAuthors.slice(0, 3).map(row => row.id).join(', ')}`)
        const nonPublic = Number(db.prepare("SELECT COUNT(*) AS n FROM books WHERE visibility != 'public'").get()?.n ?? 0)
        if (nonPublic) uuidErrors.push(`存在 ${nonPublic} 部非公开作品`)
        const badOrder = db.prepare(`SELECT b.id, b.title, b.chapters_count, COUNT(c.id) AS n,
          COALESCE(MIN(c.chapter_index), 0) AS mn, COALESCE(MAX(c.chapter_index), -1) AS mx,
          COUNT(DISTINCT c.chapter_index) AS distinct_n
          FROM books b LEFT JOIN chapters c ON c.book_id = b.id GROUP BY b.id`).all().filter(row =>
          Number(row.n) !== Number(row.chapters_count) || Number(row.n) === 0 || Number(row.mn) !== 0 || Number(row.mx) !== Number(row.n) - 1 || Number(row.distinct_n) !== Number(row.n))
        if (badOrder.length) orderErrors.push(`${badOrder.length} 部作品的章节归属或顺序不连续（${badOrder.slice(0, 2).map(row => row.title).join('、')}）`)
        const demoChapters = Number(db.prepare('SELECT COUNT(*) AS n FROM chapters WHERE is_demo != 0').get()?.n ?? 0)
        if (demoChapters) uuidErrors.push(`包含 ${demoChapters} 个 is_demo 标记章节`)
        const bookFormatRows = bookColumns.has('format') ? db.prepare("SELECT id, format FROM books").all() : []
        for (const book of bookFormatRows) {
          const chapterRows = db.prepare('SELECT c.id, c.page_count, COUNT(p.para_index) AS paras, ca.pictures FROM chapters c LEFT JOIN paragraphs p ON p.chapter_id = c.id LEFT JOIN chapter_art ca ON ca.chapter_id = c.id WHERE c.book_id = ? GROUP BY c.id').all(book.id)
          for (const row of chapterRows) {
            let pictures = []
            if (row.pictures) {
              try { pictures = JSON.parse(row.pictures); if (!Array.isArray(pictures)) throw new Error() } catch { comicErrors.push(`章节图片数据无法解析：${row.id}`); continue }
            }
            const anchors = pictures.map(pic => Number(pic?.anchor))
            if (book.format === 'comic') {
              const pageCount = Number(row.page_count ?? 0)
              if (pageCount <= 0 || pictures.length !== pageCount || Number(row.paras) !== pageCount || anchors.some((anchor, index) => anchor !== index)) {
                comicErrors.push(`漫画章节页与段落/插图不对应：${row.id}`)
              }
            } else if (anchors.some(anchor => !Number.isInteger(anchor) || anchor < 0 || anchor >= Number(row.paras))) {
              comicErrors.push(`章节插图锚点超出段落范围：${row.id}`)
            }
            for (const pic of pictures) {
              if (!pic || typeof pic.url !== 'string') continue
              if (Number.isFinite(Number(pic.width)) && Number.isFinite(Number(pic.height))) {
                const list = expectedDimensions.get(pic.url) ?? []
                list.push({ width: Number(pic.width), height: Number(pic.height), chapterId: row.id })
                expectedDimensions.set(pic.url, list)
              }
            }
          }
        }
      } catch (error) {
        comicErrors.push(`归属/顺序/漫画校验失败：${error.message}`)
      }
      // 真实只读快照不得混入评论、互动、会话、生产账号凭证
      const forbiddenTables = ['comments', 'reviews', 'posts', 'booklists', 'notifications', 'sessions', 'comment_media', 'comment_uploads', 'tieba_reviews']
      for (const table of forbiddenTables) {
        try {
          const count = Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0)
          if (count > 0) privacyErrors.push(`${table} 包含 ${count} 条非公开/互动数据`)
        } catch { /* 旧库可能缺少可选表 */ }
      }
      try {
        const credentialRows = Number(db.prepare('SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL OR email IS NOT NULL').get()?.n ?? 0)
        if (credentialRows > 0) privacyErrors.push(`包含 ${credentialRows} 个带密码或邮箱的用户账号`)
      } catch {}
      try {
        const rows = db.prepare("SELECT content FROM paragraphs WHERE content GLOB '$*'").all()
        unresolvedParagraphs = rows.filter(row => /^\$[a-f0-9]+$/i.test(String(row.content ?? '').trim())).length
        if (unresolvedParagraphs) errors.push(`发现 ${unresolvedParagraphs} 个 unresolved paragraphs`)
      } catch { unresolvedParagraphs = 0 }
      imageRefs = collectImageReferences(db)
      for (const [url] of expectedDimensions) if (!imageRefs.includes(url)) imageRefs.push(url)
      const coverUrls = []
      try {
        for (const row of db.prepare('SELECT cover_url AS coverUrl FROM books WHERE cover_url IS NOT NULL').all()) {
          if (typeof row.coverUrl === 'string' && row.coverUrl.includes('/uploads/') && row.coverUrl.endsWith('.webp') && !row.coverUrl.endsWith('-480.webp')) coverUrls.push(row.coverUrl)
        }
      } catch { /* 旧库缺少 cover_url 时跳过 */ }
      for (const coverUrl of coverUrls) {
        const thumbnail = coverUrl.replace(/\.webp$/, '-480.webp')
        const relative = thumbnail.replace(/^\/+/, '').replace(/^uploads\//, '')
        const file = path.join(uploadsDir, relative)
        if (!relative || relative.includes('..') || !existsSync(file) || !uploadsSet.has(relative)) {
          missingThumbnails.push(thumbnail)
          continue
        }
        let buffer = null
        try { buffer = readFileSync(file) } catch { invalidThumbnails.push(thumbnail); continue }
        const dims = imageDimensions(buffer)
        if (!dims || !dims.width || !dims.height) invalidThumbnails.push(thumbnail)
      }
      for (const url of imageRefs) {
        const relative = url.replace(/^\/+/, '').replace(/^uploads\//, '')
        const file = path.join(uploadsDir, relative)
        if (!relative || relative.includes('..') || !existsSync(file) || !uploadsSet.has(relative)) {
          missingImages.push(url)
          continue
        }
        const base = path.basename(file)
        const match = /^([a-f0-9]{64})\.webp$/i.exec(base)
        let buffer = null
        try { buffer = readFileSync(file) } catch { imageDimensionErrors.push(url); continue }
        if (match) {
          const actual = sha256Buffer(buffer)
          if (actual !== match[1].toLowerCase()) hashMismatches.push(url)
        }
        const dims = imageDimensions(buffer)
        if (!dims || !dims.width || !dims.height) imageDimensionErrors.push(url)
        else {
          imageInfo.set(url, { width: dims.width, height: dims.height })
          for (const expected of expectedDimensions.get(url) ?? []) {
            if (expected.width !== dims.width || expected.height !== dims.height) {
              dimensionMismatches.push(`${url}（声明 ${expected.width}x${expected.height}，实际 ${dims.width}x${dims.height}）`)
            }
          }
        }
      }
      for (const message of uuidErrors) errors.push(message)
      for (const message of orderErrors) errors.push(message)
      for (const message of comicErrors) errors.push(message)
      for (const message of privacyErrors) errors.push(message)
      if (missingImages.length) errors.push(`缺失 ${missingImages.length} 张引用图片`)
      if (missingThumbnails.length) errors.push(`缺失 ${missingThumbnails.length} 张封面缩略图`)
      if (invalidThumbnails.length) errors.push(`${invalidThumbnails.length} 张封面缩略图无法读取`)
      if (hashMismatches.length) errors.push(`${hashMismatches.length} 张图片 hash 不匹配`)
      if (imageDimensionErrors.length) errors.push(`${imageDimensionErrors.length} 张图片尺寸无法读取`)
      if (dimensionMismatches.length) errors.push(`${dimensionMismatches.length} 张图片尺寸与声明不一致`)
      const marker = db.prepare("SELECT value FROM meta WHERE key = 'seed_version'").get()
      if (marker?.value) errors.push('快照中混入 seed/fixture 数据')
    } finally { db.close() }
  } catch (error) {
    errors.push(`数据库读取失败：${error.message}`)
  }
  let catalogOrigin = null
  try { catalogOrigin = readOriginFromCatalog(dir) } catch {}
  const origin = manifest?.origin ?? catalogOrigin ?? SNAPSHOT_ORIGIN
  if (manifest) {
    if (manifest.origin !== SNAPSHOT_ORIGIN) errors.push(`manifest origin 不是 ${SNAPSHOT_ORIGIN}`)
    if (manifest.librarySha256 && librarySha256 && manifest.librarySha256 !== librarySha256) errors.push('manifest librarySha256 不匹配')
    if (manifest.books !== undefined && Number(manifest.books) !== books) errors.push('manifest 书籍数不匹配')
    if (manifest.chapters !== undefined && Number(manifest.chapters) !== chapters) errors.push('manifest 章节数不匹配')
    if (manifest.schemaVersion !== undefined && Number(manifest.schemaVersion) !== schemaVersion) errors.push('manifest schemaVersion 不匹配')
    if (manifest.images !== undefined && Number(manifest.images) !== files.length) errors.push('manifest 图片数不匹配')
  }
  if (catalogOrigin && catalogOrigin !== SNAPSHOT_ORIGIN) errors.push(`来源 origin 不是 ${SNAPSHOT_ORIGIN}`)
  const verified = errors.length === 0
  const dbMtime = dbStat ? new Date(dbStat.mtimeMs).toISOString() : new Date().toISOString()
  const result = {
    id,
    dir,
    folderName,
    name: folderName,
    verified,
    errors,
    origin,
    schemaVersion,
    books,
    chapters,
    images: files.length,
    imageRefs: imageRefs.length,
    missingImages,
    hashMismatches,
    unresolvedParagraphs,
    foreignKeyErrors,
    integrity,
    uuidErrors,
    orderErrors,
    comicErrors,
    privacyErrors,
    dimensionMismatches,
    imageDimensionErrors,
    librarySha256,
    librarySize: dbStat?.size ?? 0,
    createdAt: manifest?.syncedAt ?? manifest?.createdAt ?? dbMtime,
    verifiedAt: verified ? (manifest?.verifiedAt ?? dbMtime) : null,
    syncedAt: manifest?.syncedAt ?? dbMtime,
    codeCommit: manifest?.codeCommit ?? gitCommit(),
    manifest: manifest ?? null,
    hasManifest: !!manifest,
    manifestError: manifestInfo.error,
    managed: manifest?.managedBy === 'hf',
    uploadFiles: files.length,
    imageDetails: imageRefs.map(url => {
      const relative = url.replace(/^\/+/, '').replace(/^uploads\//, '')
      const size = imageInfo.get(url)
      return {
        url,
        exists: uploadsSet.has(relative) && !missingImages.includes(url),
        hashOk: !hashMismatches.includes(url),
        ...(size ? { width: size.width, height: size.height } : {}),
      }
    }),
  }
  if (options.store && dbStat) {
    try {
      const next = { ...options.store.readCache(), [id]: { key: cacheKey, result: { ...result, dir: undefined, imageDetails: undefined } } }
      const trimmed = Object.fromEntries(Object.entries(next).slice(-120))
      options.store.writeCache(trimmed)
    } catch {}
  }
  return result
}

function writeJsonAtomic(file, value, mode = 0o644) {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode })
  try { renameSync(tmp, file) } catch {
    try { rmSync(file, { force: true }); renameSync(tmp, file) } catch {
      writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode })
      try { rmSync(tmp, { force: true }) } catch {}
    }
  }
}

function runCapture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? REPO_ROOT,
      env: { ...process.env, ...options.env },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let lineBuffer = ''
    const onData = (chunk, isError) => {
      const text = chunk.toString('utf8')
      if (isError) stderr += text
      else stdout += text
      if (options.onOutput) options.onOutput(text, isError)
      if (!isError && options.onLine) {
        lineBuffer += text
        let index
        while ((index = lineBuffer.indexOf('\n')) >= 0) {
          const line = lineBuffer.slice(0, index).trimEnd()
          lineBuffer = lineBuffer.slice(index + 1)
          if (line) options.onLine(line)
        }
      }
      if (options.logLine && isError) {
        for (const line of text.split(/\r?\n/)) if (line.trim()) options.logLine(line.trim(), 'warn')
      }
    }
    child.stdout?.on('data', chunk => onData(chunk, false))
    child.stderr?.on('data', chunk => onData(chunk, true))
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`${command} ${args.join(' ')} 超时`))
    }, options.timeoutMs ?? 180_000)
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('exit', code => {
      clearTimeout(timer)
      if (lineBuffer.trim() && options.onLine) options.onLine(lineBuffer.trim())
      resolve({ code: code ?? 1, stdout, stderr })
    })
  })
}

export class SnapshotManager {
  constructor({ store, emit, getRuntimeState, onRestartServices } = {}) {
    this.store = store
    this.emit = typeof emit === 'function' ? emit : () => {}
    this.getRuntimeState = typeof getRuntimeState === 'function' ? getRuntimeState : () => ({ services: {} })
    this.onRestartServices = onRestartServices
  }

  rootFor(profile) {
    return resolveSnapshotDir(profile)
  }

  latestFile(profile) {
    return path.join(this.rootFor(profile), 'latest.json')
  }

  readLatestPointer(profile) {
    const file = this.latestFile(profile)
    if (!existsSync(file)) return null
    try {
      const value = JSON.parse(readFileSync(file, 'utf8'))
      if (typeof value?.id === 'string' && value.id) return value
    } catch {}
    return null
  }

  writeLatestPointer(profile, id, reason = 'switch') {
    const file = this.latestFile(profile)
    const value = { id, switchedAt: new Date().toISOString(), reason }
    writeJsonAtomic(file, value)
    return value
  }

  candidateDirs(profile) {
    const root = this.rootFor(profile)
    if (!existsSync(root)) return []
    const dirs = []
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('.') || entry.name === 'latest.json') continue
      const dir = path.join(root, entry.name)
      if (existsSync(path.join(dir, 'library.db')) || existsSync(path.join(dir, 'manifest.json')) || /^hf-/.test(entry.name)) dirs.push(dir)
    }
    return dirs
  }

  resolveDirRecord(dir) {
    const folderName = path.basename(dir)
    const dbFile = path.join(dir, 'library.db')
    let dbStat = null
    try { dbStat = statSync(dbFile) } catch {}
    const manifestInfo = readManifest(dir)
    const id = folderSnapshotId(dir, folderName, manifestInfo.manifest, dbStat)
    return { dir, folderName, id, manifestInfo, dbStat }
  }

  resolveById(profile, id) {
    const root = this.rootFor(profile)
    const direct = path.resolve(root, String(id))
    if (existsSync(path.join(direct, 'library.db')) && direct.startsWith(path.resolve(root) + path.sep)) {
      const record = this.resolveDirRecord(direct)
      if (record.id === id || record.folderName === id) return record
    }
    for (const dir of this.candidateDirs(profile)) {
      const record = this.resolveDirRecord(dir)
      if (record.id === id || record.folderName === id) return record
    }
    return null
  }

  verify(dirOrRecord, options = {}) {
    const record = dirOrRecord?.dir && dirOrRecord?.folderName ? dirOrRecord : this.resolveDirRecord(dirOrRecord)
    const result = validateSnapshotDir(record.dir, { store: this.store, force: options.force, id: options.id ?? record.id, ignoreCache: options.ignoreCache })
    if (!result.manifest && record.manifestInfo?.manifest) result.manifest = record.manifestInfo.manifest
    return { ...result, id: result.id ?? record.id, dir: record.dir, folderName: record.folderName }
  }

  verifySnapshot(profile, id, options = {}) {
    const record = this.resolveById(profile, id)
    if (!record) throw new HfError('SNAPSHOT_NOT_FOUND', `未找到快照：${id}`, { exitCode: 2, httpStatus: 404, recovery: 'hf status --agent' })
    return this.verify(record, options)
  }

  listSnapshots(profile, options = {}) {
    const root = this.rootFor(profile)
    const pointer = this.readLatestPointer(profile)
    const records = this.candidateDirs(profile).map(dir => this.verify(this.resolveDirRecord(dir), { force: options.force }))
    const verified = records.filter(item => item.verified)
    const latestVerified = [...verified].sort((a, b) => String(b.id).localeCompare(String(a.id)))[0]
    const currentId = pointer?.id && verified.some(item => item.id === pointer.id) ? pointer.id : latestVerified?.id ?? null
    return records
      .map(item => ({ ...item, current: item.id === currentId, canRollback: item.verified && item.id !== currentId }))
      .sort((a, b) => {
        if (a.current !== b.current) return a.current ? -1 : 1
        if (a.verified !== b.verified) return a.verified ? -1 : 1
        return String(b.verifiedAt ?? b.createdAt).localeCompare(String(a.verifiedAt ?? a.createdAt))
      })
  }

  historyWithSnapshots(profile, snapshots = this.listSnapshots(profile)) {
    const history = this.store.readHistory().map(entry => ({ ...entry, kind: 'sync-history' }))
    const failed = history.filter(entry => entry.status === 'failed' && !snapshots.some(snapshot => snapshot.id === entry.snapshotId || snapshot.id === entry.id))
    return { snapshots, failed, history }
  }

  getCurrent(profile, options = {}) {
    const snapshots = this.listSnapshots(profile, options)
    const pointer = this.readLatestPointer(profile)
    const valid = snapshots.filter(item => item.verified)
    const pointerItem = pointer?.id ? snapshots.find(item => item.id === pointer.id) : null
    const fallbackFrom = pointerItem && !pointerItem.verified ? { id: pointerItem.id, errors: pointerItem.errors } : null
    const fallbackLatest = [...valid].sort((a, b) => String(b.id).localeCompare(String(a.id)))[0]
    const chosen = (pointerItem?.verified ? pointerItem : null) ?? fallbackLatest
    if (!chosen) {
      const invalid = snapshots[0]
      throw new HfError('SNAPSHOT_NOT_FOUND', '没有已验证的真实数据快照', {
        exitCode: 2,
        httpStatus: 409,
        recovery: 'hf refresh --agent',
        details: invalid ? { invalidSnapshot: { id: invalid.id, errors: invalid.errors } } : undefined,
      })
    }
    return { ...chosen, fallbackFrom, latestPointer: pointer, snapshots }
  }

  getSnapshotSummary(profile, snapshot = null) {
    const current = snapshot ?? this.getCurrent(profile)
    return {
      id: current.id,
      verified: current.verified,
      verifiedAt: current.verifiedAt,
      syncedAt: current.syncedAt,
      createdAt: current.createdAt,
      origin: current.origin,
      codeCommit: current.codeCommit,
      books: current.books,
      chapters: current.chapters,
      images: current.images,
      schemaVersion: current.schemaVersion,
      librarySha256: current.librarySha256,
      hasManifest: current.hasManifest,
      legacy: !current.hasManifest,
      source: current.hasManifest ? 'managed-snapshot' : 'legacy-migrated',
      fallbackFrom: current.fallbackFrom ?? null,
      offline: true,
    }
  }

  activate(profile, id, options = {}) {
    const verification = this.verifySnapshot(profile, id, { force: options.verifyForce })
    if (!verification.verified) {
      throw new HfError('SNAPSHOT_INVALID', `快照校验失败：${verification.errors[0] ?? '未知错误'}`, {
        exitCode: 2,
        httpStatus: 422,
        recovery: 'hf refresh --agent',
        details: { snapshotId: verification.id, errors: verification.errors },
      })
    }
    const pointer = this.writeLatestPointer(profile, verification.id, options.reason ?? 'switch')
    try { this.store.appendHistory({ id: verification.id, snapshotId: verification.id, status: 'switched', finishedAt: pointer.switchedAt, reason: options.reason ?? 'switch' }) } catch {}
    return { verification, pointer }
  }

  rollback(profile) {
    const snapshots = this.listSnapshots(profile)
    const current = this.getCurrent(profile)
    const target = snapshots.find(item => item.verified && item.id !== current.id)
    if (!target) throw new HfError('SNAPSHOT_NOT_FOUND', '没有可回滚的已验证快照', { exitCode: 2, httpStatus: 409, recovery: 'hf refresh --agent' })
    const { pointer } = this.activate(profile, target.id, { reason: 'rollback' })
    return { snapshot: this.getSnapshotSummary(profile, target), previousSnapshotId: current.id, pointer }
  }

  prune(profile, currentId) {
    const keep = Math.max(1, Number(profile.keepSnapshots) || 3)
    const snapshots = this.listSnapshots(profile)
    const candidates = snapshots.filter(item => item.verified && item.managed && item.id !== currentId)
    const remove = candidates.slice(keep - 1)
    const removed = []
    for (const item of remove) {
      try {
        rmSync(item.dir, { recursive: true, force: true })
        removed.push(item.id)
      } catch {}
    }
    if (removed.length) {
      const cache = this.store.readCache()
      for (const id of removed) delete cache[id]
      try { this.store.writeCache(cache) } catch {}
    }
    return removed
  }

  compareSnapshots(profile, newId, oldId) {
    const read = (id) => {
      if (!id) return null
      const record = this.resolveById(profile, id)
      if (!record || !existsSync(path.join(record.dir, 'library.db'))) return null
      const db = new DatabaseSync(path.join(record.dir, 'library.db'), { readOnly: true })
      try {
        const books = new Set(db.prepare('SELECT id FROM books').all().map(row => row.id))
        const chapters = new Map(db.prepare('SELECT id, title, updated_at, word_count FROM chapters').all().map(row => [row.id, `${row.title}|${row.updated_at}|${row.word_count}`]))
        const images = new Set(listUploadFiles(path.join(record.dir, 'uploads')).map(file => file.relative))
        return { books, chapters, images }
      } finally { db.close() }
    }
    const next = read(newId)
    if (!next) return null
    const previous = read(oldId)
    if (!previous) return { addedBooks: next.books.size, updatedChapters: next.chapters.size, addedImages: next.images.size, removedBooks: 0 }
    let addedBooks = 0
    for (const id of next.books) if (!previous.books.has(id)) addedBooks++
    let removedBooks = 0
    for (const id of previous.books) if (!next.books.has(id)) removedBooks++
    let updatedChapters = 0
    for (const [id, signature] of next.chapters) if (previous.chapters.has(id) && previous.chapters.get(id) !== signature) updatedChapters++
    let addedImages = 0
    for (const id of next.images) if (!previous.images.has(id)) addedImages++
    return { addedBooks, updatedChapters, addedImages, removedBooks }
  }

  getDetail(profile, id) {
    const targetId = id || this.getCurrent(profile).id
    const record = this.resolveById(profile, targetId)
    if (!record) throw new HfError('SNAPSHOT_NOT_FOUND', `未找到快照：${targetId}`, { exitCode: 2, httpStatus: 404 })
    const verification = this.verify(record, { force: true })
    let books = []
    let chapters = []
    const dbFile = path.join(record.dir, 'library.db')
    if (existsSync(dbFile)) {
      const db = new DatabaseSync(dbFile, { readOnly: true })
      try {
        const bookRows = db.prepare('SELECT id, title, author, category, status, updated_at FROM books ORDER BY title COLLATE NOCASE').all()
        const chapterRows = db.prepare('SELECT id, book_id, chapter_index, title, volume, status FROM chapters ORDER BY book_id, chapter_index').all()
        const byBook = new Map()
        for (const chapter of chapterRows) {
          if (!byBook.has(chapter.book_id)) byBook.set(chapter.book_id, [])
          byBook.get(chapter.book_id).push({ id: chapter.id, index: Number(chapter.chapter_index), title: chapter.title, volume: chapter.volume ?? '', status: chapter.status })
        }
        books = bookRows.map(book => ({
          id: book.id,
          title: book.title,
          author: book.author,
          category: book.category,
          status: book.status,
          updatedAt: book.updated_at,
          chapters: byBook.get(book.id) ?? [],
        }))
        chapters = chapterRows.slice(0, 500).map(chapter => ({ id: chapter.id, bookId: chapter.book_id, index: Number(chapter.chapter_index), title: chapter.title, volume: chapter.volume ?? '', status: chapter.status }))
      } finally { db.close() }
    }
    return {
      ...verification,
      detail: {
        books,
        chapters,
        totalChapters: chapters.length,
        imageDetails: verification.imageDetails ?? [],
        unresolvedParagraphs: verification.unresolvedParagraphs,
        missingImages: verification.missingImages,
        hashMismatches: verification.hashMismatches,
        foreignKeyErrors: verification.foreignKeyErrors,
        schemaVersion: verification.schemaVersion,
        origin: verification.origin,
        librarySha256: verification.librarySha256,
        manifest: verification.manifest,
      },
      sampleBook: books[0] ? { id: books[0].id, title: books[0].title, firstChapterId: books[0].chapters[0]?.id ?? null } : null,
      manifest: verification.manifest,
    }
  }

  createSyncJob(previousSnapshot) {
    const now = new Date().toISOString()
    const stages = DATE_STAGE_LABELS.map(([id, label]) => ({ id, label, status: 'pending' }))
    return {
      id: `sync_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
      type: 'snapshot-sync',
      status: 'running',
      pid: process.pid,
      stage: 'catalog',
      stages,
      startedAt: now,
      finishedAt: null,
      currentSnapshot: previousSnapshot?.id ?? null,
      result: null,
      error: null,
    }
  }

  async sync(profile, options = {}) {
    const root = this.rootFor(profile)
    mkdirSync(root, { recursive: true })
    let previous = null
    try { previous = this.getCurrent(profile) } catch { previous = null }
    const job = this.createSyncJob(previous)
    const setStage = (stageId, status, detail = null) => {
      const stage = job.stages.find(item => item.id === stageId)
      if (stage) {
        stage.status = status
        if (detail) stage.detail = detail
        if (status === 'active') job.stage = stageId
        if (status === 'done' && !job.stage) job.stage = stageId
      }
      job.currentSnapshot = previous?.id ?? null
      try { this.store.writeSyncJob({ ...job }) } catch {}
      this.emit('job', { job: { ...job } })
    }
    const logLine = (line, level = 'info') => {
      try { this.store.appendLog('sync', { level, message: line }) } catch {}
    }
    const finishFailure = (error, failedStage) => {
      const hfError = error instanceof HfError ? error : new HfError('SYNC_FAILED', `同步真实数据失败：${error.message ?? error}`, {
        exitCode: 2,
        httpStatus: 502,
        recovery: 'hf refresh --agent',
      })
      const failedId = job.failedId ?? `hf-${dateStamp()}-${randomBytes(3).toString('hex')}`
      job.failedId = failedId
      const stage = job.stages.find(item => item.id === failedStage)
      if (stage) stage.status = 'failed'
      job.status = 'failed'
      job.stage = failedStage
      job.finishedAt = new Date().toISOString()
      job.error = hfError.toJSON()
      try { this.store.writeSyncJob({ ...job }) } catch {}
      try {
        this.store.appendHistory({
          id: failedId,
          snapshotId: failedId,
          status: 'failed',
          startedAt: job.startedAt,
          finishedAt: job.finishedAt,
          stage: failedStage,
          error: { code: hfError.code, message: hfError.message },
          currentSnapshot: previous?.id ?? null,
        })
      } catch {}
      logLine(`同步中断：${hfError.message}`, 'error')
      this.emit('job', { job: { ...job } })
      return hfError
    }
    const sourceDir = mkdtempSync(path.join(this.store.tmpDir, 'sync-source-'))
    const stagingDir = path.join(root, `.staging-${process.pid}-${randomBytes(3).toString('hex')}`)
    let importedDir = null
    let failedStage = 'catalog'
    try {
      const concurrency = profile.syncConcurrency ?? {}
      const childEnv = {
        HF_SYNC_PAGES_CONCURRENCY: String(concurrency.pages ?? 4),
        HF_SYNC_IMAGES_CONCURRENCY: String(concurrency.images ?? 4),
        HF_HTTP_TIMEOUT_MS: String(Math.max(1000, Math.min(60000, Number(profile.advanced?.httpTimeoutMs) || 45000))),
      }
      setStage('catalog', 'active')
      logLine('开始同步真实数据快照')
      const localSource = process.env.HF_SYNC_SOURCE_DIR?.trim()
      if (localSource) {
        const originDir = path.resolve(REPO_ROOT, localSource)
        if (!existsSync(path.join(originDir, 'catalog.json')) || !existsSync(path.join(originDir, 'uploads'))) {
          throw new Error('本地同步源目录缺少 catalog.json 或 uploads')
        }
        cpSync(path.join(originDir, 'catalog.json'), path.join(sourceDir, 'catalog.json'))
        cpSync(path.join(originDir, 'uploads'), path.join(sourceDir, 'uploads'), { recursive: true })
        logLine('使用本地同步源目录（测试 / 离线缓存模式）')
        setStage('catalog', 'done', '目录读取完成')
        failedStage = 'images'
        setStage('download', 'done', '元数据与章节下载完成')
        setStage('images', 'active')
      } else {
        let firstBookSeen = false
        const snapshotScript = await runCapture(process.execPath, [path.join(REPO_ROOT, 'scripts/haifeng-snapshot.mjs'), sourceDir], {
          env: childEnv,
          timeoutMs: Math.max(60_000, Number(profile.advanced?.httpTimeoutMs) || 45000) * 4,
          logLine,
          onLine: (line) => {
            logLine(line)
            if (!firstBookSeen && line && line !== sourceDir && !line.startsWith('Saved ')) {
              firstBookSeen = true
              failedStage = 'download'
              setStage('catalog', 'done', '目录读取完成')
              setStage('download', 'active')
            }
          },
        })
        if (snapshotScript.code !== 0) throw new Error(snapshotScript.stderr.trim().split(/\r?\n/).slice(-3).join(' ') || '来源抓取失败')
        setStage('catalog', 'done')
        failedStage = 'images'
        setStage('download', 'done', '元数据与章节下载完成')
        setStage('images', 'active')
      }
      const uploadsDir = path.join(sourceDir, 'uploads')
      if (existsSync(uploadsDir)) {
        for (const file of listUploadFiles(uploadsDir)) {
          const match = /^([a-f0-9]{64})\.webp$/i.exec(path.basename(file.relative))
          if (!match) continue
          const actual = sha256File(file.full)
          if (actual !== match[1].toLowerCase()) throw new Error(`来源图片 hash 校验失败：${file.relative}`)
        }
      }
      setStage('images', 'done', '图片与 hash 校验完成')
      failedStage = 'import'
      setStage('import', 'active')
      const importScript = await runCapture(process.execPath, [path.join(REPO_ROOT, 'scripts/haifeng-import.mjs'), sourceDir, '--out', stagingDir], {
        env: childEnv,
        timeoutMs: 300_000,
        logLine,
        onLine: logLine,
      })
      if (importScript.code !== 0) throw new Error(importScript.stderr.trim().split(/\r?\n/).slice(-3).join(' ') || '导入 library.db 失败')
      importedDir = stagingDir
      if (!existsSync(path.join(stagingDir, 'library.db'))) throw new Error('导入未生成 library.db')
      failedStage = 'validate'
      setStage('import', 'done', '已导入新的 library.db')
      setStage('validate', 'active')
      const dbFile = path.join(stagingDir, 'library.db')
      const librarySha256 = sha256File(dbFile)
      const stamp = dateStamp()
      let snapshotId = `hf-${stamp}-${librarySha256.slice(0, 6)}`
      let finalDir = path.join(root, snapshotId)
      if (existsSync(finalDir)) {
        const existing = this.verify(this.resolveDirRecord(finalDir), { force: true })
        if (!existing.verified) {
          snapshotId = `hf-${stamp}-${randomBytes(3).toString('hex')}`
          finalDir = path.join(root, snapshotId)
        }
      }
      if (!existsSync(finalDir)) {
        let counts = { books: 0, chapters: 0, schemaVersion: 1 }
        const db = new DatabaseSync(dbFile, { readOnly: true })
        try {
          counts = {
            books: Number(db.prepare('SELECT COUNT(*) AS n FROM books').get()?.n ?? 0),
            chapters: Number(db.prepare('SELECT COUNT(*) AS n FROM chapters').get()?.n ?? 0),
            schemaVersion: Number(db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()?.value ?? 1),
          }
        } finally { db.close() }
        const manifest = {
          manifestVersion: 1,
          schemaVersion: counts.schemaVersion,
          id: snapshotId,
          origin: SNAPSHOT_ORIGIN,
          sourceUrl: SNAPSHOT_ORIGIN,
          managedBy: 'hf',
          syncedAt: job.startedAt,
          verifiedAt: new Date().toISOString(),
          books: counts.books,
          chapters: counts.chapters,
          images: listUploadFiles(path.join(stagingDir, 'uploads')).length,
          librarySha256,
          codeCommit: gitCommit(),
        }
        writeFileSync(path.join(stagingDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
        const stagingVerification = validateSnapshotDir(stagingDir, { store: this.store, force: true, id: snapshotId, ignoreCache: true })
        if (!stagingVerification.verified) {
          throw new HfError('SNAPSHOT_INVALID', `新快照验证失败：${stagingVerification.errors[0] ?? '未知错误'}`, {
            exitCode: 2,
            httpStatus: 422,
            recovery: 'hf refresh --agent',
            details: { errors: stagingVerification.errors },
          })
        }
        setStage('validate', 'done', '完整性、外键与图片校验通过')
        failedStage = 'switch'
        setStage('switch', 'active')
        try { renameSync(stagingDir, finalDir) } catch {
          cpSync(stagingDir, finalDir, { recursive: true })
          rmSync(stagingDir, { recursive: true, force: true })
        }
        importedDir = null
      } else {
        rmSync(stagingDir, { recursive: true, force: true })
        importedDir = null
        setStage('validate', 'done', '与已有快照一致')
        failedStage = 'switch'
        setStage('switch', 'active')
      }
      const verification = this.verify(this.resolveDirRecord(finalDir), { force: true })
      if (!verification.verified) {
        throw new HfError('SNAPSHOT_INVALID', `快照验证失败：${verification.errors[0] ?? '未知错误'}`, {
          exitCode: 2,
          httpStatus: 422,
          recovery: 'hf refresh --agent',
          details: { snapshotId: verification.id, errors: verification.errors },
        })
      }
      this.writeLatestPointer(profile, verification.id, 'sync')
      const diff = this.compareSnapshots(profile, verification.id, previous?.id ?? null)
      const removedSnapshots = this.prune(profile, verification.id)
      setStage('switch', 'done', `已切换至 ${verification.id}`)
      failedStage = 'restart'
      setStage('restart', 'active')
      const runtimeState = this.getRuntimeState()
      const running = Object.values(runtimeState?.services ?? {}).some(item => item && item.pid && item.status !== 'stopped')
      if (running && options.restartServices === true && typeof this.onRestartServices === 'function') {
        await this.onRestartServices({ reason: 'sync' })
        setStage('restart', 'done', '预览服务已重启')
      } else {
        setStage('restart', 'skipped', running ? '旧预览保持运行，等待手动切换' : '预览服务未运行')
      }
      const finishedAt = new Date().toISOString()
      const summary = this.getSnapshotSummary(profile, { ...verification, fallbackFrom: null })
      job.status = 'success'
      job.stage = 'restart'
      job.finishedAt = finishedAt
      job.result = { snapshotId: verification.id, previousSnapshotId: previous?.id ?? null, diff, snapshot: summary, prunedSnapshots: removedSnapshots }
      try { this.store.writeSyncJob({ ...job }) } catch {}
      try {
        this.store.appendHistory({
          id: verification.id,
          snapshotId: verification.id,
          status: 'success',
          startedAt: job.startedAt,
          finishedAt,
          books: verification.books,
          chapters: verification.chapters,
          images: verification.images,
          diff,
          previousSnapshotId: previous?.id ?? null,
        })
      } catch {}
      logLine(`同步完成：${verification.id}（作品 ${verification.books} · 章节 ${verification.chapters} · 图片 ${verification.images}）`)
      this.emit('job', { job: { ...job } })
      return { job, snapshot: summary, diff, previousSnapshotId: previous?.id ?? null, prunedSnapshots: removedSnapshots }
    } catch (error) {
      const hfError = finishFailure(error, failedStage)
      throw hfError
    } finally {
      try { rmSync(sourceDir, { recursive: true, force: true }) } catch {}
      if (importedDir) try { rmSync(importedDir, { recursive: true, force: true }) } catch {}
      try { rmSync(stagingDir, { recursive: true, force: true }) } catch {}
    }
  }
}

export { validateSnapshotDir, listUploadFiles, snapshotDirDate }
