'use client'

import { useState } from 'react'

/**
 * Subscribe to a fixtures calendar: iPhone / Mac / Outlook (webcal), Android and Google Calendar, or copy the link.
 * The calendar keeps itself up to date as fixtures are added or changed.
 */
export function CalendarLinks({ feed, label = 'Add these fixtures to your calendar', note, tone = 'site' }: { feed: string; label?: string; note?: string; tone?: 'site' | 'management' }) {
  const [copied, setCopied] = useState(false)
  const webcal = feed.replace(/^https?:\/\//, 'webcal://')
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`
  const btn = tone === 'management' ? 'inline-flex min-h-10 items-center border border-line px-3 text-xs font-semibold hover:border-white' : 'rounded-full border border-line px-4 py-2 text-sm font-semibold hover:border-brand'
  return (
    <div className="space-y-2" data-calendar-links={feed}>
      <p className="text-sm font-semibold">{label}</p>
      <div className="flex flex-wrap gap-2">
        <a href={webcal} className={btn} data-cal-apple>iPhone &amp; Mac</a>
        <a href={google} target="_blank" rel="noopener" className={btn} data-cal-google>Android &amp; Google</a>
        <button type="button" onClick={() => navigator.clipboard?.writeText(feed).then(() => setCopied(true)).catch(() => null)} className={btn}>{copied ? 'Link copied ✓' : 'Copy link'}</button>
      </div>
      <p className="text-xs text-muted">{note ?? 'New and changed fixtures show up in your calendar by themselves. The link is just for you, so please don’t share it.'}</p>
    </div>
  )
}
