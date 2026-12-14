import { useEffect } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'

export default function Login() {
  const reset = useLocation().pathname === '/forgot-password'
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const me = useCurrentUser()
  const open = useUIStore(state => state.setAuthOpen)
  useEffect(() => {
    if (!me || reset) { open(true); return () => open(false) }
    const book = params.get('book')
    const chapter = params.get('chapter')
    const target = params.has('studio') ? '/creator' : chapter ? `/read/${encodeURIComponent(chapter)}` : book ? `/book/${encodeURIComponent(book)}` : '/shelf'
    void navigate(target, { replace: true })
  }, [me, params, navigate, open, reset])
  const title = reset ? '找回密码' : '登录 / 注册'
  return <section className="mx-auto max-w-lg space-y-6 py-20 text-center">
    <title>{`${title} · 海风团`}</title><h1 className="text-2xl font-bold">一本书，就是一次重逢</h1>
    <Button onClick={() => open(true)}>{title}</Button>
    <Link className="block text-sm text-primary" to="/support">账号申诉与帮助</Link>
  </section>
}
