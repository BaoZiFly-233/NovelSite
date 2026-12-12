import { RouteLink as Link } from '@/lib/RouteLink'

import { Button } from '@/components/ui/button'

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-28 text-center">
      <span className="flex size-12 items-center justify-center rounded-lg border border-dashed border-border text-lg font-semibold text-muted-foreground">404</span>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">这一页不在据点里</h1>
      <p className="mt-2 text-sm text-muted-foreground">你要找的页面不存在，或者已经被移到别处。</p>
      <div className="mt-6 flex gap-3">
        <Button asChild>
          <Link to="/">回到首页</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/browse">去书库</Link>
        </Button>
      </div>
    </div>
  )
}
