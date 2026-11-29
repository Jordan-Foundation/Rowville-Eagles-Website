'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  ['/management/finance', 'Overview'],
  ['/management/finance/income', 'Income'],
  ['/management/finance/coaches', 'Coach hours & pay'],
  ['/management/finance/expenses', 'Expenses'],
  ['/management/finance/projections', 'Projections'],
  ['/management/finance/plans', 'Payment plans'],
  ['/management/finance/settings', 'Settings'],
] as const

/** Admins see the finance tabs; directors also see Scholarships (a director who isn't an admin sees only that). */
export function FinanceTabs({ admin = true, director = false }: { admin?: boolean; director?: boolean }) {
  const path = usePathname()
  const tabs: (readonly [string, string])[] = [...(admin ? TABS : []), ...(director ? ([['/management/finance/scholarships', 'Scholarships']] as const) : [])]
  return (
    <nav aria-label="Finance" className="flex flex-wrap gap-2">
      {tabs.map(([href, label]) => {
        const on = href === '/management/finance' ? path === href : path.startsWith(href)
        return <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={`min-h-10 border px-3 py-2 text-sm ${on ? 'border-white bg-white text-black' : 'border-line text-muted hover:text-ink'}`}>{label}</Link>
      })}
    </nav>
  )
}
