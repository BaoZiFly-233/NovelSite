import { ArrowUpRight, BadgeCheck, ChevronDown, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CharacterBallot, ReadingGuide } from '../../../shared/contracts/guide'
import { apiRequest, publicRequest } from '@/lib/api'
import { useCurrentUser } from '@/services/user.service'
import { useUIStore } from '@/services/ui.service'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Switch } from '@/components/ui/switch'
import { RouteLink as Link } from '@/lib/RouteLink'

interface GuideProps {
  bookId: string
  guide: ReadingGuide
  chapterIndex?: number
  comic: boolean
}

export function BookReadingGuide({ bookId, guide, chapterIndex = -1, comic }: GuideProps) {
  const [reveal, setReveal] = useState(false)
  const [open, setOpen] = useState(false)
  const [ballot, setBallot] = useState<CharacterBallot>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const loggedIn = !!useCurrentUser()
  const target = `books/${encodeURIComponent(bookId)}/character-vote`
  const visible = guide.cast.filter(person => person.chapterIndex <= chapterIndex)
  const hidden = guide.cast.length - visible.length
  const showVotes = open && (reveal || visible.length > 0)
  useEffect(() => {
    if (!showVotes || ballot || busy) return
    const controller = new AbortController()
    const request = loggedIn ? apiRequest<CharacterBallot>(target, 'GET', undefined, controller.signal)
      : publicRequest<CharacterBallot>(target, 'GET', controller.signal)
    void request.then(result => {
      if (!controller.signal.aborted) { setBallot(result); setError('') }
    }).catch(() => { if (!controller.signal.aborted) setError('暂时无法获取票数') })
    return () => controller.abort()
  }, [target, loggedIn, showVotes, ballot, busy, reload])

  async function vote(characterId: string) {
    if (!loggedIn) return useUIStore.getState().setAuthOpen(true)
    if (!ballot || busy) return
    setBusy(true)
    try {
      const result = await apiRequest<CharacterBallot>(target, 'PUT', { characterId: ballot.selected === characterId ? null : characterId })
      setBallot(result)
      setError('')
    } catch {
      setBallot(undefined)
      setError('投票结果未确认，正在核对票数')
    } finally { setBusy(false) }
  }
  return (
    <section aria-label="阅读导引" className="mb-6 rounded-2xl border bg-card px-4 pt-4 sm:px-6 sm:pt-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">阅读导引</h2>
        <Link to="/standards" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
          <BadgeCheck className="size-4" />收录资料已核查 · 公约<ArrowUpRight className="size-3.5" />
        </Link>
      </header>
      <dl className="my-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
        <dt className="text-muted-foreground">作品类型</dt><dd>{guide.route} · {guide.source}</dd>
        {guide.pace && <><dt className="text-muted-foreground">感情节奏</dt><dd>{guide.pace}</dd></>}
        {guide.relations && <><dt className="text-muted-foreground">相处方式</dt><dd>{guide.relations}</dd></>}
      </dl>
      <Collapsible className="border-t" open={open} onOpenChange={next => { setOpen(next); if (!next) setReveal(false) }}>
        <CollapsibleTrigger className="group flex min-h-13 w-full items-center gap-2 py-3 text-left text-sm font-medium">
          <UsersRound className="size-4 text-primary" />女主人物图鉴
          <span className="ml-auto text-xs font-normal text-muted-foreground">含人数与登场信息</span>
          <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="guide-cast overflow-hidden">
          <div className="space-y-3 pb-5 text-sm">
            <p>最终 {guide.count} 位 · 已公开 {guide.cast.length} 份档案</p>
            {hidden > 0 && <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-muted/60 p-3 text-xs">
              <span>显示阅读进度以后的 {hidden} 位人物（含剧透）</span>
              <Switch checked={reveal} onCheckedChange={setReveal} aria-label="显示阅读进度以后的人物" />
            </label>}
            {showVotes && <p className="text-xs text-muted-foreground">人物人气 · 每人每书一票，可以改投或撤回。</p>}
            {error && <p role="status">{error} <Button size="sm" variant="link" onClick={() => setReload(value => value + 1)}>刷新</Button></p>}
            <ul className="grid gap-2 sm:grid-cols-2">
              {(reveal ? guide.cast : visible).map(person => <li key={person.id} className="min-w-0 rounded-xl border p-3 [overflow-wrap:anywhere]">
                <h3 className="font-semibold">{person.name}</h3>
                <p className="my-1 text-muted-foreground">{person.traits}</p>
                <Link className="inline-flex items-center gap-1 py-1 text-xs text-primary hover:underline" to={`/read/${bookId}/${person.chapterId}`}>
                  初登场 · 第 {person.chapterIndex + 1} {comic ? '话' : '章'}<ArrowUpRight className="size-3.5" />
                </Link>
                <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2">
                  <span aria-live="polite" className="text-xs tabular-nums">{ballot ? `${ballot.votes[person.id] ?? 0} 票` : '加载票数中'}</span>
                  <Button variant={ballot?.selected === person.id ? 'secondary' : 'outline'} size="sm" disabled={busy || !ballot}
                    aria-pressed={ballot?.selected === person.id} onClick={() => vote(person.id)}>
                    {!loggedIn ? '登录投票' : ballot?.selected === person.id ? '撤回' : ballot?.selected ? '改投' : '投一票'}
                  </Button>
                </div>
              </li>)}
            </ul>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
