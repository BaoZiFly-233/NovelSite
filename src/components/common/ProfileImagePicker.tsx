import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function ProfileImagePicker({ kind, file, onChange, disabled }: {
  kind: 'proof' | 'banner'
  file: File | null
  onChange: (file: File | null) => void
  disabled: boolean
}) {
  const picker = useRef<HTMLInputElement>(null)
  const preview = useRef<HTMLImageElement>(null)
  const [error, setError] = useState('')
  const banner = kind === 'banner'
  const label = banner ? '横幅' : '贴吧截图'
  useEffect(() => {
    if (!file || !preview.current) return
    const url = URL.createObjectURL(file)
    preview.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <div className="space-y-2">
    <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={event => {
      const chosen = event.target.files?.[0]
      event.target.value = ''
      if (!chosen) return
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(chosen.type) || !chosen.size || chosen.size > 4 * 1024 * 1024) {
        setError('请选择不超过 4 MB 的 PNG、JPEG 或 WebP 图片')
        return
      }
      setError('')
      onChange(chosen)
    }} />
    {file && <img ref={preview} alt={`${label}预览`} className={banner ? 'aspect-[4/1] w-full rounded-lg object-cover object-[center_46%]' : 'max-h-48 max-w-full rounded-lg object-contain'} />}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" disabled={disabled} onClick={() => picker.current?.click()}><ImagePlus />{file ? '替换' : '上传'}{label}</Button>
      {file && <Button type="button" variant="ghost" size="icon" aria-label={`移除${label}`} disabled={disabled} onClick={() => { onChange(null); setError('') }}><X /></Button>}
      <span className="text-xs text-muted-foreground">PNG、JPEG、WebP · ≤ 4 MB</span>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>
}
