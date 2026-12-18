import { Compass, Home, Library, MessagesSquare, PenLine, Search, Settings } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useMatch } from 'react-router'
import { Button } from '@/components/ui/button'
import { NAV } from '@/config/site'
import { Logo } from '@/components/common/Logo'
import { toast } from 'sonner'
import { RouteNavLink } from '@/lib/RouteLink'
import { SelectionLine } from '@/motion/SelectionLine'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'
import { preloadOnIntent } from '@/lib/preload'
import { loadAuth, loadSearch, loadSettingsDialog } from './panel-loaders'

const MemberActions = lazy(() => import('./MemberActions'))

const icons: Record<string, typeof Home> = {
  '/': Home, '/browse': Compass, '/circle': MessagesSquare, '/shelf': Library, '/creator': PenLine,
}

function SettingsLauncher() {
  const standalone = useMatch('/settings')
  const trigger = useRef<HTMLButtonElement>(null)
  const tab = useUIStore(state => state.settingsTab)
  const select = useUIStore(state => state.setSettingsTab)
  const [Panel, setPanel] = useState<Awaited<ReturnType<typeof loadSettingsDialog>>['default']>()
  const pending = !standalone && !!tab && !Panel
  useEffect(() => {
    if (!pending) return
    let cancelled = false
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', dismiss)
    void loadSettingsDialog().then(module => {
      if (!cancelled) setPanel(() => module.default)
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
  return <>
    <Button ref={trigger} variant="ghost" size="icon-lg" aria-label="设置" title="设置" className="breeze-tool breeze-gear"
      aria-busy={pending} aria-haspopup={standalone ? undefined : 'dialog'} aria-expanded={standalone ? undefined : !!tab}
      {...preloadOnIntent(loadSettingsDialog)} onClick={() => select(pending ? null : 'appearance')}>
      <Settings className="size-5" />
    </Button>
    {!standalone && Panel && <Panel trigger={trigger} />}
  </>
}

export function Navbar() {
  const user = useCurrentUser()
  const { key } = useLocation()
  const selectSettings = useUIStore(state => state.setSettingsTab)
  useEffect(() => () => {
    if (useUIStore.getState().settingsTab) selectSettings(null)
  }, [key, selectSettings])
  const search = useUIStore(state => state.setCommandOpen)
  const login = useUIStore(state => state.setAuthOpen)
  return (
    <header className="breeze-header breeze-m3" data-site-header>
      <div className="breeze-width flex h-full items-center">
        <Logo header tagline={false} />
        <nav aria-label="主导航" data-site-tabs="">
          {NAV.map(item => {
            const Icon = icons[item.href] ?? Compass
            return <RouteNavLink key={item.href} to={item.href} end={item.href === '/'}>
              <Icon size={18} aria-hidden /><span data-line-label="">{item.label}</span>
            </RouteNavLink>
          })}
          <SelectionLine />
        </nav>
        <div className="breeze-actions ml-auto flex items-center gap-1 sm:gap-2" role="group" aria-label="快捷操作">
          <Button variant="ghost" className="breeze-search" title="搜索作品、作者" aria-label="搜索" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" {...preloadOnIntent(loadSearch)} onClick={() => search(true)}>
            <Search size={18} /><span>搜索作品、作者</span>
          </Button>
          <SettingsLauncher />
          {user ? <Suspense fallback={<span aria-label="加载账号操作" role="status" data-loading-placeholder="" className="h-10 w-[84px] rounded-full bg-muted" />}>
            <MemberActions key={user.id} />
          </Suspense> :
            <Button className="breeze-login" {...preloadOnIntent(loadAuth)} onClick={() => login(true)}>登录</Button>}
        </div>
      </div>
    </header>
  )
}
