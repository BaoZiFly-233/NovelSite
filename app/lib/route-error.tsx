import { isRouteErrorResponse, useLocation, useRouteError } from 'react-router'

export function RouteErrorBoundary() {
  const error = useRouteError()
  const location = useLocation()
  const missing = isRouteErrorResponse(error) && error.status === 404
  return (
    <section className="mx-auto flex min-h-80 max-w-md flex-col items-center justify-center gap-4 px-6 py-12 text-center" role="alert">
      <h1 className="text-2xl font-semibold">{missing ? '内容不存在' : '服务暂时不可用'}</h1>
      <p className="text-sm text-muted-foreground">{missing ? '请求的内容不存在或尚未公开。' : '页面暂时无法加载，请稍后重试。'}</p>
      <a className="text-sm font-medium text-primary underline underline-offset-4" href={missing ? '/' : `${location.pathname}${location.search}`}>
        {missing ? '回到首页' : '重新加载'}
      </a>
    </section>
  )
}
