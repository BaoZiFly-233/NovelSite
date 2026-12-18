export interface MailOptions {
  mailEnabled: boolean
  emailRequired: boolean
  previewAccounts?: 'local' | 'temporary'
}

export const handleHint = '3–40 位，英文字母开头，只能使用字母、数字和下划线'
export const passwordHint = '10–128 个字符，建议使用独立的长密码'

export function nameError(name: string) {
  const value = name.trim()
  if (value.length > 80 || [...value].length < 2 || [...value].length > 40) return '昵称需要 2–40 个字符'
  if (/[@＠\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return '昵称不能包含 @、换行或隐藏字符'
}

export function normalizeHandle(handle: string) {
  return handle.trim().replace(/^@/, '').toLowerCase()
}

export function handleError(handle: string) {
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,39}$/.test(handle.trim())) return handleHint
}

export function passwordError(password: string) {
  if (password.length > 256 || [...password].length < 10 || [...password].length > 128) return '密码需要 10–128 个字符'
  if (!/[^\s\p{Cf}]/u.test(password) || /\p{Cc}/u.test(password)) return '密码不能全是空白或包含控制字符'
}

export function emailError(email: string) {
  const value = email.trim()
  if (value.length > 254 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)
    || /(^\.|\.\.|\.@|[@.]-|-(?:\.|$))/.test(value)) return '请填写有效的邮箱地址'
}
