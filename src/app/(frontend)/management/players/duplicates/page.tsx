import Link from 'next/link'
import type { Metadata } from 'next'
import { requireManagement } from '@/lib/management'
import { payload, formatDate } from '@/lib/payload'
import { allDuplicateGroups } from '@/players/duplicate-service'
import type { User } from '@/payload-types'
import { notSameChild } from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Possible duplicate players', robots: { index: false } }

const rel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number }).id : ((v as number | null | undefined) ?? null))
const count = (rows: { participant?: unknown }[]) => rows.reduce((m, r) => m.set(rel(r.participant)!, (m.get(rel(r.participant)!) ?? 0) + 1), new Map<number, number>())

/** Player records that look like the same child, so Management can check them. Nothing is merged or deleted. */
export default async function DuplicatePlayers({ searchParams }: { searchParams: Promise<{ q?: string; done?: string; error?: string }> }) {
  await requireManagement('/management/players/duplicates')
  const sp = await searchParams
  const p = await payload()
  const term = (sp.q ?? '').trim().toLowerCase()
  const all = await allDuplicateGroups(p)
  const groups = (term ? all.filter((g) => g.some((k) => `${k.firstName} ${k.lastName}`.toLowerCase().includes(term))) : all).slice(0, 200)
  const ids = groups.flat().map((k) => k.id)
  const accountIds = [...new Set(groups.flat().map((k) => rel(k.account)).filter((x): x is number => Boolean(x)))]
  const q = { overrideAccess: true, depth: 0, pagination: false } as const
  const [{ docs: users }, { docs: invites }, { docs: members }, { docs: bookings }] = ids.length
    ? await Promise.all([
        p.find({ ...q, collection: 'users', where: { id: { in: accountIds } }, limit: accountIds.length || 1, select: { firstName: true, lastName: true, email: true } }),
        p.find({ ...q, collection: 'tournament-invites', where: { participant: { in: ids } }, limit: 5000, select: { participant: true } }),
        p.find({ ...q, collection: 'team-members', where: { participant: { in: ids }, active: { equals: true } }, limit: 5000, select: { participant: true } }),
        p.find({ ...q, collection: 'bookings', where: { participant: { in: ids } }, limit: 5000, select: { participant: true } }),
      ])
    : [{ docs: [] }, { docs: [] }, { docs: [] }, { docs: [] }]
  const fam = new Map((users as Pick<User, 'id' | 'firstName' | 'lastName' | 'email'>[]).map((u) => [u.id, u]))
  const [inv, mem, book] = [count(invites), count(members), count(bookings)]
  // The record most in use first (it names the group)
  const used = (id: number) => (inv.get(id) ?? 0) * 3 + (mem.get(id) ?? 0) * 3 + (book.get(id) ?? 0)
  const ordered = groups.map((g) => [...g].sort((x, y) => used(y.id) - used(x.id) || (y.memberships ?? []).length - (x.memberships ?? []).length || x.id - y.id))

  return (
    <div className="max-w-5xl space-y-6 pb-16">
      <header>
        <h1 className="font-display text-4xl font-semibold uppercase">Possible duplicate players</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">These player records look like the same child: same date of birth and surname, and the same or a shortened first name. It usually happens when two parents each add their child. Invite lists already show each child once and send one invite, using the record that’s in use. Nothing here is merged or deleted. If two records really are different children (e.g. twins with similar names), choose “Not the same child”.</p>
      </header>
      {sp.done && <p role="status" className="border border-emerald-500/40 p-3 text-sm">{sp.done}</p>}
      {sp.error && <p role="alert" className="border border-red-500/40 p-3 text-sm text-red-300">{sp.error}</p>}
      <form className="flex flex-wrap items-end gap-2" aria-label="Search duplicates">
        <label className="grid gap-1 text-xs text-muted">Name<input name="q" defaultValue={sp.q ?? ''} className="min-h-10 border border-line bg-surface px-2 text-sm" /></label>
        <button className="min-h-10 border border-line px-4 text-xs font-semibold uppercase tracking-[0.12em]">Search</button>
        <p className="ml-auto text-sm text-muted" data-group-count={all.length}>{all.length} {all.length === 1 ? 'child' : 'children'} with more than one record</p>
      </form>
      {groups.length === 0 ? <p className="border border-line p-4 text-sm text-muted">{term ? 'No possible duplicates match.' : 'No possible duplicates. Every child has one player record.'}</p> : (
        <ul className="space-y-4">
          {ordered.map((g) => (
            <li key={g.map((k) => k.id).join('-')} className="border border-line" data-dup-group={`${g[0].firstName} ${g[0].lastName}`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
                <p className="font-semibold">{g[0].firstName} {g[0].lastName} <span className="text-sm font-normal text-muted">· born {g[0].dateOfBirth ? formatDate(g[0].dateOfBirth, { day: 'numeric', month: 'short', year: 'numeric' }) : '?'} · {g.length} records</span></p>
                <form action={notSameChild}>
                  {g.map((k) => <input key={k.id} type="hidden" name="id" value={k.id} />)}
                  <input type="hidden" name="name" value={g.map((k) => `${k.firstName} ${k.lastName}`).join(' and ')} />
                  <button className="text-xs underline">Not the same child</button>
                </form>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full table-fixed text-sm">
                  <thead className="text-left text-xs text-muted"><tr><th className="w-[20%] px-4 py-2 font-medium">Record</th><th className="w-[14%] px-4 py-2 font-medium">Born</th><th className="w-[28%] px-4 py-2 font-medium">Family account</th><th className="w-[24%] px-4 py-2 font-medium">In use</th><th className="w-[14%] px-4 py-2 font-medium">Added</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {g.map((k) => {
                      const u = fam.get(rel(k.account)!)
                      const use = [inv.get(k.id) && `${inv.get(k.id)} tournament invite${inv.get(k.id) === 1 ? '' : 's'}`, mem.get(k.id) && `${mem.get(k.id)} team page${mem.get(k.id) === 1 ? '' : 's'}`, book.get(k.id) && `${book.get(k.id)} booking${book.get(k.id) === 1 ? '' : 's'}`, ...(k.memberships ?? []).map((m) => (m === 'rfa' ? 'RFA' : m === 'rowville' ? 'Eagles' : m))].filter(Boolean)
                      return (
                        <tr key={k.id} data-record={k.id}>
                          <td className="px-4 py-2"><Link href={`/management/players/${k.id}`} className="underline">{k.firstName} {k.lastName}</Link></td>
                          <td className="px-4 py-2 whitespace-nowrap">{k.dateOfBirth ? formatDate(k.dateOfBirth, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</td>
                          <td className="px-4 py-2">{u ? <>{[u.firstName, u.lastName].filter(Boolean).join(' ') || 'Parent'} <span className="block text-xs text-muted">{u.email}</span></> : <span className="text-muted">None</span>}</td>
                          <td className="px-4 py-2 text-xs">{use.length ? use.join(' · ') : <span className="text-muted">Not used</span>}</td>
                          <td className="px-4 py-2 whitespace-nowrap text-xs text-muted">{formatDate(k.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </li>
          ))}
        </ul>
      )}
      {all.length > groups.length && !term && <p className="text-sm text-muted">Showing the first 200. Search by name to find others.</p>}
    </div>
  )
}
