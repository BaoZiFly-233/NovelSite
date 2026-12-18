import { all, get, run, transaction } from '../db/client.ts'
import { audit } from '../lib/audit.ts'
import { HttpError } from '../lib/http.ts'
import { nowIso, uid } from '../lib/utils.ts'
import type { AuthUser } from '../types.ts'
import { feedbackPath, screenshotCount, screenshotLimit, subjectLimit, supportQueues, ticketCategories, ticketStates, type SupportInbox, type Ticket, type TicketAgent, type TicketThread } from '../../../shared/contracts/support.ts'
import { screenshot } from './tieba.service.ts'
import { hasDuty, requireDuty } from './staff.service.ts'
import { prepareReplyMail, sendReplyMail, verifiedRecipientHash } from './support-mail.service.ts'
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
  const chapterId = path.match(/^\/read\/(?:[\w-]+\/)?([\w-]+)$/)?.[1]
  const bookId = path.match(/^\/(?:book|works)\/([\w-]+)$/)?.[1]
  const chapter = category === 'chapter' && chapterId ? get<{bookId: string; authorId: string}>(`SELECT b.id AS bookId,b.author_id AS authorId FROM chapters c JOIN books b ON b.id=c.book_id
    WHERE c.id=? AND c.status='published' AND b.visibility='public'`, chapterId) : undefined
  if (category === 'chapter' && !chapter) throw new HttpError(400, '请从阅读器内报告章节问题', 'INVALID_CHAPTER')
  const book = bookId && get<{id: string}>("SELECT id FROM books WHERE id=? AND visibility='public'", bookId)
  const [image, ...extras] = await ticketImages(input.image)
  const imageKey = image ? await storePrivateImage(image, 'support') : null
  const extraKeys = await Promise.all(extras.map(extra => storePrivateImage(extra, 'support')))
  const id = uid('ticket')
  const now = nowIso()
  return transaction(() => {
    run(`INSERT INTO support_tickets(id,user_id,category,origin,book_id,chapter_id,screenshot,screenshot_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
      id, user.id, category, path, chapter?.bookId ?? (book ? book.id : null), chapter ? chapterId : null, null, imageKey, now, now)
    if (subject || browser) run('INSERT INTO support_details(ticket_id,subject,browser,screen) VALUES(?,?,?,?)', id, subject || null, browser || null, screen || null)
    extraKeys.forEach((key, position) => run('INSERT INTO support_extra_images(ticket_id,position,image,image_key) VALUES(?,?,?,?)', id, position, null, key))
    run('INSERT INTO support_messages(ticket_id,sender_id,content,created_at) VALUES(?,?,?,?)', id, user.id, content, now)
    if (chapter && chapter.authorId !== user.id) pushNotification({userId: chapter.authorId, type: 'support', title: '收到章节问题', content: '请查看读者反馈。', link: `/support?ticket=${id}`})
    return { id }
  })
}

const joins = `FROM support_tickets t LEFT JOIN books b ON b.id=t.book_id LEFT JOIN chapters c ON c.id=t.chapter_id`
const permission = `(t.category='chapter' AND b.author_id=?)`
const fields = `t.id,t.status,t.category,t.origin,t.updated_at AS updatedAt,
  (t.screenshot IS NOT NULL OR t.screenshot_key IS NOT NULL) AS hasScreenshot,
  b.title,c.title AS chapterTitle,d.subject,
  (SELECT substr(content,1,120) FROM support_messages WHERE ticket_id=t.id ORDER BY id LIMIT 1) AS summary`
const agentQuery = `SELECT id,name FROM users WHERE status='active' AND
  (role='admin' OR id IN (SELECT user_id FROM staff_duties WHERE duty='support'))`

export function supportInbox(actor: AuthUser, offset: number, size: number, query: URLSearchParams): SupportInbox {
  requireDuty(actor, 'support')
  const queue = query.get('queue') || 'active'
  const status = query.get('status') || ''
  const search = query.get('q')?.trim() ?? ''
  const ticket = query.get('ticket')
  if (!Object.hasOwn(supportQueues, queue) || (status && !Object.hasOwn(ticketStates, status)) || search.length > 80) {
    throw new HttpError(400, '请检查反馈筛选条件', 'INVALID_FILTER')
  }
  const filters: string[] = []
  const values: string[] = []
  if (ticket) {
    filters.push('t.id=?')
    values.push(ticket)
  } else {
    if (queue === 'assigned') {
      filters.push('a.assignee=?')
      values.push(actor.id)
    }
    if (queue === 'unassigned') filters.push('a.assignee IS NULL')
    if (status) {
      filters.push('t.status=?')
      values.push(status)
    } else if (queue !== 'all') filters.push("t.status IN ('open','processing','waiting')")
    if (search) {
      filters.push(`(t.id=? OR instr(d.subject,?) OR instr(b.title,?) OR EXISTS
        (SELECT 1 FROM support_messages m WHERE m.ticket_id=t.id AND instr(m.content,?)))`)
      values.push(search,search,search,search)
    }
  }
  const items = all<Ticket>(`SELECT ${fields},a.assignee ${joins}
    LEFT JOIN support_details d ON d.ticket_id=t.id LEFT JOIN support_assignments a ON a.ticket_id=t.id
    ${filters.length ? 'WHERE ' + filters.join(' AND ') : ''}
    ORDER BY t.updated_at DESC,t.id LIMIT ? OFFSET ?`, ...values, size + 1, ticket ? 0 : offset)
  return {
    items: items.slice(0, size).map(item => ({ ...item, hasScreenshot: !!item.hasScreenshot, canManage: !item.assignee || item.assignee === actor.id || actor.role === 'admin' })),
    agents: all<TicketAgent>(agentQuery + ' ORDER BY name,id'),
    hasMore: items.length > size,
  }
}

function changedTicket() {
  return new HttpError(409, '这条反馈已更新，请刷新后再处理', 'TICKET_CHANGED')
}

function nextTime(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString()
}

export function assignTicket(actor: AuthUser, id: string, input: Record<string, unknown>) {
  return transaction(() => {
    requireDuty(actor, 'support')
    const { assignee, previous, updatedAt } = input
    const current = ticketAccess(actor, id)
    if (previous !== current.assignee || updatedAt !== current.updatedAt) throw changedTicket()
    if (actor.role !== 'admin' && (previous ? previous !== actor.id : assignee !== actor.id)) {
      throw new HttpError(403, '仅可领取未分配的反馈或转交自己负责的反馈', 'FORBIDDEN')
    }
    if (assignee !== null && (typeof assignee !== 'string' || !get(agentQuery + ' AND id=?', assignee))) {
      throw new HttpError(409, '请选择在岗客服', 'AGENT_UNAVAILABLE')
    }
    if (assignee === previous) return { assignee, updatedAt }
    const now = nextTime(updatedAt)
    if (assignee === null) run('DELETE FROM support_assignments WHERE ticket_id=?', id)
    else run(`INSERT INTO support_assignments(ticket_id,assignee,assigned_at) VALUES(?,?,?)
      ON CONFLICT(ticket_id) DO UPDATE SET assignee=excluded.assignee,assigned_at=excluded.assigned_at`, id, assignee, now)
    run('UPDATE support_tickets SET updated_at=? WHERE id=?', now, id)
    audit({ actorId: actor.id, action: 'support.assign', targetType: 'ticket', targetId: id, detail: { previous, assignee } })
    if (assignee && assignee !== actor.id) pushNotification({ userId: assignee, type: 'support', title: '有反馈交给你处理', content: '请在客服收件箱查看。', link: `/support?scope=inbox&ticket=${id}` })
    return { assignee, updatedAt: now }
  })
}

export function tickets(user: AuthUser, offset: number, size: number, ticketId = '', mine = false) {
  const manager = hasDuty(user, 'support') ? '1' : user.role === 'author' ? permission : '0'
  const params = manager === permission ? [user.id] : []
  return all<Ticket>(`SELECT ${fields}, ${mine ? '0' : manager} AS canManage
    ${joins} LEFT JOIN support_details d ON d.ticket_id=t.id
    WHERE (t.user_id=? OR ${mine ? '0' : manager}) ${ticketId ? 'AND t.id=?' : ''} ORDER BY t.updated_at DESC,t.id LIMIT ? OFFSET ?`,
    ...(mine ? [] : params), user.id, ...(mine ? [] : params), ...(ticketId ? [ticketId] : []), size, offset)
    .map(item => ({ ...item, hasScreenshot: !!item.hasScreenshot, canManage: !!item.canManage }))
}

function ticketAccess(user: AuthUser, id: string) {
  const row = get<{owner: string; author: string | null; category: string; assignee: string | null; updatedAt: string}>(`SELECT t.user_id AS owner,b.author_id AS author,t.category,a.assignee,t.updated_at AS updatedAt ${joins} LEFT JOIN support_assignments a ON a.ticket_id=t.id WHERE t.id=?`, id)
  const staff = hasDuty(user, 'support')
  const manage = staff || (user.role === 'author' && row?.category === 'chapter' && user.id === row.author)
  if (!row || (!manage && row.owner !== user.id)) throw new HttpError(404, '反馈不存在', 'TICKET_NOT_FOUND')
  return { ...row, manage, staff }
}

function imageUrl(image: Buffer) {
  return `data:image/webp;base64,${image.toString('base64')}`
}

export async function ticketThread(user: AuthUser, id: string): Promise<TicketThread> {
  const access = ticketAccess(user, id)
  const messages = all<TicketThread['messages'][number]>(`SELECT m.id,u.name,m.content,m.created_at AS createdAt FROM support_messages m JOIN users u ON u.id=m.sender_id WHERE ticket_id=? ORDER BY m.id`, id)
  const details = get<{screenshot: Uint8Array | null; screenshot_key: string | null; browser: string | null; screen: string | null}>(`SELECT t.screenshot,t.screenshot_key,d.browser,d.screen
    FROM support_tickets t LEFT JOIN support_details d ON d.ticket_id=t.id WHERE t.id=?`, id)
  const thread: TicketThread = { messages }
  if (access.staff) {
    const recipient = access.owner === user.id ? null : verifiedRecipientHash(access.owner)
    thread.canEmail = recipient !== null
    const deliveries = all<{message_id: number; status: NonNullable<TicketThread['messages'][number]['delivery']>; attempts: number; updated_at: string; address_hash: string}>(
      `SELECT d.message_id,d.status,d.attempts,d.updated_at,d.address_hash FROM support_mail d JOIN support_messages m ON m.id=d.message_id WHERE m.ticket_id=?`, id)
    const byId = new Map(deliveries.map(row => [row.message_id,row]))
    for (const entry of messages) {
      const mail = byId.get(entry.id)
      if (!mail) continue
      entry.delivery = mail.status === 'sending' && Date.parse(mail.updated_at) < Date.now() - 60_000 ? 'unknown' : mail.status
      entry.canRetry = mail.status === 'failed' && mail.attempts < 4 && mail.address_hash === recipient
    }
  }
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

export async function replyTicket(user: AuthUser, id: string, input: Record<string, unknown>) {
  const result = transaction(() => {
    const access = ticketAccess(user, id)
    if (!access.manage && input.status !== undefined) throw new HttpError(403, '无权更改处理状态', 'FORBIDDEN')
    const managing = access.manage && (access.owner !== user.id || input.status !== undefined)
    const status = managing ? input.status : 'open'
    if (typeof status !== 'string' || !Object.hasOwn(ticketStates, status)) throw new HttpError(400, '状态无效', 'INVALID_STATUS')
    const { requestId, email, updatedAt } = input
    if (email !== undefined && typeof email !== 'boolean') throw new HttpError(400, '邮件选项无效', 'INVALID_MAIL')
    if (email && (!access.staff || !managing || access.owner === user.id)) throw new HttpError(403, '无权发送邮件', 'FORBIDDEN')
    if (email && !requestId) throw new HttpError(400, '缺少回复标识', 'INVALID_REQUEST')
    if (managing && access.staff && access.assignee && access.assignee !== user.id && user.role !== 'admin') throw changedTicket()
    const content = message(input.content)
    if (requestId !== undefined) {
      if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{12,80}$/.test(requestId)) throw new HttpError(400, '回复标识无效', 'INVALID_REQUEST')
      const receipt = get<{ticket_id: string; status: string; content: string; delivery: string | null}>(
        `SELECT m.ticket_id,r.status,m.content,d.status AS delivery FROM support_receipts r JOIN support_messages m ON m.id=r.message_id
          LEFT JOIN support_mail d ON d.message_id=m.id WHERE r.user_id=? AND r.request_id=?`, user.id, requestId)
      if (receipt) {
        if (receipt.ticket_id !== id || receipt.content !== content || receipt.status !== status || !!receipt.delivery !== !!email) throw changedTicket()
        return { id, status, delivery: receipt.delivery ?? undefined }
      }
    }
    if (updatedAt !== undefined && access.updatedAt !== updatedAt) throw changedTicket()
    const now = nextTime(access.updatedAt)
    const messageId = Number(run('INSERT INTO support_messages(ticket_id,sender_id,content,created_at) VALUES(?,?,?,?)', id,user.id,content,now).lastInsertRowid)
    if (requestId) run('INSERT INTO support_receipts(user_id,request_id,message_id,status) VALUES(?,?,?,?)', user.id, requestId, messageId, status)
    if (email) prepareReplyMail(access.owner, messageId)
    run('UPDATE support_tickets SET status=?,updated_at=? WHERE id=?', status,now,id)
    if (managing) audit({ actorId: user.id, action: 'support.reply', targetType: 'ticket', targetId: id, detail: { messageId, status, email: !!email } })
    const recipients = new Set(managing ? [access.owner] : [access.assignee, access.category === 'chapter' ? access.author : null])
    for (const recipient of recipients) {
      if (!recipient || recipient === user.id) continue
      const scope = managing ? 'scope=mine&' : recipient === access.assignee ? 'scope=inbox&' : ''
      pushNotification({userId: recipient,type:'support',title:'反馈有新回复',content:'请前往帮助与反馈查看。',link:`/support?${scope}ticket=${id}`})
    }
    return { id, status, mail: email ? messageId : undefined }
  })
  if (result.mail) return { id, status: result.status, ...await sendReplyMail(user, id, result.mail) }
  return { id, status: result.status, delivery: result.delivery }
}
