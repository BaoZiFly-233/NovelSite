export const handleHint = '3–24 位英文字母、数字、下划线或短横线'
export const passwordHint = '8–72 个字符，建议使用独立的长密码'

export function nameError(name: string) {
  const value = name.trim()
  if (value.length > 48 || [...value].length < 2 || [...value].length > 24) return '昵称需要 2–24 个字符'
  if (/[@＠\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) return '昵称不能包含 @、换行或隐藏字符'
}

export function normalizeHandle(handle: string) {
  return handle.trim().replace(/^@/, '').toLowerCase()
}

export function handleError(handle: string) {
  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(handle.trim().replace(/^@/, ''))) return handleHint
}

export function passwordError(password: string) {
  if (password.length > 144 || [...password].length < 8 || [...password].length > 72) return '密码需要 8–72 个字符'
  if (!/[^\s\p{Cf}]/u.test(password) || /\p{Cc}/u.test(password)) return '密码不能全是空白或包含控制字符'
}

export function emailError(email: string) {
  const value = email.trim()
  if (value.length > 254 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value)
    || /(^\.|\.\.|\.@|[@.]-|-(?:\.|$))/.test(value)) return '请填写有效的邮箱地址'
}
