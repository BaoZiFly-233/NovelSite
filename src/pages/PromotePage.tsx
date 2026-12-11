import { Code2, Heart, Paintbrush, ScrollText, ShieldCheck, Sparkles } from 'lucide-react'
import { toast } from 'sonner'

import { PromoBanner } from '@/components/common/Promo'
import { PromoApplyForm } from '@/components/promo/PromoApplyForm'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CREDITS, PROMOS, PROMO_SLOTS } from '@/data/promo'
import { useUIStore } from '@/services/ui.service'
import { useCurrentUser } from '@/services/user.service'

const ROLES = [
  {
    icon: ScrollText,
    name: '校对志愿者',
    desc: '帮作者捉虫：错别字、标点、段落格式。',
    need: '细心，每天能抽出半小时。',
  },
  {
    icon: Paintbrush,
    name: '美工志愿者',
    desc: '为活动与专题做插画、封面纹样、推广海报。',
    need: '会手绘 / 板绘 / 平面设计。',
  },
  {
    icon: Code2,
    name: '前端志愿者',
    desc: '一起维护网站前端：组件、动效、无障碍。',
    need: '熟悉 React / TypeScript。',
  },
  {
    icon: Sparkles,
    name: '编辑志愿者',
    desc: '发掘新书、写推荐语、审核推广位申请。',
    need: '读得够多，愿意认真写推荐。',
  },
]

const RULES = [
  '据点是非盈利的民间站点：不接广告，不设付费章节，不向作者与读者收取任何费用。',
  '所有推广位只用于站内作品、活动与共建招募，由编辑志愿者人工审核。',
  '请尊重每一位作者与读者：不催更、不引战、不刷评、不搬运。',
  '发现错别字欢迎 @ 校对组；发现侵权内容请站内信联系，我们会第一时间处理。',
  '等级与经验只是社区玩法，不与任何现实权益挂钩。',
]

export default function PromotePage() {
  const me = useCurrentUser()
  const setAuthOpen = useUIStore((s) => s.setAuthOpen)

  const join = (role: string) => {
    if (!me) {
      setAuthOpen(true)
      return
    }
    toast.success(`已提交「${role}」报名`, { description: '据点小助手会在站内信联系你（演示）' })
  }

  return (
    <div className="mx-auto max-w-[1280px] px-4 pt-6 sm:px-6">
      <header className="mb-6">
        <h1 className="text-2xl font-bold sm:text-3xl">站内推广</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          据点不盈利，所以推广位不卖钱——它们全部用于站内作品、活动与共建招募。让好故事被看见，是这里唯一的「推广」。
        </p>
      </header>

      <PromoBanner promo={PROMOS[2]!} />

      {/* 推广位一览 */}
      <section id="slots" className="mt-10 scroll-mt-20">
        <h2 className="text-xl font-bold">推广位一览</h2>
        <p className="mt-1 text-sm text-muted-foreground">所有位置免费申请，编辑志愿者根据内容质量与排期安排</p>
        <div className="mt-4 overflow-hidden rounded-lg border border-border/70 bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>位置</TableHead>
                <TableHead>所在页面</TableHead>
                <TableHead>单次时长</TableHead>
                <TableHead>名额</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {PROMO_SLOTS.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="text-muted-foreground">{s.position}</TableCell>
                  <TableCell className="text-muted-foreground">{s.duration}</TableCell>
                  <TableCell className="text-muted-foreground">{s.quota}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      {/* 申请 */}
      <section id="apply" className="mt-12 scroll-mt-20">
        <h2 className="text-xl font-bold">申请推广位</h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">作品、活动、书单、招募都可以申请</p>
        <PromoApplyForm />
      </section>

      {/* 志愿者 */}
      <section id="volunteer" className="mt-12 scroll-mt-20">
        <h2 className="text-xl font-bold">志愿者招募</h2>
        <p className="mt-1 text-sm text-muted-foreground">没有工资，有署名，有一群愿意为故事鼓掌的人</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ROLES.map((r) => (
            <div key={r.name} className="flex flex-col rounded-lg border border-border/70 bg-card p-5">
              <span className="flex size-9 items-center justify-center rounded-md bg-primary/10 text-primary">
                <r.icon className="size-4" />
              </span>
              <h3 className="mt-3 text-base font-bold">{r.name}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{r.desc}</p>
              <p className="mt-2 text-[11px] text-muted-foreground">要求：{r.need}</p>
              <Button variant="outline" size="sm" className="mt-auto pt-0" onClick={() => join(r.name)}>
                我要报名
              </Button>
            </div>
          ))}
        </div>
      </section>

      {/* 共建者 */}
      <section id="credits" className="mt-12 scroll-mt-20">
        <h2 className="text-xl font-bold">共建者名单</h2>
        <p className="mt-1 text-sm text-muted-foreground">每一分贡献都会被记住</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CREDITS.map((c) => (
            <div key={c.name} className="flex items-center gap-3 rounded-lg border border-border/70 bg-card p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Heart className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{c.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {c.role} · {c.note}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 公约 */}
      <section id="rules" className="mt-12 scroll-mt-20">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <ShieldCheck className="size-5 text-primary" />
          社区公约
        </h2>
        <ul className="mt-4 space-y-2.5 rounded-lg border border-border/70 bg-card p-5">
          {RULES.map((r) => (
            <li key={r} className="flex gap-2.5 text-sm leading-relaxed text-foreground/85">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
              {r}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
