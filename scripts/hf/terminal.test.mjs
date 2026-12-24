import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { stripVTControlCharacters } from 'node:util'
import { createElement } from 'react'
import { renderToString } from 'ink'
import sharp from 'sharp'
import { SCHEMA } from '../../server/src/db/schema.ts'
import { restoreReaders } from './preview-accounts.mjs'
import { HfCore } from './core.mjs'
import { HfError } from './errors.mjs'
import { createLogReader } from './log-tail.mjs'
import { RunStateStore, parseLogLine } from './run-state.mjs'
import { ServiceManager } from './services.mjs'
import { launchAction, performAction } from './terminal-actions.mjs'
import { TerminalSession } from './terminal-session.mjs'
import { Dashboard } from './terminal.mjs'

function sandbox(context) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hf-terminal-test-'))
  context.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = {
    ...process.env, HF_HOME: dir, HF_PROFILE: 'real-readonly', HF_SNAPSHOT_DIR: path.join(dir, 'snapshots'),
    DB_FILE: path.join(dir, 'test.db'), UPLOAD_DIR: path.join(dir, 'uploads'), NO_OPEN: '1',
  }
  const store = new RunStateStore({ dir })
  return { store, env }
}

function sessionFor(context, options = {}, run) {
  const { store } = sandbox(context)
  const exits = []
  const opened = []
  const session = new TerminalSession({ store }, { openBrowser: url => opened.push(url), ...options }, () => {}, code => exits.push(code), run)
  session.probe = async () => {}
  context.after(() => session.close())
  const press = (text, key = {}) => session.key(text, key, 8, 64)
  return { store, session, press, exits, opened }
}

function draw(session, columns = 80, rows = 24) {
  const view = createElement(Dashboard, { session, columns, rows })
  return stripVTControlCharacters(renderToString(view, { columns }))
}

test('增量日志保留跨批次中文和半行，截断、替换后从头跟踪', context => {
  const { store } = sandbox(context)
  const file = store.logPath('api')
  const read = createLogReader(store, { service: 'api', limit: 2 })
  const bytes = Buffer.from('一\n二\n三\n海风团\r\n')
  writeFileSync(file, bytes.subarray(0, 13))
  assert.deepEqual(read().map(entry => entry.message), ['二', '三'])
  assert.deepEqual(read(), [])
  appendFileSync(file, bytes.subarray(13))
  assert.equal(read()[0].message, '海风团')
  appendFileSync(file, '尚未完成')
  assert.deepEqual(read(), [])
  writeFileSync(file, '覆盖\n')
  assert.deepEqual(read().map(entry => entry.message), ['覆盖'])
  renameSync(file, file + '.old')
  writeFileSync(file, '新文件第一条\n')
  assert.equal(read()[0].message, '新文件第一条')
  writeFileSync(file, '更长的同名文件覆盖\n')
  assert.equal(read()[0].message, '更长的同名文件覆盖')
  assert.deepEqual(read(), [])
})

test('按服务、级别、请求筛选，跨越 256 KiB 块的记录不重复不丢失', context => {
  const { store } = sandbox(context)
  const read = createLogReader(store, { service: 'api', level: 'warning', requestId: 'req_log' })
  assert.deepEqual(read(), [])
  const file = store.logPath('api')
  appendFileSync(file, '无'.repeat(50).concat('\n').repeat(1736))
  store.appendLog('api', { level: 'warn', requestId: 'req_log', message: '目标事件' })
  store.appendLog('api', { level: 'warn', requestId: 'req_extra', message: '其他请求' })
  store.appendLog('ssr', { level: 'warn', requestId: 'req_log', message: '其他服务' })
  store.appendLog('api', { level: 'info', requestId: 'req_log', message: '其他级别' })
  assert.deepEqual([...read(), ...read()].map(entry => entry.message), ['目标事件'])
  assert.deepEqual(read(), [])
})

test('日志过滤凭证、请求体、控制序列，保留诊断字段且不被详情覆盖', context => {
  const { store } = sandbox(context)
  const details = { token: 'PRIVATE', body: 'PRIVATE', request_body: 'PRIVATE', cookie: 'PRIVATE', nested: { value: 'PRIVATE' },
    service: 'wrong', message: 'PRIVATE', level: 'wrong', status: 403, path: '/api?access_token=PRIVATE&ok=1', ms: 23 }
  store.appendLog('api', { message: '\x1b[31m警告\x1b[0m\nAuthorization: Bearer PRIVATE', level: 'warn', requestId: 'req_log', details })
  const text = readFileSync(store.logPath('api'), 'utf8')
  assert.doesNotMatch(text, /PRIVATE|wrong|\\u001b/)
  const [entry] = createLogReader(store)()
  assert.equal(entry.status, 403)
  assert.equal(entry.level, 'warn')
  assert.equal(entry.path, '/api?access_token=[redacted]&ok=1')
  for (const raw of ['Cookie: value=PRIVATE; other=PRIVATE', 'POST payload: PRIVATE text', 'GET /?apiKey=PRIVATE',
    JSON.stringify({ cookie: 'PRIVATE', headers: { value: 'PRIVATE' }, apiKey: 'PRIVATE', status: 403 }),
    JSON.stringify({ message: 'login', requestId: 'req_1\x1b[2J', body: 'PRIVATE', refreshToken: 'PRIVATE' })]) {
    assert.doesNotMatch(JSON.stringify(parseLogLine(raw, 'api')), /PRIVATE|\\u001b/)
  }
})

test('命令面板、历史、补全与日志筛选可只用键盘完成', context => {
  const { session, press } = sessionFor(context)
  session.logs = [
    { service: 'api', level: 'warn', message: 'http.request', path: '/books', method: 'GET', requestId: 'req_trace', status: 404, ms: 13 },
    { service: 'gateway', level: 'info', message: 'proxy', requestId: 'req_trace' },
    { service: 'api', level: 'info', message: 'http.request', path: '/other', method: 'GET' },
  ]
  press('p', { ctrl: true })
  press('筛选')
  assert.match(draw(session), /没有匹配/)
  press('', { escape: true })
  press('/lo')
  press('', { tab: true })
  press(' api wrn')
  press('', { leftArrow: true })
  press('', { leftArrow: true })
  press('a')
  assert.equal(session.input.value, 'logs api warn')
  press('', { return: true })
  assert.match(draw(session), /GET \/books 404 13ms/)
  assert.equal(session.entries.length, 1)
  press('', { return: true })
  assert.equal(session.entries.length, 2)
  press('', { escape: true })
  press('f', { ctrl: true })
  press('BOOKS')
  press('', { return: true })
  assert.equal(session.entries.length, 1)
  press('/')
  press('', { upArrow: true })
  assert.equal(session.input.value, 'logs api warn')
  press('', { escape: true })
  press('p', { ctrl: true })
  press('帮助')
  press('', { return: true })
  assert.equal(session.page, 'help')
  assert.match(draw(session), /\/restart api/)
})

test('日志缓冲上限、翻页、暂停和长行查看在窗口变化时仍稳定', context => {
  const { session, press } = sessionFor(context)
  const entries = Array.from({ length: 2020 }, (_, index) => ({ service: 'api', time: '2026-01-01T00:00:00Z', level: 'info', message: '日志' + index }))
  session.read = () => entries
  session.tail()
  assert.equal(session.entries.length, 2000)
  press('', { home: true })
  assert.match(draw(session), /日志20\b/)
  session.read = () => [{ ...entries[0], message: '中文'.repeat(300) + '结尾' }]
  session.tail()
  assert.match(draw(session), /日志20\b/)
  press('', { end: true })
  press('', { rightArrow: true })
  assert.match(draw(session, 64, 16), /日志详情/)
  press('', { end: true })
  assert.match(draw(session, 64, 16), /结尾/)
  press('', { escape: true })
  assert.match(draw(session, 42, 10), /日志已暂停/)
  assert.match(draw(session, 24, 6), /放大终端/)
  press(' ')
  assert.equal(session.paused, null)
})

test('维护操作须确认；操作中请求退出时只等待当前操作，不重复执行', async context => {
  const calls = []
  const gate = Promise.withResolvers()
  const { session, press, exits } = sessionFor(context, {}, (command, options) => {
    calls.push([command, options.target])
    return gate.promise
  })
  session.execute('/stop')
  press('n')
  session.execute('/restart api')
  assert.deepEqual(calls, [])
  assert.match(draw(session), /Y 确认/)
  press('y')
  session.execute('/stop')
  assert.equal(session.pending, null)
  press('q')
  assert.deepEqual(exits, [])
  gate.resolve({ message: '完成' })
  await gate.promise
  assert.deepEqual(exits, [0])
  assert.deepEqual(calls, [['restart', 'api']])
})

test('连接面板不启动预览，默认启动遵循打开选项并保护临时副本', async context => {
  const calls = []
  const { session, opened, press } = sessionFor(context, { autoOpen: false }, async (command, options) => {
    calls.push(command)
    if (!options.confirmed) throw new HfError('WRITABLE_RESTART', '有可写副本')
    return { url: 'http://localhost', open: true, message: '已启动' }
  })
  session.start()
  assert.deepEqual(calls, [])
  await session.action('up', undefined, true)
  assert.equal(session.pending.command, 'up')
  press('n')
  assert.equal(session.exitCode, 0)
  assert.deepEqual(calls, ['up'])
  await session.action('up', undefined, true)
  press('y')
  await Promise.resolve()
  assert.deepEqual(calls, ['up', 'up', 'up'])
  assert.equal(session.exitCode, 0)
  assert.deepEqual(opened, [])
  session.options.autoOpen = true
  await session.action('up', undefined, true, true)
  assert.deepEqual(opened, ['http://localhost'])
})

test('核心替换可写副本之前中断，原运行目录仍在且没有停服', async context => {
  const { store } = sandbox(context)
  const core = new HfCore({ store })
  store.writeState({ readOnly: false, runId: 'lab', services: {} })
  core.snapshotManager.getCurrent = () => ({ verified: true })
  await assert.rejects(core.startServicesLocked({}, { protectWritable: true }), { code: 'WRITABLE_RESTART' })
  assert.equal(store.readState().runId, 'lab')
})

test('无快照时明确提示恢复入口，恢复后退出码重置', async context => {
  let available = false
  const { session, press, exits } = sessionFor(context, { autoOpen: false }, async () => {
    if (!available) throw new HfError('SNAPSHOT_NOT_FOUND', '没有已验证的真实数据快照：缺失封面缩略图')
    return { message: '运行中', open: false, snapshot: 'checked' }
  })
  await session.action('up', undefined, true)
  const first = draw(session)
  assert.match(first, /缺失封面缩略图/)
  assert.match(first, /hf refresh/)
  assert.match(first, /\/snapshot/)
  assert.equal(session.exitCode, 2)
  available = true
  await session.action('up')
  press('q')
  assert.deepEqual(exits, [0])
})

test('面板轮询复用健康检查，主动诊断和运行实例变化强制重测', async context => {
  const { store } = sandbox(context)
  const manager = new ServiceManager({ store })
  const state = { runId: 'first', services: { ssr: { pid: process.pid, port: 12345 } } }
  store.writeState(state)
  let count = 0
  manager.probe = async () => ({ healthy: true, checkedAt: new Date().toISOString(), ms: ++count })
  const previous = { runId: state.runId, services: (await manager.probeState()).services }
  assert.equal((await manager.probeState({ previous })).healthyCount, 1)
  assert.equal(count, 1)
  await manager.probeState()
  store.writeState({ ...state, runId: 'second' })
  await manager.probeState({ previous })
  assert.equal(count, 3)
})

test('已失效的快照不允许切换，列表和启动失败都会解释原因', async context => {
  const { env } = sandbox(context)
  mkdirSync(path.join(env.HF_SNAPSHOT_DIR, 'hf-invalid'), { recursive: true })
  const names = ['HF_HOME', 'HF_SNAPSHOT_DIR', 'HF_PROFILE', 'DB_FILE', 'UPLOAD_DIR']
  const before = names.map(name => process.env[name])
  context.after(() => names.forEach((name, index) => {
    if (before[index] === undefined) delete process.env[name]
    else process.env[name] = before[index]
  }))
  for (const name of names) process.env[name] = env[name]
  const core = new HfCore()
  const { snapshots } = await performAction(core, 'snapshot', {})
  assert.match(snapshots[0].reason, /缺少 library.db/)
  await assert.rejects(performAction(core, 'switch', { target: snapshots[0].id }), { code: 'SNAPSHOT_INVALID' })
  await assert.rejects(launchAction('up', {}, () => {}), { code: 'SNAPSHOT_NOT_FOUND', message: /缺少 library.db/, exitCode: 2 })
  assert.equal(core.store.readLock(), null)
})

test('重定向和 Agent 不进交互界面；保持 JSON、JSONL 和失败退出码', context => {
  const { env, store } = sandbox(context)
  const cli = (...args) => {
    const result = spawnSync(process.execPath, [path.resolve(import.meta.dirname, '../hf-cli.mjs'), ...args], { env, encoding: 'utf8', timeout: 15000, windowsHide: true })
    assert.ifError(result.error)
    assert.doesNotMatch(result.stdout, /\x1b|预览调试台/)
    return result
  }
  const status = cli('tui', '--agent')
  assert.equal(status.status, 0)
  assert.equal(JSON.parse(status.stdout).status, 'notRunning')
  assert.match(cli('tui').stdout, /notRunning|stopped/)
  const up = cli('--agent')
  assert.equal(up.status, 2)
  assert.equal(JSON.parse(up.stdout).code, 'SNAPSHOT_NOT_FOUND')
  const plain = cli('--plain', '--no-open')
  assert.equal(plain.status, 2)
  assert.match(plain.stderr, /hf refresh/)
  store.appendLog('control', { message: 'first', level: 'warn' })
  store.appendLog('control', { message: 'second', level: 'warn' })
  const logs = cli('logs', '--agent', '--service', 'control')
  assert.equal(logs.status, 0)
  assert.deepEqual(logs.stdout.trim().split('\n').map(line => JSON.parse(line).message), ['first', 'second'])
})

test('预览只跟随已发布的官网快照，不能用归档或过期缓存掩盖缺图', async context => {
  const { store, env } = sandbox(context)
  const manager = new HfCore({ store }).snapshotManager
  manager.rootFor = () => env.HF_SNAPSHOT_DIR
  const bytes = await sharp({ create: { width: 15, height: 20, channels: 3, background: '#458bcd' } }).webp().toBuffer()
  const hash = data => createHash('sha256').update(data).digest('hex')
  const key = hash(bytes)
  const id = 'hf-20261001-abcdef'
  const directory = path.join(env.HF_SNAPSHOT_DIR, id)
  const media = path.join(directory, 'uploads', key.slice(0, 2))
  mkdirSync(media, { recursive: true })
  writeFileSync(path.join(media, key + '.webp'), bytes)
  const thumb = path.join(media, key + '-480.webp')
  writeFileSync(thumb, bytes)
  const library = path.join(directory, 'library.db')
  const database = new DatabaseSync(library)
  const author = randomUUID()
  const book = randomUUID()
  const chapter = randomUUID()
  try {
    database.exec(SCHEMA)
    database.prepare("INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES(?,'作者','writer','author','','','')").run(author)
    database.prepare(`INSERT INTO books(id,title,author,author_id,category,chapters_count,created_at,updated_at,cover_url)
      VALUES(?,'书名','作者',?,'小说',1,'','',?)`).run(book, author, '/uploads/' + key.slice(0, 2) + '/' + key + '.webp')
    database.prepare("INSERT INTO chapters(id,book_id,chapter_index,title,published_at,updated_at) VALUES(?,?,0,'开篇','','')").run(chapter, book)
    database.prepare("INSERT INTO paragraphs VALUES(?,0,'第一段')").run(chapter)
  } finally { database.close() }
  manager.writeLatestPointer({}, id)
  assert.throws(() => manager.getCurrent({}), { code: 'SNAPSHOT_NOT_FOUND' })
  const origin = 'https://haifengtuan.com'
  writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ id, managedBy: 'hf', origin, sourceUrl: origin, librarySha256: hash(readFileSync(library)) }))
  const selected = manager.getCurrent({})
  assert.equal(selected.id, id)
  assert.equal(manager.getCurrent({}).cached, true)
  manager.writeLatestPointer({}, 'hf-20261002-aaaaaa')
  assert.throws(() => manager.getCurrent({}), { code: 'SNAPSHOT_NOT_FOUND' })
  assert.equal(manager.listSnapshots({}).some(item => item.current), false)
  manager.activate({}, id)
  rmSync(thumb)
  const invalid = manager.verify(directory, { force: true })
  assert.match(invalid.errors.join(), /缺失 1 张封面缩略图/)
  const previous = store.readCache()[id]
  store.writeCache({ [id]: { key: previous.key.slice(previous.key.indexOf(id + '|')), result: selected } })
  assert.throws(() => manager.getCurrent({}), { code: 'SNAPSHOT_NOT_FOUND' })
  assert.throws(() => manager.activate({}, id), { code: 'SNAPSHOT_INVALID' })
})

test('本机读者随整站重启保留，临时调试账号、公开作者和旧作品不混入新副本', async context => {
  const { store } = sandbox(context)
  const service = new ServiceManager({ store })
  const prepare = (runId, local) => {
    const runDir = path.join(store.runsDir, runId)
    mkdirSync(runDir)
    const library = path.join(runDir, 'library.db')
    const database = new DatabaseSync(library)
    database.exec(SCHEMA)
    database.close()
    store.writeState({ profile: local ? 'real-readonly' : 'real-lab', runId, runDir, readOnly: local, previewAccounts: local ? 'local' : 'temporary', services: {} })
    return { runDir, library }
  }
  for (const local of [true, false]) {
    const { library } = prepare(local ? 'normal' : 'lab', local)
    const database = new DatabaseSync(library)
    try {
      const id = local ? 'reader' : 'temporary'
      database.prepare(`INSERT INTO users(id,name,handle,role,password_hash,password_salt,joined_at,created_at,updated_at)
        VALUES(?,?,?,'reader',?,?,'','','')`).run(id, id, id, randomUUID(), randomUUID())
      database.prepare(`INSERT INTO sessions(id,user_id,token_hash,created_at,expires_at,last_used_at) VALUES('session',?,?,'','2099','')`).run(id, randomUUID())
      database.prepare(`INSERT INTO account_factors(user_id,sealed,enabled_at) VALUES(?,?,'enabled')`).run(id, randomUUID())
      database.exec(`INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES('writer','原作者','writer','author','','','');
        INSERT INTO books(id,title,author,author_id,category,created_at,updated_at) VALUES('work','旧作品','原作者','writer','小说','','')`)
    } finally { database.close() }
    assert.equal((await service.stopAll()).cleanedRun, true)
  }
  const { library, runDir } = prepare('restored', true)
  restoreReaders(store, runDir)
  const fresh = new DatabaseSync(library, { readOnly: true })
  try {
    assert.deepEqual(fresh.prepare('SELECT id FROM users').all().map(row => row.id), ['reader'])
    assert.equal(fresh.prepare('SELECT user_id FROM sessions').get().user_id, 'reader')
    assert.equal(fresh.prepare('SELECT user_id FROM account_factors').get().user_id, 'reader')
    assert.equal(fresh.prepare('SELECT 1 FROM books').get(), undefined)
  } finally { fresh.close() }
  const damaged = new DatabaseSync(library)
  damaged.exec('DROP TABLE sessions')
  damaged.close()
  await assert.rejects(service.stopAll(), { code: 'PREVIEW_ACCOUNTS_FAILED' })
  assert.equal(store.readState().runDir, runDir)
  assert.ok(readFileSync(library).length)
})

test('hf 配置布尔类型校验、预览隔离邮件凭证、运行中快照防误删与损坏锁恢复', async context => {
  const { store, env } = sandbox(context)
  const { existsSync, utimesSync } = await import('node:fs')
  const { ConfigStore, validateProfile } = await import('./config.mjs')
  const { SnapshotManager } = await import('./snapshots.mjs')
  const configStore = new ConfigStore()
  const snapshotsDir = env.HF_SNAPSHOT_DIR
  const hash = data => createHash('sha256').update(data).digest('hex')

  // 1. advanced 布尔字段不接受字符串 "false"/"true"
  const active = configStore.active().profile
  assert.throws(
    () => validateProfile({ ...active, advanced: { ...active.advanced, trustProxy: 'false' } }),
    { code: 'CONFIG_INVALID' },
  )
  assert.throws(
    () => validateProfile({ ...active, advanced: { ...active.advanced, lanEnabled: 'false' } }),
    { code: 'CONFIG_INVALID' },
  )

  // 2. ServiceManager.buildEnv 不继承宿主机 RESEND_API_KEY / MAIL_FROM
  const previousKey = process.env.RESEND_API_KEY
  const previousFrom = process.env.MAIL_FROM
  process.env.RESEND_API_KEY = 're_test_secret_should_not_leak'
  process.env.MAIL_FROM = 'noreply@example.com'
  try {
    const svc = new ServiceManager({ store, configStore })
    const built = svc.buildEnv(active, null, path.join(store.runsDir, 'r1'), { gateway: 6034, api: 6035, ssr: 6036 }, 'r1')
    assert.equal(built.apiEnv.RESEND_API_KEY, '')
    assert.equal(built.apiEnv.MAIL_FROM, '')
    assert.equal(built.apiEnv.EMAIL_VERIFICATION_REQUIRED, '')
  } finally {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = previousKey
    if (previousFrom === undefined) delete process.env.MAIL_FROM
    else process.env.MAIL_FROM = previousFrom
  }

  // 3. SnapshotManager.prune() 不删除当前运行中快照
  const makeManagedSnapshot = (id) => {
    const dir = path.join(snapshotsDir, id)
    mkdirSync(path.join(dir, 'uploads'), { recursive: true })
    const library = path.join(dir, 'library.db')
    const db = new DatabaseSync(library)
    db.exec(SCHEMA)
    db.exec(`INSERT INTO users(id,name,handle,role,joined_at,created_at,updated_at) VALUES('u','作者','u','author','','','');
      INSERT INTO books(id,title,author,author_id,category,chapters_count,created_at,updated_at) VALUES('b','书','作者','u','小说',1,'','');
      INSERT INTO chapters(id,book_id,chapter_index,title,word_count,published_at,updated_at) VALUES('c','b',0,'一',10,'','')`)
    db.close()
    const origin = 'https://haifengtuan.com'
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id, managedBy: 'hf', origin, sourceUrl: origin, librarySha256: hash(readFileSync(library)) }))
    return dir
  }
  const s1Dir = makeManagedSnapshot('hf-20261001-000001')
  makeManagedSnapshot('hf-20261002-000002')
  makeManagedSnapshot('hf-20261003-000003')
  const manager = new SnapshotManager({
    store,
    getSnapshotDir: () => snapshotsDir,
    getRuntimeState: () => ({ snapshotId: 'hf-20261001-000001' }),
  })
  manager.rootFor = () => snapshotsDir
  manager.prune({ keepSnapshots: 1 }, 'hf-20261003-000003')
  assert.equal(existsSync(s1Dir), true)

  // 4. 损坏的 0 字节过期 lock.json 自动清理不死锁
  writeFileSync(store.lockFile, '')
  const past = new Date(Date.now() - 10_000)
  utimesSync(store.lockFile, past, past)
  const lock = store.acquireLock('test-recover')
  assert.ok(lock.token)
  lock.release()
})
