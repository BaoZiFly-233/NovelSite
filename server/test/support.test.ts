import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import type { AuthUser } from '../src/types.ts'

test('客服收件箱：并发领取、转交、重复回复、邮件状态与撤权隔离', async context => {
  const root = mkdtempSync(path.join(tmpdir(), 'novel-support-'))
  Object.assign(process.env, { DB_FILE: path.join(root, 'test.db'), UPLOAD_DIR: path.join(root, 'uploads'), AUTO_SEED: 'false', NODE_ENV: 'test', RESEND_API_KEY:'mock', MAIL_FROM:'support@example.invalid' })
  const { closeDatabase, run, get } = await import('../src/db/client.ts')
  context.after(() => { closeDatabase(); rmSync(root, { recursive: true, force: true }) })
  const { createTicket, assignTicket, replyTicket, supportInbox, ticketThread, tickets } = await import('../src/services/support.service.ts')
  const { sendReplyMail } = await import('../src/services/support-mail.service.ts')
  const { setDuties } = await import('../src/services/staff.service.ts')
  function account(id: string, role: AuthUser['role']='reader') {
    run(`INSERT INTO users(id,name,handle,role,email,password_hash,joined_at,created_at,updated_at) VALUES(?,?,?,?,?,'mock','','','')`,id,id,id,role,id+'@example.invalid')
    return {id,role} as AuthUser
  }
  const owner = account('owner')
  const first = account('first')
  const other = account('other')
  const author = account('author','author')
  const admin = account('admin','admin')
  for (const actor of [first,other]) setDuties(admin,actor.id,{duties:['support'],previous:[]},'')
  const inbox = (actor:AuthUser,query='') => supportInbox(actor,0,10,new URLSearchParams(query))
  const {id} = await createTicket(owner,{category:'site',subject:'反馈标题',content:'无法读取作品'})
  assert.throws(() => inbox(owner), {code:'FORBIDDEN'})
  assert.throws(() => inbox(author), {code:'FORBIDDEN'})
  assert.equal(inbox(first,'queue=assigned').items.length,0)
  assert.equal(inbox(first,'q=未知').items.length,0)
  const ticket = inbox(other,'queue=unassigned&q=读取').items[0]!
  assert.equal(ticket.id,id)
  assert.equal(ticket.assignee,null)
  const claims = await Promise.allSettled([first,other].map(async actor => assignTicket(actor,id,{assignee:actor.id,previous:null,updatedAt:ticket.updatedAt})))
  assert.equal(claims.filter(result=>result.status==='fulfilled').length,1)
  assert.equal(claims.filter(result=>result.status==='rejected' && result.reason.code==='TICKET_CHANGED').length,1)
  const assigned = inbox(first,'queue=assigned').items[0]!
  const transfer = {previous:first.id,updatedAt:assigned.updatedAt,assignee:other.id}
  assert.throws(() => assignTicket(other,id,transfer), {code:'FORBIDDEN'})
  assert.throws(() => assignTicket(first,id,{...transfer,assignee:owner.id}), {code:'AGENT_UNAVAILABLE'})
  assignTicket(first,id,transfer)
  assert.equal(inbox(first).items[0]!.canManage,false)
  await assert.rejects(replyTicket(first,id,{status:'processing',content:'越权'}),{code:'TICKET_CHANGED'})
  const reply = {status:'waiting',content:'请再试一次',email:true,requestId:'request_once_01'}
  await assert.rejects(replyTicket(other,id,reply),{code:'MAIL_UNAVAILABLE'})
  assert.equal((await ticketThread(owner,id)).messages.length,1)
  run(`INSERT INTO verified_emails(user_id,email,verified_at) SELECT id,email,'' FROM users WHERE id='owner'`)
  let mode='rejected'
  const calls: RequestInit[]=[]
  context.mock.method(globalThis,'fetch',async (_url:unknown,input:RequestInit)=>{
    calls.push(input)
    if(mode==='timeout') throw new Error('timeout')
    return mode==='accepted'?Response.json({id:'reply'}):new Response(null,{status:422})
  })
  const deliveries = await Promise.all([replyTicket(other,id,reply),replyTicket(other,id,reply)])
  assert.equal(deliveries[0].delivery,'failed')
  assert.equal(calls.length,1)
  assert.deepEqual(JSON.parse(String(calls[0]!.body)).to,['owner@example.invalid'])
  assert.equal((await ticketThread(owner,id)).messages.length,2)
  assert.equal((await ticketThread(owner,id)).canEmail,undefined)
  assert.equal((await ticketThread(owner,id)).messages[1]!.delivery,undefined)
  assert.equal(tickets(owner,0,10)[0]!.assignee,undefined)
  assert.equal(inbox(other,'status=waiting').items.length,1)
  const mail = (await ticketThread(other,id)).messages[1]!
  assert.equal(mail.canRetry,true)
  await assert.rejects(sendReplyMail(first,id,mail.id,true), {code:'DELIVERY_CHANGED'})
  await assert.rejects(sendReplyMail(owner,id,mail.id,true), {code:'FORBIDDEN'})
  mode='accepted'
  assert.equal((await sendReplyMail(other,id,mail.id,true)).delivery,'sent')
  assert.equal(new Headers(calls[0]?.headers).get('idempotency-key'),new Headers(calls[1]?.headers).get('idempotency-key'))
  await assert.rejects(sendReplyMail(other,id,mail.id,true), {code:'DELIVERY_CHANGED'})
  assert.equal((await replyTicket(owner,id,{content:'还有问题'})).status,'open')
  mode='timeout'
  assert.equal((await replyTicket(other,id,{...reply,requestId:'request_once_02'})).delivery,'unknown')
  const latest = async () => (await ticketThread(other,id)).messages.at(-1)!
  await assert.rejects(sendReplyMail(other,id,(await latest()).id,true), {code:'DELIVERY_CHANGED'})
  mode='rejected'
  await replyTicket(other,id,{...reply,requestId:'request_once_03'})
  assert.equal((await latest()).canRetry,true)
  run("UPDATE users SET email='changed@example.invalid' WHERE id='owner'")
  run("UPDATE verified_emails SET email='changed@example.invalid' WHERE user_id='owner'")
  assert.equal((await ticketThread(other,id)).canEmail,true)
  assert.equal((await latest()).canRetry,false)
  assert.equal('address_hash' in await latest(),false)
  await assert.rejects(sendReplyMail(other,id,(await latest()).id,true), {code:'DELIVERY_CHANGED'})
  assert.equal(calls.length,4)
  setDuties(admin,other.id,{duties:[],previous:['support']},'')
  assert.equal(inbox(first,'queue=unassigned').items.length,1)
  await assert.rejects(ticketThread(other,id),{code:'TICKET_NOT_FOUND'})
  await replyTicket(admin,id,{status:'closed',content:'完成'})
  assert.equal(inbox(first).items.length,0)
  assert.equal(inbox(first,'queue=all').items.length,1)
  assert.equal(get('PRAGMA foreign_key_check'),undefined)
})
