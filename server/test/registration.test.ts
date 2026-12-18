import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { isMainThread, Worker, workerData } from 'node:worker_threads'

interface Scenario {
  policy: string
  mail: boolean
  required: boolean
}

async function verifyRegistration({ mail, required }: Scenario) {
  const { config } = await import('../src/config.ts')
  assert.equal(config.mailEnabled, mail)
  assert.equal(config.emailRequired, required)
  const { run, closeDatabase } = await import('../src/db/client.ts')
  const { register } = await import('../src/services/auth.service.ts')
  const { createComment } = await import('../src/services/social.service.ts')
  const { authenticate, findUserById, publicUser } = await import('../src/lib/auth.ts')
  const { issueInvitation } = await import('../src/services/email.service.ts')
  const input = { name: '新读者', handle: 'ocean_reader', password: 'a-test-password', role: 'admin' }
  try {
    run("INSERT INTO users(id, name, handle, role, joined_at, created_at, updated_at) VALUES('old', '读者', 'old', 'reader', '', '', '')")
    run("INSERT INTO books(id, title, author, author_id, category, updated_at, created_at) VALUES('book', '作品', '作者', 'old', '科幻', '', '')")
    run("INSERT INTO chapters(id, book_id, chapter_index, title, published_at, updated_at) VALUES('chapter','book',1,'开篇','','')")
    const comment = { targetType: 'chapter', targetId: 'chapter', content: '期待后续章节' }
    await assert.rejects(register({ ...input, email: 'reader@example.org' }, {}), { code: mail ? 'INVALID_CODE' : 'MAIL_DISABLED' })
    if (required) {
      await assert.rejects(register(input, {}), { code: mail ? 'INVALID_EMAIL' : 'MAIL_DISABLED' })
      assert.throws(() => createComment(publicUser(findUserById('old')!), comment), { code: 'EMAIL_VERIFICATION_REQUIRED' })
      return
    }
    await assert.rejects(register({ ...input, handle: undefined }, {}), { code: 'INVALID_HANDLE' })
    const result = await register(input, {})
    const session = authenticate(result.token)!
    assert.equal(session.user.id, result.user.id)
    assert.equal(session.user.role, 'reader')
    assert.equal(result.user.emailVerified, false)
    assert.throws(() => issueInvitation(session.user.id), { code: 'EMAIL_VERIFICATION_REQUIRED' })
    assert.equal(createComment(session.user, comment).content, comment.content)
  } finally {
    closeDatabase()
  }
}

if (!isMainThread) {
  await verifyRegistration(workerData)
} else {
  for (const scenario of [
    { policy: '', mail: false, required: false },
    { policy: '', mail: true, required: true },
    { policy: 'true', mail: false, required: true },
    { policy: 'false', mail: true, required: false },
    { policy: 'invalid', mail: false, required: false },
  ]) {
    test('生产读者注册与评论 ' + JSON.stringify(scenario), async context => {
      const directory = mkdtempSync(path.join(tmpdir(), 'registration-'))
      context.after(() => rmSync(directory, { recursive: true, force: true }))
      const worker = new Worker(new URL(import.meta.url), {
        workerData: scenario,
        env: {
          ...process.env, NODE_ENV: 'production', AUTO_SEED: 'false', DISABLE_JOBS: 'true',
          DB_FILE: path.join(directory, 'test.db'), UPLOAD_DIR: path.join(directory, 'uploads'),
          MAIL_FROM: scenario.mail ? 'test@example.org' : '', RESEND_API_KEY: scenario.mail ? 'test-only' : '',
          EMAIL_VERIFICATION_REQUIRED: scenario.policy,
        },
      })
      const done = new Promise<number>((resolve, reject) => worker.once('error', reject).once('exit', resolve))
      if (scenario.policy === 'invalid') await assert.rejects(done, /EMAIL_VERIFICATION_REQUIRED/)
      else assert.equal(await done, 0)
    })
  }
}
