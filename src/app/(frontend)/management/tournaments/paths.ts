/** Where the Tournament teams screens live (Management). */
export type TeamTab = 'players' | 'invite' | 'fixtures' | 'page' | 'settings'
export const TEAM_TABS: { key: TeamTab; label: string }[] = [
  { key: 'players', label: 'Players' },
  { key: 'invite', label: 'Invite players' },
  { key: 'fixtures', label: 'Fixtures' },
  { key: 'page', label: 'Team page' },
  { key: 'settings', label: 'Settings' },
]
export const tabOf = (x: string | undefined): TeamTab => (TEAM_TABS.some((t) => t.key === x) ? (x as TeamTab) : 'players')

export const tournamentsPath = '/management/tournaments'
export const tournamentPath = (tid: number | string) => `/management/tournaments/${tid}`
export const teamPath = (tid: number | string, sid: number | string, tab: TeamTab = 'players') => `/management/tournaments/${tid}/teams/${sid}${tab === 'players' ? '' : `?tab=${tab}`}`
export const fixturesPath = (tid: number | string) => `/management/tournaments/${tid}/fixtures`
export const contactPath = (tid: number | string, sid: number | string, iid: number | string) => `/management/tournaments/${tid}/teams/${sid}/contact/${iid}`
