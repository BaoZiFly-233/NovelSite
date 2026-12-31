import { Heart } from 'lucide-react'
import { useLocation, useRouteLoaderData } from 'react-router'
import { RouteLink as Link } from '@/lib/RouteLink'

import { Logo } from '@/components/common/Logo'
import { SITE } from '@/config/site'
import { useUIStore } from '@/services/ui.service'

const COLUMNS = [
  {
    title: '站内导航',
    links: [
      { label: '分类书库', href: '/browse' },
      { label: '主题书单', href: '/community' },
      { label: '同好广场', href: '/circle' },
      { label: '排行榜', href: '/ranking' },
      { label: '我的书架', href: '/shelf' },
    ],
  },
  {
    title: '关于',
    links: [
      { label: '收录公约', href: '/standards' },
      { label: '帮助与反馈', href: '/support' },
      { label: '站内公告', href: '/announcements' },
      { label: '创作中心', href: '/creator' },
      { label: '通知中心', href: '/notifications' },
    ],
  },
]

export function Footer() {
  const { pathname } = useLocation()
  const year = useRouteLoaderData<{ siteYear: number }>('root')?.siteYear
  return (
    <footer className="breeze-width breeze-footer">
      <div className="grid grid-cols-2 gap-5 p-5 sm:p-7 md:grid-cols-[1.6fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <Logo />
          <p className="mt-3 max-w-xs text-xs leading-relaxed text-muted-foreground">{SITE.desc}</p>
          <p className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground">
            用爱发电
            <Heart className="size-3 fill-primary text-primary" />
            自 {SITE.since} 年起
          </p>
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title}>
            <h3 className="text-xs font-medium text-foreground">{col.title}</h3>
            <ul className="mt-3 space-y-2">
              {col.links.map((l) => (
                <li key={l.href + l.label}>
                  <Link to={l.href === '/support' && pathname !== '/support' ? `/support?from=${encodeURIComponent(pathname)}` : l.href} className="inline-block py-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
                    {l.label}
                  </Link>
                </li>
              ))}
              {col.title === '关于' && <li><button className="cursor-pointer py-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => useUIStore.getState().setSettingsTab('appearance')}>设置</button></li>}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-1 px-4 py-4 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © {SITE.since}{year && year > SITE.since ? `–${year}` : ''} {SITE.name} · 非盈利民间团体站点 · 作品版权归原作者所有
          </p>
          <nav aria-label="相关链接" className="flex flex-wrap gap-x-4 gap-y-2">
            <a href={SITE.tieba} target="_blank" rel="noopener noreferrer">前往贴吧 ↗</a>
          </nav>
        </div>
      </div>
    </footer>
  )
}
