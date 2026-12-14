import { Megaphone } from 'lucide-react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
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
    <Accordion type="single" collapsible className="breeze-paper !py-1">
      <AccordionItem value="news">
        <AccordionTrigger className="items-center gap-3">
          <Megaphone className="size-4 shrink-0 text-primary" />
          <span className="shrink-0">站内消息</span>
          <span className="truncate font-normal text-muted-foreground">{announcements[0]?.text ?? promotions[0]?.title}</span>
        </AccordionTrigger>
        <AccordionContent className="grid gap-3 py-3 sm:grid-cols-2">
          {announcements.map(item => <div key={item.id} className="[overflow-wrap:anywhere]">
            <span className="mr-2 text-primary">{item.tag || '公告'}</span>
            {item.href?.startsWith('/') && !item.href.startsWith('//') ? <Link to={item.href}>{item.text}</Link> : item.text}
          </div>)}
          {promotions.map(item => <Link key={item.id} to={item.href} data-promo-id={item.id}>{item.title} · {item.cta}</Link>)}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
