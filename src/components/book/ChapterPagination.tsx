import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useRef } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface ChapterPaginationProps {
  meta: { page: number; totalPages: number; hasMore: boolean }
  loading: boolean
  onPage: (page: number) => void
  compact?: boolean
}

export function ChapterPagination({ meta, loading, onPage, compact }: ChapterPaginationProps) {
  const input = useRef<HTMLInputElement>(null)
  const { page, totalPages, hasMore } = meta
  if (totalPages <= 1) return null

  return (
    <form aria-label="目录分页" className={`flex flex-wrap items-center justify-between gap-1 text-sm ${compact ? 'border-t px-2 py-3' : 'mt-4'}`}
      noValidate onSubmit={event => {
        event.preventDefault()
        const field = input.current
        if (!field || loading) return
        const target = Number(field.value)
        if (!/^\d+$/.test(field.value) || !Number.isSafeInteger(target) || target < 1 || target > totalPages) {
          field.setCustomValidity(`请输入 1 至 ${totalPages} 之间的整数`)
          field.reportValidity()
          return
        }
        field.value = ''
        if (target !== page) onPage(target)
      }}>
      <Button variant={compact ? 'ghost' : 'outline'} size={compact ? 'icon' : 'sm'} aria-label="上一页目录"
        disabled={loading || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className={compact ? undefined : 'sm:hidden'} />
        {!compact && <span className="hidden sm:inline">上一页目录</span>}
      </Button>
      <span className="tabular-nums" aria-live="polite">{page} / {totalPages}</span>
      <div className="flex items-center gap-1">
        <Input key={`${page}:${totalPages}`} ref={input} aria-label="目录页码" placeholder="页码" inputMode="numeric"
          className="w-14 [&>input]:px-1 [&>input]:text-center" disabled={loading}
          onInput={event => event.currentTarget.setCustomValidity('')} />
        <Button type="submit" variant="ghost" size="sm" disabled={loading}>跳转</Button>
      </div>
      <Button variant={compact ? 'ghost' : 'outline'} size={compact ? 'icon' : 'sm'} aria-label="下一页目录"
        disabled={loading || !hasMore} onClick={() => onPage(page + 1)}>
        {!compact && <span className="hidden sm:inline">下一页目录</span>}
        <ChevronRight className={compact ? undefined : 'sm:hidden'} />
      </Button>
    </form>
  )
}
