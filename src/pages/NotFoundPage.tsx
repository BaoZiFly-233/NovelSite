import { Home, Library, Compass } from 'lucide-react'
import { RouteLink as Link } from '@/lib/RouteLink'

import { Button } from '@/components/ui/button'

export default function NotFoundPage({ content = false }: { content?: boolean }) {
  return (
    <div className="breeze-m3 mx-auto flex min-h-[60svh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center font-sans">
      <div className="flex items-center gap-2 text-7xl font-bold leading-none text-primary sm:text-8xl" aria-label="404">
        4<span className="grid size-16 place-items-center rounded-[42%_58%_48%_52%] bg-primary/15 sm:size-20"><Compass className="size-10 -rotate-12 sm:size-12" aria-hidden="true" /></span>4
      </div>
      <h1 className="mt-6 font-sans text-2xl font-bold sm:text-3xl">{content ? '暂时找不到这份内容' : '这一页，随海风飘远了'}</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-base">{content ? '内容可能已移除，或尚未公开。' : '链接可能已经失效，去书库找找想读的故事吧。'}</p>
      <div className="mt-7 flex gap-1">
        <Button asChild size="lg" className="rounded-full px-5">
          <Link to="/browse"><Library />去书库</Link>
        </Button>
        <Button asChild size="lg" variant="secondary" className="rounded-full bg-primary/10 px-5 text-primary hover:bg-primary/20">
          <Link to="/"><Home />回到首页</Link>
        </Button>
      </div>
    </div>
  )
}
