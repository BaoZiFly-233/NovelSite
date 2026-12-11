import { Compass, Home, Library, Menu, Search, Users } from 'lucide-react'
import { Link, NavLink, useLocation } from 'react-router-dom'

import { LevelBadge } from '@/components/common/LevelBadge'
import { Logo } from '@/components/common/Logo'
import { PromoCard } from '@/components/common/Promo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { NAV, SITE } from '@/config/site'
import { PROMOS } from '@/data/promo'
import { cn } from '@/lib/utils'
import { levelProgress } from '@/services/level.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { LevelChip, NotificationBell } from './NotificationBell'
import { ThemeSwitcher } from './ThemeSwitcher'
import { UserMenu } from './UserMenu'

const MOBILE_TABS = [
  { label: '首页', href: '/', icon: Home },
  { label: '展览', href: '/browse', icon: Compass },
  { label: '书架', href: '/shelf', icon: Library },
  { label: '社区', href: '/community', icon: Users },
]

export function Navbar() {
  const location = useLocation()
  const user = useCurrentUser()
  const setCommandOpen = useUIStore((s) => s.setCommandOpen)
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-13 max-w-[1280px] items-center gap-1 px-3 sm:px-6">
        <MobileNav />
        <Logo />

        <nav className="ml-3 hidden items-center gap-0.5 md:flex">
          {NAV.map((item) => {
            const active = item.href === '/' ? location.pathname === '/' : location.pathname.startsWith(item.href)
            return (
              <NavLink
                key={item.href}
                to={item.href}
                className={cn(
                  'rounded-md px-2.5 py-1.5 text-sm transition-colors',
                  active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                {item.label}
              </NavLink>
            )
          })}
        </nav>

        <div className="ml-auto flex items-center gap-0.5">
          <button
            onClick={() => setCommandOpen(true)}
            className="flex h-8 items-center gap-2 rounded-md border border-border bg-muted/40 px-2 text-xs text-muted-foreground transition-colors hover:bg-muted sm:w-44 sm:px-2.5"
            aria-label="搜索"
          >
            <Search className="size-3.5" />
            <span className="hidden flex-1 text-left sm:inline">搜索作品 / 作者</span>
            <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
          </button>

          {user && <LevelChip />}
          <NotificationBell />
          <ThemeSwitcher />
          {user ? (
            <UserMenu />
          ) : (
            <Button size="sm" className="ml-1" onClick={() => setAuthOpen(true)}>
              登录
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}

function MobileNav() {
  const user = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  const prog = levelProgress(user?.exp ?? 0)

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="打开菜单">
          <Menu className="size-4" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[290px] p-0">
        <SheetHeader className="border-b p-4">
          <SheetTitle className="text-left">
            <Logo />
          </SheetTitle>
        </SheetHeader>
        <div className="flex flex-col gap-4 overflow-y-auto p-4">
          {user ? (
            <Link to={`/u/${user.id}`} className="flex items-center gap-3 rounded-lg border border-border p-3">
              <UserAvatar user={user} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{user.name}</p>
                <div className="mt-1 flex items-center gap-1.5">
                  <LevelBadge level={prog.level.level} size="xs" />
                  <span className="text-[11px] text-muted-foreground">{prog.level.title}</span>
                </div>
              </div>
            </Link>
          ) : (
            <Button onClick={() => setAuthOpen(true)}>登录 / 注册</Button>
          )}

          <nav className="grid gap-0.5">
            {NAV.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                className={({ isActive }) =>
                  cn('rounded-md px-3 py-2 text-sm transition-colors', isActive ? 'bg-muted font-medium' : 'hover:bg-muted/60')
                }
              >
                {item.label}
              </NavLink>
            ))}
            <NavLink to="/shelf" className="rounded-md px-3 py-2 text-sm hover:bg-muted/60">
              我的书架
            </NavLink>
            <NavLink to="/level" className="rounded-md px-3 py-2 text-sm hover:bg-muted/60">
              等级中心
            </NavLink>
            <NavLink to="/promote" className="rounded-md px-3 py-2 text-sm hover:bg-muted/60">
              站内推广
            </NavLink>
            <NavLink to="/notifications" className="rounded-md px-3 py-2 text-sm hover:bg-muted/60">
              通知中心
            </NavLink>
            <NavLink to="/settings" className="rounded-md px-3 py-2 text-sm hover:bg-muted/60">
              设置
            </NavLink>
          </nav>

          <PromoCard promo={PROMOS[1]!} />
          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">{SITE.desc}</p>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** 移动端底部导航 */
export function MobileTabBar() {
  const user = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md md:hidden">
      <div className="grid h-14 grid-cols-5">
        {MOBILE_TABS.map((t) => (
          <NavLink
            key={t.href}
            to={t.href}
            end={t.href === '/'}
            className={({ isActive }) =>
              cn('flex flex-col items-center justify-center gap-0.5 text-[11px]', isActive ? 'text-primary' : 'text-muted-foreground')
            }
          >
            <t.icon className="size-4" />
            {t.label}
          </NavLink>
        ))}
        {user ? (
          <NavLink
            to={`/u/${user.id}`}
            className={({ isActive }) => cn('flex flex-col items-center justify-center gap-0.5 text-[11px]', isActive ? 'text-primary' : 'text-muted-foreground')}
          >
            <UserAvatar user={user} size="xs" />
            我的
          </NavLink>
        ) : (
          <button onClick={() => setAuthOpen(true)} className="flex flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground">
            <UserAvatar size="xs" />
            登录
          </button>
        )}
      </div>
    </nav>
  )
}
