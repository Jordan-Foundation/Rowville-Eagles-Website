import Link from 'next/link'

/** The small "?" next to a portal page's heading: opens that page's section of the portal guide. */
export function GuideLink({ section, label = 'How this page works' }: { section: string; label?: string }) {
  return (
    <Link href={`/portal-guide#${section}`} aria-label={`Help: ${label}`} title={label} data-guide-link={section} className="no-print ml-2 inline-grid h-7 w-7 place-items-center rounded-full border border-line align-middle text-sm font-bold text-muted hover:border-brand hover:text-brand">
      ?
    </Link>
  )
}
