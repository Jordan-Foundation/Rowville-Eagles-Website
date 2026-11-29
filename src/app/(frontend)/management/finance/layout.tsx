import { redirect } from 'next/navigation'
import { isFinanceUser } from '@/finance/access'
import { isDirectorUser } from '@/finance/assist/collections'
import { currentUser } from '@/lib/auth'
import { FinanceTabs } from './FinanceTabs'

/** Finance (admins only): Overview · Income · Coach hours & pay · Expenses · Projections · Payment plans · Settings — plus Scholarships for directors. */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser()
  if (!user) redirect('/login?next=/management/finance')
  const admin = isFinanceUser(user)
  const director = isDirectorUser(user)
  if (!admin && !director) redirect('/no-access?area=finance')
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-4xl font-semibold uppercase tracking-tight sm:text-5xl">Finance</h1>
        <p className="mt-2 text-sm text-muted">{admin ? 'Admins only.' : 'Directors only.'} AUD · Melbourne time.</p>
      </div>
      <FinanceTabs admin={admin} director={director} />
      {children}
    </div>
  )
}
