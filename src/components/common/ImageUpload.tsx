import { ImagePlus, Loader2, UploadCloud, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { uploadImage } from '@/lib/api'
import { UserAvatar } from './UserAvatar'

interface ImageUploadProps {
  value?: string
  onChange: (url: string) => void
  /** 封面 2:3，头像 1:1 */
  shape?: 'cover' | 'avatar'
  className?: string
  label?: string
  hint?: string
  disabled?: boolean
}

/**
 * 通用图片上传：拖拽 / 点击选择 / 预览 / 移除。
 * 上传走 /api/v1/uploads，返回站内 /uploads/... 地址。
 */
export function ImageUpload({
  value,
  onChange,
  shape = 'cover',
  className,
  label = '上传图片',
  hint = 'PNG / JPEG / WebP / GIF，≤ 4MB',
  disabled,
}: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  const pick = () => {
    if (!disabled && !uploading) inputRef.current?.click()
  }

  const handleFile = async (file: File | undefined) => {
    if (!file || disabled || uploading) return
    setError('')
    setUploading(true)
    try {
      const url = await uploadImage(file, shape)
      onChange(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败')
    } finally {
      setUploading(false)
    }
  }

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    void handleFile(event.dataTransfer.files?.[0])
  }

  return (
    <div className={cn('space-y-2', className)}>
      {label && <p className="text-sm font-medium">{label}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      {shape === 'avatar' ? (
        <div className="flex flex-col items-start gap-2" onDragOver={event => event.preventDefault()} onDrop={onDrop}>
          <button type="button" onClick={pick} disabled={disabled || uploading} aria-label={value ? '更换头像' : '上传头像'}
            className="relative inline-flex cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60">
            <UserAvatar user={{ id: '', name: label, avatarUrl: value }} size="xl" />
            <span className="absolute right-0 bottom-0 grid size-8 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            </span>
          </button>
          {value && <Button type="button" size="sm" variant="ghost" disabled={disabled || uploading} onClick={() => onChange('')}>恢复默认</Button>}
        </div>
      ) : value ? (
        <div className="relative inline-flex">
          <img
            src={value}
            alt={label}
            className="aspect-[2/3] w-[150px] rounded-md border border-border bg-muted object-cover"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            className="absolute -top-2 -right-2 rounded-full shadow-sm"
            disabled={uploading || disabled}
            onClick={() => onChange('')}
            aria-label="移除图片"
          >
            <X className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            disabled={uploading || disabled}
            onClick={pick}
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
            更换
          </Button>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={pick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') pick()
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 text-center transition-colors hover:bg-muted/60',
            'aspect-[2/3] w-[150px]',
            dragging && 'border-primary bg-primary/5',
            (disabled || uploading) && 'pointer-events-none opacity-60',
          )}
        >
          {uploading ? <Loader2 className="size-5 animate-spin text-primary" /> : <UploadCloud className="size-5 text-muted-foreground" />}
          <span className="px-2 text-[11px] leading-tight text-muted-foreground">
            {uploading ? '上传中…' : '点击或拖拽'}
          </span>
        </div>
      )}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  )
}
