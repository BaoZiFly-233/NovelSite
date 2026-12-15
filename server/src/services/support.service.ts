import { all, get, run, transaction } from '../db/client.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { feedbackPath, screenshotCount, screenshotLimit, subjectLimit, ticketCategories, ticketStates, type Ticket, type TicketThread } from '../../../shared/contracts/support.ts'
import { screenshot } from './tieba.service.ts'
import { pushNotification } from './notification.service.ts'
import { readPrivateImage, storePrivateImage } from '../lib/private-media.ts'

function message(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000) throw new HttpError(400, '请填写 1 至 2000 字的说明', 'INVALID_MESSAGE')
  return value.trim()
}

async function ticketImages(value: unknown) {
  if (value == null || (value instanceof File && !value.size)) return []
  const files = Array.isArray(value) ? value : [value]
  if (files.length > screenshotCount || !files.every(file => file instanceof File && file.size > 0)) {
    throw new HttpError(400, '请上传最多 3 张有效截图', 'INVALID_SCREENSHOTS')
  }
  if (files.reduce((total, file) => total + file.size, 0) > screenshotLimit) {
    throw new HttpError(413, '截图总大小不能超过 3 MiB', 'FILE_TOO_LARGE')
  }
  const images = []
  for (const file of files) images.push(await screenshot(file))
  return images
}

export async function createTicket(user: AuthUser, input: Record<string, unknown>) {
  const { category, origin } = input
  if (typeof category !== 'string' || !Object.hasOwn(ticketCategories, category)) throw new HttpError(400, '请选择问题类型', 'INVALID_CATEGORY')
  const content = message(input.content)
  const subject = typeof input.subject === 'string' ? input.subject.trim() : ''
  if (input.subject !== undefined && (!subject || subject.length > subjectLimit || /[\r\n]/.test(subject))) {
    throw new HttpError(400, `请填写 1 至 ${subjectLimit} 字的简短标题`, 'INVALID_SUBJECT')
  }
  const path = feedbackPath(origin) || '/'
  const browser = typeof input.browser === 'string' ? input.browser.trim() : ''
  const screen = typeof input.screen === 'string' ? input.screen.trim() : ''
  if ((browser || screen) && (!browser || browser.length > 512 || /[\r\n]/.test(browser) || !/^\d{1,5} × \d{1,5}$/.test(screen))) {
    throw new HttpError(400, '设备信息格式不正确', 'INVALID_DEVICE')
  }
  const [image, ...extras] = await ticketImages(input.image)
  const imageKey = image ? await storePrivateImage(image, 'support') : null
  const extraKeys = await Promise.all(extras.map(extra => storePrivateImage(extra, 'support')))
  const chapterId = path.match(/^\/read\/(?:[\w-]+\/)?([\w-]+)$/)?.[1]
  const bookId = path.match(/^\/(?:book|works)\/([\w-]+)$/)?.[1]
  const chapter = category === 'chapter' && chapterId ? get<{bookId: string; authorId: string}>(`SELECT b.id AS bookId,b.author_id AS authorId FROM chapters c JOIN books b ON b.id=c.book_id
    WHERE c.id=? AND c.status='published' AND b.visibility='public'`, chapterId) : undefined
  if (category === 'chapter' && !chapter) throw new HttpError(400, '请从阅读器内报告章节问题', 'INVALID_CHAPTER')
  const book = bookId && get<{id: string}>("SELECT id FROM books WHERE id=? AND visibility='public'", bookId)
  const id = uid('ticket')
  const now = nowIso()
  return transaction(() => {
    run(`INSERT INTO support_tickets(id,user_id,category,origin,book_id,chapter_id,screenshot,screenshot_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
      id, user.id, category, path, chapter?.bookId ?? (book ? book.id : null), chapter ? chapterId : null, null, imageKey, now, now)
    if (subject || browser) run('INSERT INTO support_details(ticket_id,subject,browser,screen) VALUES(?,?,?,?)', id, subject || null, browser || null, screen || null)
    extraKeys.forEach((key, position) => run('INSERT INTO support_extra_images(ticket_id,position,image,image_key) VALUES(?,?,?,?)', id, position, null, key))
    run('INSERT INTO support_messages(ticket_id,sender_id,content,created_at) VALUES(?,?,?,?)', id, user.id, content, now)
    if (chapter && chapter.authorId !== user.id) pushNotification({userId: chapter.authorId, type: 'system', title: '收到章节问题', content: '请查看读者反馈。', link: `/support?ticket=${id}`})
    return { id }
  })
}

const joins = `FROM support_tickets t LEFT JOIN books b ON b.id=t.book_id LEFT JOIN chapters c ON c.id=t.chapter_id`
const permission = `(t.category='chapter' AND b.author_id=?)`

export function tickets(user: AuthUser, offset: number, size: number, ticketId = '', mine = false) {
  const manager = user.role === 'admin' ? '1' : user.role === 'author' ? permission : '0'
  const params = user.role === 'author' ? [user.id] : []
  return all<Ticket>(`SELECT t.id,t.status,t.category,t.origin,t.updated_at AS updatedAt,(t.screenshot IS NOT NULL OR t.screenshot_key IS NOT NULL) AS hasScreenshot,
    b.title,c.title AS chapterTitle, d.subject, ${manager} AS canManage,
    (SELECT substr(content,1,120) FROM support_messages WHERE ticket_id=t.id ORDER BY id LIMIT 1) AS summary
    ${joins} LEFT JOIN support_details d ON d.ticket_id=t.id
    WHERE (t.user_id=? OR ${mine ? '0' : manager}) ${ticketId ? 'AND t.id=?' : ''} ORDER BY t.updated_at DESC,t.id LIMIT ? OFFSET ?`,
    ...params, user.id, ...(mine ? [] : params), ...(ticketId ? [ticketId] : []), size, offset)
    .map(item => ({ ...item, hasScreenshot: !!item.hasScreenshot, canManage: !!item.canManage }))
}

function ticketAccess(user: AuthUser, id: string) {
  const row = get<{owner: string; author: string | null; category: string}>(`SELECT t.user_id AS owner,b.author_id AS author,t.category ${joins} WHERE t.id=?`, id)
  const manage = user.role === 'admin' || (user.role === 'author' && row?.category === 'chapter' && user.id === row.author)
  if (!row || (!manage && row.owner !== user.id)) throw new HttpError(404, '反馈不存在', 'TICKET_NOT_FOUND')
  return { ...row, manage }
}

function imageUrl(image: Buffer) {
  return `data:image/webp;base64,${image.toString('base64')}`
}

export async function ticketThread(user: AuthUser, id: string): Promise<TicketThread> {
  ticketAccess(user, id)
  const messages = all<TicketThread['messages'][number]>(`SELECT m.id,u.name,m.content,m.created_at AS createdAt FROM support_messages m JOIN users u ON u.id=m.sender_id WHERE ticket_id=? ORDER BY m.id`, id)
  const details = get<{screenshot: Uint8Array | null; screenshot_key: string | null; browser: string | null; screen: string | null}>(`SELECT t.screenshot,t.screenshot_key,d.browser,d.screen
    FROM support_tickets t LEFT JOIN support_details d ON d.ticket_id=t.id WHERE t.id=?`, id)
  const thread: TicketThread = { messages }
  if (details?.browser && details.screen) thread.device = { browser: details.browser, screen: details.screen }
  const image = await readPrivateImage(details?.screenshot_key, details?.screenshot)
  if (image) {
    thread.image = imageUrl(image)
    const extras = all<{image: Uint8Array | null; image_key: string}>(`SELECT image, image_key FROM support_extra_images WHERE ticket_id=? ORDER BY position`, id)
    const images = await Promise.all(extras.map(row => readPrivateImage(row.image_key, row.image)))
    thread.additionalImages = images.filter((value): value is Buffer => !!value).map(imageUrl)
  }
  return thread
}

export function replyTicket(user: AuthUser, id: string, input: Record<string, unknown>) {
  return transaction(() => {
    const access = ticketAccess(user, id)
    if (!access.manage && input.status !== undefined) throw new HttpError(403, '无权更改处理状态', 'FORBIDDEN')
    const status = access.manage ? input.status : 'open'
    if (typeof status !== 'string' || !Object.hasOwn(ticketStates, status)) throw new HttpError(400, '状态无效', 'INVALID_STATUS')
    const now = nowIso()
    run('INSERT INTO support_messages(ticket_id,sender_id,content,created_at) VALUES(?,?,?,?)', id,user.id,message(input.content),now)
    run('UPDATE support_tickets SET status=?,updated_at=? WHERE id=?', status,now,id)
    const recipient = access.manage ? access.owner : access.category === 'chapter' ? access.author : null
    if (recipient && recipient !== user.id) pushNotification({userId: recipient,type:'system',title:'反馈有新回复',content:'请前往帮助与反馈查看。',link:`/support?ticket=${id}`})
    return { id, status }
  })
}
