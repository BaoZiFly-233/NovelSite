import type { ReactNode } from 'react'
import { Bell, BookMarked, BookOpenCheck, Feather, LifeBuoy, Megaphone, MessagesSquare, Search, Trophy } from 'lucide-react'

const symbols = { books: BookMarked, standards: BookOpenCheck, creator: Feather, support: LifeBuoy, announcements: Megaphone, circle: MessagesSquare, ranking: Trophy, search: Search, notifications: Bell }

interface PageHeadingProps {
  title: string
  description: ReactNode
  artwork: keyof typeof symbols
  children?: ReactNode
}

export function PageHeading({ title, description, artwork, children }: PageHeadingProps) {
  const SymbolIcon = symbols[artwork]
  return <header className="page-heading">
    <span className="page-symbol" aria-hidden><SymbolIcon strokeWidth={1.8} /></span>
    <h1>{title}</h1>
    <p>{description}</p>
    {children && <div className="page-heading-actions">{children}</div>}
  </header>
}
