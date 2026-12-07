/** Marks a final the team only plays if it qualifies. */
export function PossibleBadge({ short = false }: { short?: boolean }) {
  return (
    <span data-possible className="ml-1 inline-block whitespace-nowrap border border-amber-400/60 bg-amber-400/10 px-1.5 py-0.5 align-middle text-[11px] font-semibold uppercase tracking-wide text-amber-200">
      {short ? 'Possible final' : 'Possible final · only if we qualify'}
    </span>
  )
}
