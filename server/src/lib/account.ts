import { handleError, nameError, normalizeHandle, passwordError } from '../../../shared/contracts/account-rules.ts'
import { all, get } from '../db/client.ts'
import type { DbUserRow } from '../types.ts'
import { HttpError } from './http.ts'

const loginMatch = 'handle = ? COLLATE NOCASE OR name = ? COLLATE NOCASE OR email = ? COLLATE NOCASE'

export function identifierTaken(value: string, exceptId = '') {
  return !!get(`SELECT 1 FROM users WHERE (${loginMatch}) AND id != ? LIMIT 1`, value, value, value, exceptId)
}

export function findUserByLogin(value: string) {
  const rows = all<DbUserRow>(
    `SELECT * FROM users WHERE ${loginMatch}
     ORDER BY CASE WHEN handle = ? THEN 0 WHEN email = ? THEN 1 WHEN name = ? THEN 2 ELSE 3 END LIMIT 2`,
    value, value, value, value, value, value,
  )
  const first = rows[0]
  if (!first || !rows[1] || first.handle === value || first.email === value) return first
  if (first.name === value && rows[1].name !== value) return first
  return undefined
}

export function checkedName(input: unknown, exceptId?: string) {
  const name = typeof input === 'string' ? input.trim() : ''
  const message = nameError(name)
  if (message) throw new HttpError(400, message, 'INVALID_NAME')
  if (get('SELECT 1 FROM users WHERE (handle = ? COLLATE NOCASE OR email = ? COLLATE NOCASE) AND id != ? LIMIT 1', name, name, exceptId ?? '')) {
    throw new HttpError(409, '昵称不能与其他人的登录账号相同', 'NAME_TAKEN')
  }
  return name
}

export function checkHandle(input: unknown) {
  const raw = typeof input === 'string' ? input : ''
  const message = handleError(raw)
  if (message) throw new HttpError(400, message, 'INVALID_HANDLE')
  const handle = normalizeHandle(raw)
  return { handle, available: !identifierTaken(handle) }
}

export function checkedPassword(input: unknown) {
  const password = typeof input === 'string' ? input : ''
  const message = passwordError(password)
  if (message) throw new HttpError(400, message, 'INVALID_PASSWORD')
  return password
}
