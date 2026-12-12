import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

test('邮箱：绑定与注册验证、错误次数、失效、不可复用、找回后注销设备', async (context) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'novelsite-mail-'))
  Object.assign(process.env, {
    NODE_ENV: 'test', DB_FILE: path.join(directory, 'test.db'), AUTO_SEED: 'false',
    RESEND_API_KEY: 'test-only', MAIL_FROM: 'test@example.org',
  })
  const { db, get, run } = await import('../src/db/client.ts')
  context.after(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const { requestEmailCode } = await import('../src/services/email.service.ts')
  const { register, bindEmail, login, resetPassword } = await import('../src/services/auth.service.ts')
  const { authenticate } = await import('../src/lib/auth.ts')
  const { getUser } = await import('../src/services/user.service.ts')
  let lastCode = ''
  context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.resend.com/emails')
    const payload = JSON.parse(String(options.body))
    lastCode = payload.text.match(/\d{6}/)[0]
    return Response.json({ id: 'sent' })
  })
  const email = 'Reader@Example.org'
  const input = { name: '邮箱读者', password: 'initial-password', email }
  assert.deepEqual(await requestEmailCode({ purpose: 'register', email }), { accepted: true })
  await assert.rejects(requestEmailCode({ purpose: 'register', email }), { code: 'EMAIL_COOLDOWN' })
  const wrong = lastCode === '000000' ? '111111' : '000000'
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(register({ ...input, code: wrong }, {}), { code: 'INVALID_CODE' })
  }
  await assert.rejects(register({ ...input, code: lastCode }, {}), { code: 'INVALID_CODE' })
  assert.equal(get('SELECT id FROM users'), undefined)
  run('UPDATE email_challenges SET expires_at = 0')
  await requestEmailCode({ purpose: 'register', email })
  const reader = await register({ ...input, code: lastCode }, {})
  assert.equal(reader.user.emailVerified, true)
  assert.equal(reader.user.email, 'reader@example.org')
  assert.equal(getUser(reader.user.id).email, undefined)
  assert.equal(getUser(reader.user.id).emailVerified, undefined)
  const session = authenticate(reader.token)!
  const newEmail = 'new@example.org'
  await requestEmailCode({ purpose: 'bind', email: newEmail }, session.user.id)
  const binding = { email: newEmail, password: input.password, code: lastCode }
  await assert.rejects(bindEmail(session.user, { ...binding, password: 'wrong' }, session.sessionId, ''), { code: 'WRONG_PASSWORD' })
  await assert.rejects(resetPassword({ ...binding, newPassword: 'wrong-purpose' }, ''), { code: 'INVALID_CODE' })
  assert.equal((await bindEmail(session.user, binding, session.sessionId, '')).email, newEmail)
  lastCode = ''
  await requestEmailCode({ purpose: 'reset', email })
  assert.equal(lastCode, '')
  await requestEmailCode({ purpose: 'reset', email: newEmail })
  run('UPDATE email_challenges SET expires_at = 0')
  const reset = () => resetPassword({ email: newEmail, code: lastCode, newPassword: 'reset-password' }, '')
  await assert.rejects(reset(), { code: 'INVALID_CODE' })
  await requestEmailCode({ purpose: 'reset', email: newEmail })
  assert.equal((await reset()).changed, true)
  await assert.rejects(reset(), { code: 'INVALID_CODE' })
  assert.equal(authenticate(reader.token), null)
  await assert.rejects(login(newEmail, input.password, {}), { code: 'INVALID_CREDENTIALS' })
  assert.equal((await login(newEmail.toUpperCase(), 'reset-password', {})).user.id, reader.user.id)
})
