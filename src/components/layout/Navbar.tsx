import { Compass, Home, Library, MessagesSquare, PenLine, Search, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useMatch } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { NAV } from '@/config/site'
import { Logo } from '@/components/common/Logo'
import { RouteNavLink } from '@/lib/RouteLink'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { NotificationBell } from './NotificationBell'
import { UserMenu } from './UserMenu'

const loadSettings = () => import('@/pages/SettingsPage')
const prepareSettings = () => { void loadSettings().catch(() => {}) }
const icons: Record<string, typeof Home> = {
  '/': Home, '/browse': Compass, '/circle': MessagesSquare, '/shelf': Library, '/creator': PenLine,
}

function SettingsDialog() {
  const tab = useUIStore(state => state.settingsTab)
  const select = useUIStore(state => state.setSettingsTab)
  const { key } = useLocation()
  const standalone = useMatch('/settings')
  const [SettingsPage, setSettingsPage] = useState<Awaited<ReturnType<typeof loadSettings>>['default']>()
  const pending = !standalone && tab !== null && !SettingsPage
  useEffect(() => {
    if (!pending) return
    let cancelled = false
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', dismiss)
    void loadSettings().then(module => {
      if (!cancelled) setSettingsPage(() => module.default)
    }).catch(() => {
      if (cancelled) return
      select(null)
      toast.error('设置加载失败，请刷新页面后重试')
    })
    return () => {
      cancelled = true
      window.removeEventListener('keydown', dismiss)
    }
  }, [pending, select])
  useEffect(() => () => {
    if (useUIStore.getState().settingsTab) select(null)
  }, [key, select])
  const trigger = <Button variant="ghost" size="icon-lg" aria-label="设置" title="设置" className="breeze-tool breeze-gear"
    aria-busy={pending} onPointerEnter={prepareSettings} onFocus={prepareSettings}
    onClick={standalone ? () => select('appearance') : undefined}><Settings className="size-5" /></Button>
  if (standalone) return trigger
  return (
    <Dialog open={tab !== null && !!SettingsPage} onOpenChange={(open, details) => {
      if (!open && (details.reason === 'outside-press' || details.reason === 'escape-key') && document.querySelector('[data-panel-select]:not([hidden])')) {
        details.cancel()
        return
      }
      select(open && !pending ? 'appearance' : null)
    }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent bottomStickOnMobile className="flex h-[min(88dvh,680px)] flex-col gap-0 overflow-hidden rounded-3xl p-0 max-sm:rounded-t-3xl sm:max-w-[880px]" closeProps={{ 'aria-label': '关闭设置' }}>
        <DialogTitle className="sr-only">设置</DialogTitle>
        <DialogDescription className="sr-only">调整外观、动效和阅读偏好</DialogDescription>
        <div className="min-h-0 flex-1">
          {SettingsPage && <SettingsPage initialTab={tab ?? 'appearance'} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function Navbar() {
  const user = useCurrentUser()
  const { key } = useLocation()
  const [panel, setPanel] = useState<'account' | 'notifications' | null>(null)
  const overlay = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  useEffect(() => { setPanel(null) }, [key, user?.id, overlay])
  function changePanel(name: 'account' | 'notifications', open: boolean) {
    setPanel(previous => open ? name : previous === name ? null : previous)
  }
  const search = useUIStore(state => state.setCommandOpen)
  const login = useUIStore(state => state.setAuthOpen)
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
          <SettingsDialog />
          {user ? <>
            <NotificationBell open={panel === 'notifications'} onOpenChange={open => changePanel('notifications', open)} />
            <UserMenu open={panel === 'account'} onOpenChange={open => changePanel('account', open)} />
          </> :
            <Button className="breeze-login" onClick={() => login(true)}>登录</Button>}
        </div>
      </div>
    </header>
  )
}
