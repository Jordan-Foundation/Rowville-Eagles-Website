import Link from 'next/link'
import type { Metadata } from 'next'
import { requireManagement } from '@/lib/management'
import { createTournament } from '../actions'
import { TournamentFields } from '../Fields'
import { tournamentsPath } from '../paths'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'New tournament', robots: { index: false } }

export default async function NewTournamentPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireManagement(`${tournamentsPath}/new`)
  const sp = await searchParams
  return (
    <div className="max-w-3xl space-y-8 pb-12">
      <header>
        <p><Link href={tournamentsPath} className="text-sm text-muted underline">← Tournament teams</Link></p>
        <h1 className="mt-2 font-display text-4xl font-semibold uppercase">New tournament</h1>
        <p className="mt-2 text-sm text-muted">Add the tournament here. Once it’s created you can make its teams and invite players.</p>
      </header>
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}
      <form action={createTournament} className="space-y-4 border border-line p-5" aria-label="New tournament">
        <TournamentFields />
        <button className="min-h-11 bg-white px-5 text-xs font-semibold uppercase tracking-[0.12em] text-black">Create tournament</button>
      </form>
    </div>
  )
}
