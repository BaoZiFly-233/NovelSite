import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'
import { processImage } from './upload.service.ts'
import { arrangeIllustrations } from './illustration.service.ts'

interface Chapter { title: string; content: string; illustrations?: Illustration[] }
interface Archive { chapters: Chapter[]; images: Map<string, Uint8Array>; documents: { name: string; bytes: Uint8Array }[] }
interface Target { id: string; title: string; author: string; owner: string }

const targets = `SELECT b.id, b.title, b.author, b.author_id AS owner FROM books b JOIN users u ON b.author_id = u.id
  WHERE b.visibility != 'deleted' AND b.format != 'comic' AND u.role IN ('admin','author') AND u.status = 'active'`

export function importTargets(search = '') {
  return all<Target>(`${targets} AND (instr(b.title, ?) OR instr(b.author, ?) OR b.id = ?) ORDER BY b.updated_at DESC LIMIT 50`, search, search, search)
}

let parsing = false
async function parseFile<Result>(buffer: ArrayBuffer, archive?: { epub: boolean }) {
  if (parsing) throw new HttpError(429, '正在解析另一份文稿，请稍后再试', 'IMPORT_BUSY')
  const worker = new Worker(new URL(archive ? './archive-reader.ts' : './word-reader.ts', import.meta.url), {
    workerData: archive ? { ...archive, buffer } : buffer, transferList: [buffer], execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 96 },
  })
  parsing = true
  try {
    return await new Promise<Result>((resolve, reject) => {
      const fail = () => reject(archive
        ? new HttpError(422, '请检查压缩包、章节目录和本地插画，支持图文 EPUB、海风团小说备份或 TXT/MD 合集', 'INVALID_ARCHIVE')
        : new HttpError(422, 'Word 文稿无法读取，请检查文件是否损坏、加密或过大', 'INVALID_WORD'))
      const timer = setTimeout(fail, 10000)
      worker.once('message', (result: Result) => { clearTimeout(timer); resolve(result) })
      worker.once('error', () => { clearTimeout(timer); fail() })
      worker.once('exit', () => { clearTimeout(timer); fail() })
    })
  } finally {
    await worker.terminate()
    parsing = false
  }
}

function decodeText(bytes: Uint8Array) {
  const utf16 = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : null
  for (const encoding of utf16 ? [utf16] : ['utf-8', 'gb18030']) {
    try { return new TextDecoder(encoding, { fatal: true }).decode(bytes) } catch { continue }
  }
  throw new HttpError(422, '无法识别文本编码，请另存为 UTF-8', 'INVALID_ENCODING')
}

export function splitNovel(text: string, fallback: string, markdown: boolean) {
  if (!text.trim() || text.includes('\0')) throw new HttpError(422, '未读取到有效正文', 'EMPTY_IMPORT')
  if (Buffer.byteLength(text) > 6 * 1024 * 1024) throw new HttpError(413, '正文过长，请分卷导入', 'IMPORT_TOO_LARGE')
  const chapters: Chapter[] = []
  let title = fallback
  let lines: string[] = []
  const flush = () => {
    const content = lines.join('\n').trim()
    if (content) chapters.push({ title, content })
    lines = []
    if (chapters.length > 500) throw new HttpError(413, '单次最多导入 500 章，请分卷导入', 'TOO_MANY_CHAPTERS')
  }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trim()
    const heading = markdown && /^#{1,6}\s+\S/.test(trimmed)
    if (heading || (trimmed.length <= 80 && /^(?:第[〇零一二三四五六七八九十百千万两\d０-９]+[章节回卷部篇]|序章|楔子|尾声|后记|番外|Chapter\s+\d+)(?:$|[\s:：、.．·—-])/i.test(trimmed))) {
      flush()
      title = heading ? trimmed.replace(/^#{1,6}\s+|\s+#+$/g, '') : trimmed
    } else lines.push(line)
  }
  flush()
  if (!chapters.length) throw new HttpError(422, '只找到标题，没有正文', 'EMPTY_IMPORT')
  return chapters
}

async function readNovel(file: unknown): Promise<Pick<Archive, 'chapters' | 'images'>> {
  if (!(file instanceof File) || !/\.(txt|md|docx?|zip|epub)$/i.test(file.name)) throw new HttpError(400, '请选择 MD、TXT、DOC、DOCX、ZIP 或 EPUB 文件', 'INVALID_FILE')
  if (file.size > 6 * 1024 * 1024) throw new HttpError(413, '单个文件不能超过 6 MB', 'IMPORT_TOO_LARGE')
  const data = await file.arrayBuffer()
  if (/\.(zip|epub)$/i.test(file.name)) {
    const { chapters, images, documents } = await parseFile<Archive>(data, { epub: /\.epub$/i.test(file.name) })
    for (const document of documents) {
      chapters.push(...splitNovel(decodeText(document.bytes), document.name.replace(/\.[^.]+$/, '').slice(0, 80) || '正文', /\.md$/i.test(document.name)))
      if (chapters.length > 500) throw new HttpError(413, '单次最多导入 500 章，请分卷导入', 'TOO_MANY_CHAPTERS')
    }
    if (chapters.some(row => typeof row.content !== 'string' || typeof row.title !== 'string' || !row.content.trim() || !row.title.trim() || row.title.length > 80 || row.content.includes('\0'))) {
      throw new HttpError(422, '请核对压缩包内的章节标题和正文，标题最多 80 字', 'INVALID_MANUSCRIPT')
    }
    if (Buffer.byteLength(JSON.stringify(chapters)) > 6 * 1024 * 1024) throw new HttpError(413, '正文过长，请分卷导入', 'IMPORT_TOO_LARGE')
    return { chapters, images }
  }
  const bytes = new Uint8Array(data)
  const word = /\.docx?$/i.test(file.name)
  if (word) {
    const signature = /\.docx$/i.test(file.name) ? [80, 75, 3, 4] : [208, 207, 17, 224, 161, 177, 26, 225]
    if (!signature.every((byte, index) => bytes[index] === byte)) throw new HttpError(422, '文件内容与 Word 格式不符', 'INVALID_WORD')
  }
  const text = word ? await parseFile<string>(data) : decodeText(bytes)
  return { chapters: splitNovel(text, file.name.replace(/\.[^.]+$/, '').slice(0, 80) || '正文', /\.md$/i.test(file.name)), images: new Map() }
}

export async function previewNovel(file: unknown) {
  const { chapters } = await readNovel(file)
  return chapters.map(({ title, content, illustrations }) => ({ title, content, ...(illustrations?.length && { imageCount: illustrations.length }) }))
}

export async function confirmNovel(actor: AuthUser, input: Record<string, unknown>, ip: string) {
  if (actor.role !== 'admin') throw new HttpError(403, '仅管理员可导入', 'FORBIDDEN')
  if (!input.file) return importNovel(actor, input, ip)
  const target = typeof input.bookId === 'string' && get<Target>(`${targets} AND b.id=?`, input.bookId)
  if (!target || target.owner !== input.owner) throw new HttpError(409, '作品或作者已变化，请重新选择', 'BOOK_CHANGED')
  const { chapters, images } = await readNovel(input.file)
  const assets = new Map<string, string>()
  for (const [key, bytes] of images) assets.set(key, (await processImage(Buffer.from(bytes), target.owner, 'comic')).url)
  for (const chapter of chapters) for (const item of chapter.illustrations ?? []) item.url = assets.get(item.url)!
  return importNovel(actor, { ...input, chapters }, ip)
}

export function importNovel(actor: AuthUser, input: Record<string, unknown>, ip: string) {
  if (actor.role !== 'admin') throw new HttpError(403, '仅管理员可导入', 'FORBIDDEN')
  const { bookId, owner, chapters } = input
  if (typeof bookId !== 'string' || !Array.isArray(chapters) || !chapters.length || chapters.length > 500) throw new HttpError(400, '请选择作品和 1 至 500 章正文', 'INVALID_IMPORT')
  const rows = chapters.map((entry, index) => {
    if (typeof entry?.title !== 'string' || !entry.title.trim() || entry.title.length > 80 || typeof entry.content !== 'string' || !entry.content.trim() || entry.content.includes('\0')) {
      throw new HttpError(400, `第 ${index + 1} 项须有正文和 1 至 80 字标题`, 'INVALID_MANUSCRIPT')
    }
    return { title: entry.title.trim(), content: entry.content.trim(), illustrations: entry.illustrations }
  })
  return transaction(() => {
    const book = get<Target>(`${targets} AND b.id = ?`, bookId)
    if (!book || book.owner !== owner) throw new HttpError(409, '作品或作者已变化，请重新选择', 'BOOK_CHANGED')
    const now = nowIso()
    let added = 0
    for (const row of rows) {
      const art = arrangeIllustrations(book.owner, row.content, row.illustrations)
      const hash = createHash('sha256').update(JSON.stringify([book.id, row.title, row.content, ...(art.length ? [art] : [])])).digest('hex')
      const result = run(`INSERT INTO creator_manuscripts(id,user_id,book_id,request_id,title,content,illustrations,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,request_id) DO NOTHING`, uid('manuscript'), book.owner, book.id, `import-${hash}`, row.title, row.content, JSON.stringify(art), now, now)
      added += Number(result.changes)
    }
    if (added) audit({ actorId: actor.id, action: 'admin.novel.import', targetType: 'book', targetId: book.id, detail: { added, owner }, ip })
    return { added, skipped: rows.length - added }
  })
}
