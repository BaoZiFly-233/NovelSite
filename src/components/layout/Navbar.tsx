import { Bell, Compass, Home, Library, MessagesSquare, PenLine, Search, Settings } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useLocation, useMatch } from 'react-router'
import { Button } from '@/components/ui/button'
import { NAV } from '@/config/site'
import { Logo } from '@/components/common/Logo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { RouteNavLink } from '@/lib/RouteLink'
import { useNotificationService } from '@/services/notification.service'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { cn } from '@/lib/utils'

const loadSettingsDialog = () => import('./SettingsDialog')
const NotificationBell = lazy(() => import('./NotificationBell').then(module => ({ default: module.NotificationBell })))
const UserMenu = lazy(() => import('./UserMenu').then(module => ({ default: module.UserMenu })))
const SettingsDialog = lazy(loadSettingsDialog)

const icons: Record<string, typeof Home> = {
  '/': Home, '/browse': Compass, '/circle': MessagesSquare, '/shelf': Library, '/creator': PenLine,
}

function NotificationTrigger({ open, onClick }: { open: boolean; onClick: () => void }) {
  const unread = useNotificationService((s) => s.unread)
  const ping = useNotificationService((s) => s.ping)
  return (
    <Button variant="ghost" size="icon-lg" title="通知" className="breeze-tool breeze-bell relative"
      aria-label={`通知${unread ? `，${unread} 条未读` : ''}`} aria-expanded={open} onClick={onClick}>
      <Bell key={ping} className={cn('size-5 origin-top', ping > 0 && 'bell-arrival')} />
      {unread > 0 && (
        <span className="absolute top-0 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground ring-2 ring-background">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Button>
  )
}

export function Navbar() {
  const user = useCurrentUser()
  const { key } = useLocation()
  const standalone = useMatch('/settings')
  const [panel, setPanel] = useState<'account' | 'notifications' | null>(null)
  const [loaded, setLoaded] = useState<{ notifications: boolean; account: boolean; settings: boolean }>({ notifications: false, account: false, settings: false })
  const overlay = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const settingsTab = useUIStore(state => state.settingsTab)
  const selectSettings = useUIStore(state => state.setSettingsTab)
  useEffect(() => { setPanel(null) }, [key, user?.id, overlay])
  useEffect(() => { if (settingsTab !== null) setLoaded(current => current.settings ? current : { ...current, settings: true }) }, [settingsTab])
  useEffect(() => () => {
    if (useUIStore.getState().settingsTab) selectSettings(null)
  }, [key, selectSettings])
  function changePanel(name: 'account' | 'notifications', open: boolean) {
    setPanel(previous => open ? name : previous === name ? null : previous)
  }
  const search = useUIStore(state => state.setCommandOpen)
  const login = useUIStore(state => state.setAuthOpen)
  const loadPanel = (name: 'notifications' | 'account', open: boolean) => {
    if (open) setLoaded(current => current[name] ? current : { ...current, [name]: true })
    changePanel(name, open)
  }
  return (
    <header className="breeze-header breeze-m3" data-site-header>
      <div className="breeze-width flex h-full items-center">
        <Logo header tagline={false} />
        <nav aria-label="主导航">
          {NAV.map(item => {
            const Icon = icons[item.href] ?? Compass
            return <RouteNavLink key={item.href} to={item.href} end={item.href === '/'}>
              <Icon size={18} aria-hidden />{item.label}
            </RouteNavLink>
          })}
        </nav>
        <div className="breeze-actions ml-auto flex items-center gap-1 sm:gap-2" role="group" aria-label="快捷操作">
          <Button variant="ghost" className="breeze-search" title="搜索作品、作者" aria-label="搜索" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" onClick={() => search(true)}>
            <Search size={18} /><span>搜索作品、作者</span>
          </Button>
          {loaded.settings ? <Suspense fallback={<Button variant="ghost" size="icon-lg" aria-label="设置" title="设置" className="breeze-tool breeze-gear"><Settings className="size-5" /></Button>}><SettingsDialog /></Suspense> :
            <Button variant="ghost" size="icon-lg" aria-label="设置" title="设置" className="breeze-tool breeze-gear"
              onClick={() => {
                if (standalone) return selectSettings('appearance')
                setLoaded(current => ({ ...current, settings: true }))
                selectSettings('appearance')
              }}><Settings className="size-5" /></Button>}
          {user ? <>
            {loaded.notifications ? <Suspense fallback={<NotificationTrigger open={panel === 'notifications'} onClick={() => {}} />}><NotificationBell open={panel === 'notifications'} onOpenChange={open => changePanel('notifications', open)} /></Suspense> :
              <NotificationTrigger open={panel === 'notifications'} onClick={() => loadPanel('notifications', true)} />}
            {loaded.account ? <Suspense fallback={<button type="button" className="breeze-tool breeze-account" aria-label="账号菜单" title="账号菜单"><UserAvatar user={user} size="sm" /></button>}><UserMenu open={panel === 'account'} onOpenChange={open => changePanel('account', open)} /></Suspense> :
              <button type="button" className="breeze-tool breeze-account" aria-label="账号菜单" title="账号菜单" aria-expanded={panel === 'account'}
                onClick={() => loadPanel('account', true)}><UserAvatar user={user} size="sm" /></button>}
          </> :
            <Button className="breeze-login" onClick={() => login(true)}>登录</Button>}
        </div>
      </div>
    </header>
  )
}
