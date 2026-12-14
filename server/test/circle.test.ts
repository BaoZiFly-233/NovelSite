import assert from 'node:assert/strict'
import { test } from 'node:test'

test('同好广场默认不公开，仅章评主评论能选择话题，删除或下架后同步消失', async context => {
  Object.assign(process.env, { NODE_ENV: 'test', DB_FILE: ':memory:', RESEND_API_KEY: '', MAIL_FROM: '', AUTO_SEED: 'false' })
  const { db, run } = await import('../src/db/client.ts')
  context.after(() => db.close())
  const { publicUser, findUserById } = await import('../src/lib/auth.ts')
  const { circleDiscussions, createComment, deleteComment } = await import('../src/services/social.service.ts')
  db.exec(`INSERT INTO users(id,name,handle,joined_at,created_at,updated_at) VALUES('user','书友','reader','now','now','now');
    INSERT INTO books(id,title,author,author_id,category,created_at,updated_at) VALUES('book','测试书','书友','user','科幻','now','now');
    INSERT INTO chapters(id,book_id,title,chapter_index,published_at,updated_at) VALUES('chapter','book','第一章',0,'now','now')`)
  const user = publicUser(findUserById('user')!)
  const post = (extra: object) => createComment(user, { targetType:'chapter', targetId:'chapter', content:'求同类作品', ...extra })
  post({})
  const { id } = post({ topic:'求书', requestId:'circle-test-01' })
  assert.throws(() => post({ topic:'推书', requestId:'circle-test-01' }), /提交编号已使用/)
  assert.throws(() => post({ topic:'推书', replyToId:id }), /章评主评论/)
  assert.deepEqual(circleDiscussions('求书',0,10).items.map(item => item.id), [id])
  assert.equal(circleDiscussions('推书',0,10).total, 0)
  run("UPDATE books SET visibility='private'")
  assert.equal(circleDiscussions(undefined,0,10).total, 0)
  run("UPDATE books SET visibility='public'")
  deleteComment(user, id)
  assert.equal(circleDiscussions(undefined,0,10).total, 0)
})
