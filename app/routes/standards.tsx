import { RouteLink as Link } from '@/lib/RouteLink'
import { PageHeading } from '@/components/common/PageHeading'
import { Button } from '@/components/ui/button'

export default function Standards() {
  return <article className="mx-auto max-w-5xl space-y-6 px-4 pt-6 sm:px-6">
    <title>海风团作品公约</title>
    <PageHeading title="海风团作品公约" artwork="standards" description="收录公约 · V1.3" />
    <ol className="list-decimal space-y-3 pl-8 leading-8 marker:font-semibold marker:text-primary">
      <li>符合海风团文创基本准则。</li>
      <li>符合有男不玩ML吧理念。</li>
      <li>爱国，爱党，文明写文。</li>
    </ol>
    <nav className="flex flex-wrap gap-3 border-t pt-5"><Button asChild><Link to="/creator">申请创作或提交作品</Link></Button><Button asChild variant="outline"><Link to="/browse?filters=1">按喜好找书</Link></Button></nav>
  </article>
}
