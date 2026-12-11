import { Heart } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Logo } from '@/components/common/Logo'
import { SITE } from '@/config/site'

const COLUMNS = [
  {
    title: '站内导航',
    links: [
      { label: '作品展览', href: '/browse' },
      { label: '排行榜', href: '/ranking' },
      { label: '社区动态', href: '/community' },
      { label: '我的书架', href: '/shelf' },
    ],
  },
  {
    title: '共建',
    links: [
      { label: '站内推广位', href: '/promote#apply' },
      { label: '志愿者招募', href: '/promote#volunteer' },
      { label: '共建者名单', href: '/promote#credits' },
      { label: '等级中心', href: '/level' },
    ],
  },
  {
    title: '关于',
    links: [
      { label: '社区公约', href: '/promote#rules' },
      { label: '创作中心', href: '/creator' },
      { label: '通知中心', href: '/notifications' },
      { label: '设置', href: '/settings' },
    ],
  },
]

const CURRENT_YEAR = new Date().getFullYear()

export function Footer() {
  return (
    <footer className="mt-12 border-t border-border">
      <div className="mx-auto grid gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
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
                  <Link to={l.href} className="text-xs text-muted-foreground transition-colors hover:text-foreground">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-1 px-4 py-4 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © {SITE.since}–{CURRENT_YEAR} {SITE.name} · 非盈利民间团体站点 · 作品版权归原作者所有
          </p>
          <p>演示站点：书名、作者与正文均为虚构内容</p>
        </div>
      </div>
    </footer>
  )
}
