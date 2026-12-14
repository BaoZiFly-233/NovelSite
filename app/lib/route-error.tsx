import { isRouteErrorResponse, useLocation, useRouteError } from 'react-router'
import NotFoundPage from '@/pages/NotFoundPage'

export function RouteErrorBoundary() {
  const error = useRouteError()
  const location = useLocation()
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage content />
  return (
    <section className="mx-auto flex min-h-80 max-w-md flex-col items-center justify-center gap-4 px-6 py-12 text-center" role="alert">
      <h1 className="text-2xl font-semibold">服务暂时不可用</h1>
      <p className="text-sm text-muted-foreground">页面暂时无法加载，请稍后重试。</p>
      <a className="text-sm font-medium text-primary underline underline-offset-4" href={`${location.pathname}${location.search}`}>
        重新加载
      </a>
    </section>
  )
}
