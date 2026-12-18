import { zip, type Zippable } from 'fflate'
import { all, get, transaction } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { storage } from '../lib/storage.ts'
import type { AuthUser } from '../types.ts'
import type { Illustration } from '../../../shared/contracts/reader.ts'
import { splitParagraphs } from '../../../shared/contracts/illustrations.ts'

const formats = { txt: 'text/plain; charset=utf-8', json: 'application/json; charset=utf-8', epub: 'application/epub+zip', zip: 'application/zip' }
interface Work { id: string; title: string; author: string; category: string; synopsis: string; format: string; coverUrl: string | null }
interface Section { id: string; title: string; content: string; volume: string; status: string; updatedAt: string; illustrations: Illustration[] }
type Row = Omit<Section, 'illustrations'> & { illustrations: string; pages?: string }
const tooLarge = () => new HttpError(413, '作品超出单次导出上限，请联系管理员分卷备份', 'EXPORT_TOO_LARGE')
const missing = () => new HttpError(409, '插图原文件缺失，无法生成完整备份，请先核对图片', 'EXPORT_ART_MISSING')
const maxChapters = 5000
const maxTextBytes = 32 * 1024 * 1024

function checkExportSize(bookId: string, userId: string, full: boolean) {
  const privateRows = full ? `UNION ALL SELECT octet_length(content)+octet_length(illustrations) FROM drafts WHERE user_id=? AND book_id=?
    UNION ALL SELECT octet_length(content)+octet_length(illustrations) FROM creator_manuscripts WHERE user_id=? AND book_id=? AND status!='published'
    UNION ALL SELECT octet_length(r.content)+octet_length(r.illustrations)+octet_length(r.pages)
      FROM chapter_revisions r JOIN editorial_submissions s ON s.id=r.id WHERE r.author_id=? AND r.book_id=?
        AND s.kind IN ('chapter','revise') AND s.status!='published'` : ''
  const budget = get<{ total: number; bytes: number }>(`SELECT COUNT(*) AS total,COALESCE(SUM(bytes),0) AS bytes FROM (
    SELECT COALESCE((SELECT SUM(octet_length(content)+1)-1 FROM paragraphs WHERE chapter_id=c.id),0)
      + COALESCE(octet_length(a.pictures),0) AS bytes FROM chapters c LEFT JOIN chapter_art a ON a.chapter_id=c.id
      WHERE c.book_id=? AND (c.status='published' OR ?=1) ${privateRows} LIMIT ?
  )`, bookId, Number(full), ...(full ? [userId,bookId,userId,bookId,userId,bookId] : []), maxChapters + 1)!
  if (budget.total > maxChapters || budget.bytes > maxTextBytes) throw tooLarge()
}

function snapshot(user: AuthUser, bookId: string, full: boolean) {
  const book = get<Work>(`SELECT id,title,author,category,synopsis,format,cover_url AS coverUrl FROM books
    WHERE id=? AND author_id=? AND visibility!='deleted'`, bookId, user.id)
  if (!book || user.status !== 'active' || !['admin','author'].includes(user.role)) throw new HttpError(403, '仅作品本人可以导出', 'FORBIDDEN')
  checkExportSize(bookId, user.id, full)
  const rows = all<Row>(`SELECT c.id,c.title,c.volume,c.status,c.updated_at AS updatedAt,
    COALESCE((SELECT group_concat(content,char(10) ORDER BY para_index) FROM paragraphs WHERE chapter_id=c.id),'') AS content,
    COALESCE(a.pictures,'[]') AS illustrations FROM chapters c LEFT JOIN chapter_art a ON a.chapter_id=c.id
    WHERE c.book_id=? AND (c.status='published' OR ?=1) ORDER BY c.chapter_index`, bookId, Number(full))
  if (!full && !rows.length) throw new HttpError(409, '暂无已发布章节，可选择完整备份', 'NOTHING_PUBLISHED')
  if (full) {
    rows.push(...all<Row>(`SELECT id,title,content,'' AS volume,'draft' AS status,illustrations,updated_at AS updatedAt FROM drafts WHERE user_id=? AND book_id=?
      UNION ALL SELECT id,title,content,'',status,illustrations,updated_at FROM creator_manuscripts WHERE user_id=? AND book_id=? AND status!='published'
      UNION ALL SELECT r.id,r.title,r.content,'',s.status,CASE WHEN json_array_length(r.pages)>0 THEN
        (SELECT json_group_array(json_object('url',value,'anchor',key,'position','after','caption','','align','center','sizePercent',100)) FROM json_each(r.pages))
        ELSE r.illustrations END,r.created_at FROM chapter_revisions r JOIN editorial_submissions s ON s.id=r.id
        WHERE r.author_id=? AND r.book_id=? AND s.kind IN ('chapter','revise') AND s.status!='published'`,
    user.id, bookId, user.id, bookId, user.id, bookId))
  }
  const chapters = rows.map(({ illustrations, ...row }) => ({ ...row, illustrations: JSON.parse(illustrations) as Illustration[] }))
  return { version: 1, book, chapters }
}

function xml(value: string) {
  return value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function xhtml(title: string, body: string) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN"><head><title>${xml(title)}</title></head><body>${body}</body></html>`)
}

function epub(work: ReturnType<typeof snapshot>, files: Zippable) {
  const { chapters, book } = work
  const manifest = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>']
  const spine: string[] = []
  const navigation: string[] = []
  for (const [index, name] of Object.keys(files).entries()) {
    const mime = name.endsWith('.png') ? 'png' : name.endsWith('.webp') ? 'webp' : 'jpeg'
    manifest.push(`<item id="img${index}" href="${name}" media-type="image/${mime}"/>`)
  }
  chapters.forEach((section, index) => {
    const id = 'ch' + index
    const title = [section.volume, section.title].filter(Boolean).join(' · ')
    manifest.push(`<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`)
    spine.push(`<itemref idref="${id}"/>`)
    navigation.push(`<li><a href="${id}.xhtml">${xml(title)}</a></li>`)
    const paragraphs = splitParagraphs(section.content)
    const lines = [`<h1>${xml(section.title)}</h1>`]
    const draw = (picture: Illustration) => lines.push(`<figure style="text-align:${picture.align ?? 'center'}"><img data-align="${picture.align}" data-width="${picture.sizePercent}" data-position="${picture.position}" src="${xml(picture.url)}" alt="${xml(picture.caption || '')}" style="width:${Number(picture.sizePercent) || 100}%"/>${picture.caption ? '<figcaption>' + xml(picture.caption) + '</figcaption>' : ''}</figure>`)
    if (!paragraphs.length) section.illustrations.forEach(draw)
    paragraphs.forEach((line, paragraph) => {
      const images = section.illustrations.filter(picture => picture.anchor === paragraph)
      images.filter(picture => picture.position === 'before').forEach(draw)
      lines.push('<p>' + xml(line) + '</p>')
      images.filter(picture => picture.position !== 'before').forEach(draw)
    })
    files[id + '.xhtml'] = xhtml(title, lines.join(''))
  })
  files['nav.xhtml'] = xhtml('目录', `<nav epub:type="toc"><h1>目录</h1><ol>${navigation.join('')}</ol></nav>`)
  files['package.opf'] = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><package version="3.0" unique-identifier="uid" xmlns="http://www.idpf.org/2007/opf">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${xml(book.id)}</dc:identifier><dc:title>${xml(book.title)}</dc:title>
    <dc:creator>${xml(book.author)}</dc:creator><dc:language>zh-CN</dc:language><meta property="dcterms:modified">${new Date().toISOString().slice(0,19)}Z</meta></metadata>
    <manifest>${manifest.join('')}</manifest><spine>${spine.join('')}</spine></package>`)
  return { mimetype: [Buffer.from('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': Buffer.from('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'), ...files } satisfies Zippable
}

async function archive(work: ReturnType<typeof snapshot>, ebook: boolean) {
  const files: Zippable = {}
  const images = new Map<string, string>()
  let bytes = 0
  async function include(url: string) {
    const existing = images.get(url)
    if (existing) return existing
    const asset = get<{ storage_key: string }>(`SELECT storage_key FROM upload_assets WHERE url=? AND purpose IN ('comic','cover')
      AND owner_id=(SELECT author_id FROM books WHERE id=?)`, url, work.book.id)
    const key = asset?.storage_key ?? (/^\/uploads\/(?!private\/)[\w/-]+\.(?:webp|png|jpe?g)$/i.test(url) ? url.slice(9) : '')
    if (!key || key.startsWith('private/') && !key.startsWith('private/chapters/')) throw missing()
    const data = await storage.get(key).catch(() => { throw missing() })
    bytes += data.length
    if (bytes > 96 * 1024 * 1024 || images.size >= 1500) throw tooLarge()
    const name = 'images/' + images.size + '.' + (key.toLowerCase().endsWith('.png') ? 'png' : key.toLowerCase().endsWith('.webp') ? 'webp' : 'jpg')
    files[name] = [data, { level: 0 }]
    images.set(url, name)
    return name
  }
  for (const chapter of work.chapters) for (const picture of chapter.illustrations) picture.url = await include(picture.url)
  if (!ebook) {
    if (work.book.coverUrl?.startsWith('/uploads/')) work.book.coverUrl = await include(work.book.coverUrl)
    files['book.json'] = Buffer.from(JSON.stringify(work))
  }
  return new Promise<Uint8Array>((resolve, reject) => zip(ebook ? epub(work, files) : files, { level: 4 }, (error, data) => error ? reject(error) : resolve(data)))
}

let exporting = false
export async function exportNovel(user: AuthUser, bookId: string, format: string) {
  if (!Object.hasOwn(formats, format)) throw new HttpError(400, '请选择支持的导出格式', 'INVALID_FORMAT')
  if (exporting) throw new HttpError(429, '正在导出另一部作品，请稍后重试', 'EXPORT_BUSY')
  const work = transaction(() => snapshot(user, bookId, format === 'zip'))
  exporting = true
  try {
    const data = format === 'txt' ? Buffer.from([work.book.title, work.book.author, ...work.chapters.map(section =>
      [section.volume, section.title, section.content].filter(Boolean).join('\r\n'))].join('\r\n\r\n')) : format === 'json' ? Buffer.from(JSON.stringify(work)) : await archive(work, format === 'epub')
    return { data, mime: formats[format as keyof typeof formats] }
  } finally { exporting = false }
}
