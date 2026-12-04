/**
 * Victorian public holidays (pure — unit tested), used to suggest no-session dates for a term.
 * Worked out from the rules, so every year works without a table:
 *  New Year's Day, Australia Day (weekend → next Monday), Labour Day (2nd Monday in March),
 *  Easter (Good Friday – Easter Monday), Anzac Day, King's Birthday (2nd Monday in June),
 *  Friday before the AFL Grand Final (usually the last Friday in September — the government confirms it),
 *  Melbourne Cup (1st Tuesday in November), Christmas and Boxing Day (with substitute days).
 */
export type Holiday = { date: string; name: string; check?: boolean }

const ymd = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.toISOString().slice(0, 10)
}
const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() // 0 Sun … 6 Sat
const addDays = (date: string, n: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10)

/** The nth `weekday` (0 Sun … 6 Sat) of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, weekday: number, n: number) {
  if (n > 0) {
    const first = ymd(y, m, 1)
    return addDays(first, ((weekday - dow(first) + 7) % 7) + (n - 1) * 7)
  }
  const last = ymd(y, m + 1, 0)
  return addDays(last, -((dow(last) - weekday + 7) % 7))
}

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easterSunday(y: number) {
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return ymd(y, month, day)
}

/** A holiday on a weekend is also observed on the next Monday. */
const mondayIfWeekend = (date: string) => (dow(date) === 6 ? addDays(date, 2) : dow(date) === 0 ? addDays(date, 1) : null)

export function vicHolidays(y: number): Holiday[] {
  const out: Holiday[] = []
  const add = (date: string, name: string, check = false) => out.push({ date, name, ...(check ? { check } : {}) })
  const ny = ymd(y, 1, 1)
  add(ny, 'New Year’s Day')
  const nySub = mondayIfWeekend(ny)
  if (nySub) add(nySub, 'New Year’s Day (additional day)')
  const aus = ymd(y, 1, 26)
  const ausSub = mondayIfWeekend(aus)
  add(ausSub ?? aus, ausSub ? 'Australia Day (observed)' : 'Australia Day')
  add(nthWeekday(y, 3, 1, 2), 'Labour Day')
  const easter = easterSunday(y)
  add(addDays(easter, -2), 'Good Friday')
  add(addDays(easter, -1), 'Easter Saturday')
  add(easter, 'Easter Sunday')
  add(addDays(easter, 1), 'Easter Monday')
  add(ymd(y, 4, 25), 'Anzac Day')
  add(nthWeekday(y, 6, 1, 2), 'King’s Birthday')
  add(nthWeekday(y, 9, 5, -1), 'Friday before the AFL Grand Final', true)
  add(nthWeekday(y, 11, 2, 1), 'Melbourne Cup')
  const xmas = ymd(y, 12, 25)
  add(xmas, 'Christmas Day')
  add(ymd(y, 12, 26), 'Boxing Day')
  // Christmas on Saturday → Monday 27th; on Sunday → Tuesday 27th. Boxing Day on Saturday → Monday 28th; on Sunday (Christmas Saturday) → Tuesday 28th.
  if (dow(xmas) === 6) {
    add(ymd(y, 12, 27), 'Christmas Day (additional day)')
    add(ymd(y, 12, 28), 'Boxing Day (additional day)')
  } else if (dow(xmas) === 0) add(ymd(y, 12, 27), 'Christmas Day (additional day)')
  else if (dow(xmas) === 5) add(ymd(y, 12, 28), 'Boxing Day (additional day)')
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** Holidays between two dates (YYYY-MM-DD, inclusive), optionally only on the given weekdays (0 Sun … 6 Sat). */
export function holidaysBetween(from: string, to: string, weekdays?: number[]) {
  const ys = []
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) ys.push(y)
  return ys.flatMap(vicHolidays).filter((h) => h.date >= from && h.date <= to && (!weekdays || weekdays.includes(dow(h.date))))
}
