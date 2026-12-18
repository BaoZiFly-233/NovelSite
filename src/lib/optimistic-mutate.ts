import { toast } from 'sonner'

import { getApiToken } from './api'

const pending = new Set<string>()

export async function optimisticMutate<Result>(options: {
  key: string
  apply: () => () => void
  request: () => Promise<Result>
  commit: (result: Result) => void
}): Promise<void> {
  const token = getApiToken()
  if (!token) return
  const key = `${token}:${options.key}`
  if (pending.has(key)) return
  pending.add(key)
  const rollback = options.apply()
  try {
    const result = await options.request()
    if (token === getApiToken()) options.commit(result)
  } catch (error) {
    if (token !== getApiToken()) return
    rollback()
    toast.error(error instanceof Error ? error.message : '操作失败，请重试', {
      action: { label: '重试', onClick: () => { if (token === getApiToken()) void optimisticMutate(options) } },
    })
  } finally { pending.delete(key) }
}
