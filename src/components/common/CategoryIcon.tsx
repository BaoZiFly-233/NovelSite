import {
  BookOpen,
  Building2,
  Cloud,
  Gamepad2,
  Heart,
  Infinity as InfinityIcon,
  Rocket,
  ScrollText,
  Search,
  Smile,
  Sparkles,
  WandSparkles,
} from 'lucide-react'

const MAP: Record<string, typeof Sparkles> = {
  Sparkles,
  Cloud,
  WandSparkles,
  Rocket,
  Search,
  Heart,
  ScrollText,
  Building2,
  Smile,
  BookOpen,
  Gamepad2,
  Infinity: InfinityIcon,
}

/** 分类图标：按 config/site.ts 里 CATEGORIES 的 icon 名称渲染 */
export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = MAP[name] ?? Sparkles
  return <Icon className={className} />
}
