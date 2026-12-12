export function bookTitleError(value: string) {
  if (value.trim().length < 2 || value.trim().length > 40) return '书名需要 2-40 个字符'
}

export function synopsisError(value: string) {
  if (value.trim().length < 20) return '简介至少 20 个字'
}

export function authorStatementError(value: string) {
  if (value.trim().length < 20 || value.trim().length > 2000) return '申请说明需要 20 至 2000 个字符'
}

export function chapterContentError(value: string) {
  if (!value.trim()) return '章节正文不能为空'
}

export function tiebaFieldError(value: string, label: string, limit: number) {
  if (!value.trim() || value.trim().length > limit || /[\p{Cc}\p{Cf}]/u.test(value.trim())) return `请填写${label}，最多 ${limit} 字`
}
