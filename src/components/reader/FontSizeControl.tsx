import { Minus, Plus } from 'lucide-react'
import { IconButton } from '@/components/ui/icon-button'
import { Slider } from '@/components/ui/slider'
import { useReaderService } from '@/services/reader.service'

export function FontSizeControl({ onPreview }: { onPreview: (size: number | null) => void }) {
  const size = useReaderService(state => state.settings.fontSize)
  const setSetting = useReaderService(state => state.setSetting)
  return (
    <div className="flex items-center gap-3" role="group" aria-label="正文字号">
      <IconButton label="减小字号" icon={<Minus />} disabled={size <= 14} onClick={() => setSetting('fontSize', size - 1)} />
      <Slider className="min-w-0 flex-1" value={size} label="字号" min={14} max={28} step={1}
        onPreview={onPreview} onValueChange={value => setSetting('fontSize', value)} />
      <IconButton label="增大字号" icon={<Plus />} disabled={size >= 28} onClick={() => setSetting('fontSize', size + 1)} />
    </div>
  )
}
