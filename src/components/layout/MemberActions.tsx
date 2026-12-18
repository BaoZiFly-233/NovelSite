import { useState } from 'react'
import { useLocation } from 'react-router'
import { useUIStore } from '@/services/ui.service'
import { NotificationBell } from './NotificationBell'
import { UserMenu } from './UserMenu'

type Panel = 'account' | 'notifications'

export default function MemberActions() {
  const { key } = useLocation()
  const overlay = useUIStore(state => state.commandOpen || state.authOpen || !!state.settingsTab)
  const [panel, setPanel] = useState<{ name: Panel; key: string }>()
  if (panel && (key !== panel.key || overlay)) setPanel(undefined)
  function change(name: Panel, open: boolean) {
    setPanel(previous => open ? { name, key } : previous?.name === name ? undefined : previous)
  }
  return <>
    <NotificationBell open={panel?.name === 'notifications'} onOpenChange={open => change('notifications', open)} />
    <UserMenu open={panel?.name === 'account'} onOpenChange={open => change('account', open)} />
  </>
}
