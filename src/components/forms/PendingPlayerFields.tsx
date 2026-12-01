/** "Add the missing details" for imported players without a date of birth / last name (account setup and account page). */
export function PendingPlayerFields({ players }: { players: { key: string; first: string; last: string }[] }) {
  const today = new Date().toISOString().slice(0, 10)
  const input = 'mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2.5'
  return (
    <fieldset className="space-y-4 rounded-2xl border border-line p-5" data-pending-players>
      <legend className="px-1 text-sm font-semibold">{players.length === 1 ? 'Your player' : 'Your players'}</legend>
      <p className="text-sm text-muted">We need a couple of details to finish setting up {players.length === 1 ? players[0].first : 'your players'}.</p>
      {players.map((x, i) => (
        <div key={x.key} className="grid gap-3 sm:grid-cols-2" data-pending-player={x.first}>
          <input type="hidden" name={`pk.${i}`} value={x.key} />
          <label className="text-sm font-medium">{x.first}’s date of birth
            <input type="date" name={`pdob.${i}`} required max={today} className={input} />
          </label>
          <label className="text-sm font-medium">{x.first}’s last name
            <input name={`plast.${i}`} required defaultValue={x.last} autoComplete="off" className={input} />
          </label>
        </div>
      ))}
    </fieldset>
  )
}

/** The answers from PendingPlayerFields. */
export function readPendingAnswers(fd: FormData) {
  const out: { key: string; dob: string; last: string }[] = []
  for (let i = 0; fd.has(`pk.${i}`) && i < 30; i++) out.push({ key: String(fd.get(`pk.${i}`)), dob: String(fd.get(`pdob.${i}`) ?? ''), last: String(fd.get(`plast.${i}`) ?? '').slice(0, 80) })
  return out
}
