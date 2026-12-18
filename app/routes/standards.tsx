import { RouteLink as Link } from '@/lib/RouteLink'
import { PageHeading } from '@/components/common/PageHeading'
import { Button } from '@/components/ui/button'
import { useLoaderData, useSearchParams, type LoaderFunctionArgs } from 'react-router'
import type { StandardEdition } from '../../shared/contracts/curation'
import { apiGet, withApiRequest } from '../lib/api.server'
export { RouteErrorBoundary as ErrorBoundary } from '../lib/route-error'

export function loader({ request }: LoaderFunctionArgs) {
  return withApiRequest(request, () => apiGet<StandardEdition[]>('/api/v1/standards'))
}

export default function Standards() {
  const editions = useLoaderData<typeof loader>()
  const [params, setParams] = useSearchParams()
  const current = editions.find(item => item.version === params.get('version')) ?? editions[0]!
  return <article className="mx-auto max-w-5xl space-y-6 px-4 pt-6 sm:px-6">
    <title>海风团作品公约</title>
    <PageHeading title="海风团作品公约" artwork="standards" description={`收录公约 · ${current.version}${current === editions[0] ? '' : ' · 历史版本'}`} />
    {editions.length > 1 && <label className="flex items-center gap-3 text-sm">公约版本
      <select className="rounded-xl border bg-background px-3 py-2" value={current.version} onChange={event => setParams({ version: event.target.value })}>
        {editions.map((item, index) => <option value={item.version} key={item.version}>{item.version} · {index === 0 ? '现行' : '历史'} {item.publishedAt.slice(0,10)}</option>)}
      </select></label>}
    <ol className="list-decimal space-y-3 pl-8 leading-8 marker:font-semibold marker:text-primary">
      {current.content.split('\n').filter(Boolean).map((line, index) => <li className="break-words" key={index}>{line}</li>)}
    </ol>
    <nav className="flex flex-wrap gap-3 border-t pt-5"><Button asChild><Link to="/creator">申请创作或提交作品</Link></Button><Button asChild variant="outline"><Link to="/browse?filters=1">按喜好找书</Link></Button></nav>
  </article>
}
