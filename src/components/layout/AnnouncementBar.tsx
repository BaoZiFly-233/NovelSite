import { ChevronDown, Megaphone } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useContentSnapshot } from '@/lib/content-context'
import { RouteLink as Link } from '@/lib/RouteLink'

export function AnnouncementBar() {
  const snapshot = useContentSnapshot()
  const occupied = new Set(snapshot?.hero?.map(slide => slide.href))
  const promotions = snapshot?.promos?.filter(promo => {
    if (occupied.has(promo.href)) return false
    occupied.add(promo.href)
    return true
  }) ?? []
  const announcements = snapshot?.announcements ?? []
  if (!promotions.length && !announcements.length) return null
  return (
    <Collapsible className="breeze-paper !py-1">
      <CollapsibleTrigger className="group flex min-h-10 w-full items-center gap-3 rounded-xl px-2 text-left text-sm font-medium">
        <Megaphone className="size-4 shrink-0 text-primary" />
        <span className="shrink-0">站内消息</span>
        <span className="truncate font-normal text-muted-foreground">{announcements[0]?.text ?? promotions[0]?.title}</span>
        <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-aria-expanded:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="announcement-list">
        <div className="grid gap-3 py-3 text-sm sm:grid-cols-2">
          {announcements.map(item => <div key={item.id} className="[overflow-wrap:anywhere]">
            <span className="mr-2 text-primary">{item.tag || '公告'}</span>
            {item.href?.startsWith('/') && !item.href.startsWith('//') ? <Link to={item.href}>{item.text}</Link> : item.text}
          </div>)}
          {promotions.map(item => <Link key={item.id} to={item.href} data-promo-id={item.id}>{item.title} · {item.cta}</Link>)}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
