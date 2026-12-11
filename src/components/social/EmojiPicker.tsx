import { Smile } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

const EMOJIS = ['😂', '😭', '👍', '🔥', '❤️', '🎉', '🤔', '😱', '🥺', '✨', '🙏', '💯', '🤣', '😅', '🫡', '🍵', '📖', '✍️', '🌙', '⛰️', '🎐', '🕯️', '🪶', '💡']

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" type="button" className="text-muted-foreground" aria-label="插入表情">
          <Smile className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <div className="grid grid-cols-8 gap-0.5">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => onPick(e)}
              className="rounded p-1 text-lg leading-none transition-colors hover:bg-muted"
            >
              {e}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
