import type { CollectionConfig } from 'payload'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { vercelBlobStorage } from '@payloadcms/storage-vercel-blob'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { Documents } from './collections/Documents'
import { Participants } from './collections/Participants'
import { Teams } from './collections/Teams'
import { Programs } from './collections/Programs'
import { Bookings } from './collections/Bookings'
import { Posts } from './collections/Posts'
import { Sponsors } from './collections/Sponsors'
import { Products } from './collections/Products'
import { Orders } from './collections/Orders'
import { TrialSessions } from './collections/TrialSessions'
import { SelectionEntries } from './selections/collections/SelectionEntries'
import { SelectionRounds } from './selections/collections/SelectionRounds'
import { Squads } from './selections/collections/Squads'
import { TrialInvites } from './selections/collections/TrialInvites'
import { TrialFollowups, TrialGroups, TrialSettings } from './selections/collections/TrialGroups'
import { TrialNotes } from './selections/collections/TrialNotes'
import { Faqs } from './site/faqs'
import { GuideSections } from './site/guide'
import { PaymentPlans, ScholarshipApplications, ScholarshipCredits, ScholarshipSettings } from './finance/assist/collections'
import { SelectionAudit } from './selections/collections/SelectionAudit'
import { ImportBatches } from './imports/collections'
import { PortalLaunch } from './launch/collections'
import { TeamMembers } from './teams/collections/TeamMembers'
import { TeamPosts } from './teams/collections/TeamPosts'
import { ForumReplies, ForumThreads } from './teams/collections/Forum'
import { resendAdapter } from '@payloadcms/email-resend'
import { InviteTokens } from './collections/InviteTokens'
import { WwccFiles } from './collections/WwccFiles'
import { PushKeys, PushSubscriptions } from './push/collections'
import { SessionSummaries } from './academy/summaries/Collection'
import { FitoutEntries, FitoutSessions, KitItems, NumberAudit, NumberRanges, PlayerNumbers } from './numbers/collections'
import { ConsentRecords } from './collections/ConsentRecords'
import { MessageLog } from './collections/MessageLog'
import { HeldMessages } from './collections/HeldMessages'
import { CurriculumStandards } from './academy/curriculum/collections/CurriculumStandards'
import { ReportCycles } from './academy/reports/collections/ReportCycles'
import { PlayerReports } from './academy/reports/collections/PlayerReports'
import { ReportReminderLog } from './academy/reports/collections/ReportReminderLog'
import { Promotions } from './promotions/collections/Promotions'
import { PromotionUses } from './promotions/collections/PromotionUses'
import { SeenMarkers } from './collections/SeenMarkers'
import { Conversations, Messages } from './messaging/collections'
import { AcademyTerms } from './academy/collections/AcademyTerms'
import { AcademyCoaches } from './academy/collections/AcademyCoaches'
import { AcademyAvailability } from './academy/collections/AcademyAvailability'
import { AcademyReminderLog } from './academy/collections/AcademyReminderLog'
import { AcademyBookings } from './academy/collections/AcademyBookings'
import { AcademyShareLinks } from './academy/collections/AcademyShareLinks'
import { AcademySessions } from './academy/collections/AcademySessions'
import { AcademyGroups } from './academy/collections/AcademyGroups'
import { AcademyGroupInvites } from './academy/collections/AcademyGroupInvites'
import { CampPlacements } from './camps/CampPlacements'
import { YearSetups } from './academy/collections/YearSetups'
import { Announcements } from './academy/collections/Announcements'
import { Invoices } from './invoices/Invoices'
import { Refunds } from './refunds/Refunds'
import { MatchReflections, ReflectionPillars, ReflectionReminders, ReflectionReports, ReflectionSettings, WelfareFlags } from './reflections/Collections'
import { ReferralInvites, ReferralMilestones, ReferralRewards, Referrals, ReferralSettings } from './referrals/Collections'
import { CampCoaches } from './camps/CampCoaches'
import { CoachBlocks } from './camps/CoachBlocks'
import { ActivityLog } from './collections/ActivityLog'
import { withActivity, withGlobalActivity } from './lib/activity'
import { StaffFeed } from './staff-feed/Collection'
import { BankTransactions, CoachHourAdjustments, CoachPayProfiles, CoachPayRates, ExpenseCategories, Expenses, FinanceAuditLog, FinanceReports, FinanceSettings, PayWeeks, ProjectionScenarios, ReceiptFiles } from './finance/Collections'
import { withStaffFeed } from './staff-feed/hooks'
import { TrainingAttendance } from './academy/collections/TrainingAttendance'
import { AcademyTermSlots } from './academy/terms/collections/AcademyTermSlots'
import { AcademyRegistrations } from './academy/terms/collections/AcademyRegistrations'
import { PdrAreas } from './academy/pdr/collections/PdrAreas'
import { PdrLevels } from './academy/pdr/collections/PdrLevels'
import { PdrStages } from './academy/pdr/collections/PdrStages'
import { PdrVideos } from './academy/pdr/collections/PdrVideos'
import { PdrBadges } from './academy/pdr/collections/PdrBadges'
import { PdrProgress } from './academy/pdr/collections/PdrProgress'
import { PdrSubmissions } from './academy/pdr/collections/PdrSubmissions'
import { PdrChallenges } from './academy/pdr/collections/PdrChallenges'
import { PdrAudit } from './academy/pdr/collections/PdrAudit'
import { PdrAwards } from './academy/pdr/collections/PdrAwards'
import { AcademyNotify } from './academy/terms/collections/AcademyNotify'
import { FplusEvents, FplusTrialCards, FplusWaitlist, FormThrottle } from './academy/pdr/marketing/collections'
import { PdrSettings } from './academy/pdr/PdrSettings'
import { AcademyCredits } from './academy/collections/AcademyCredits'
import { SiteSettings } from './globals/SiteSettings'
import { SetupProgress } from './globals/SetupProgress'
import { DifferencePage } from './globals/DifferencePage'
import { About } from './globals/About'
import { Enquiries, Events, SeniorTeamsPage } from './site/collections'
import { RfaTournaments, TournamentInvites, TournamentSquads } from './tournaments/collections'
import { Policies } from './globals/Policies'
import { AcademySettings } from './academy/AcademySettings'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/**
 * Logs and system records nobody edits in the admin: no document locking. Every lockable collection adds a column to
 * payload_locked_documents_rels, and Postgres refuses the admin dashboard's query once that passes 100 arguments.
 */
const NO_LOCK = new Set(['activity-log', 'staff-feed', 'message-log', 'form-throttle', 'seen-markers', 'push-subscriptions', 'invite-tokens', 'consent-records', 'pdr-audit', 'selection-audit', 'number-audit-log', 'finance-audit-log', 'academy-reminder-log', 'report-reminder-log', 'reflection-reminders', 'promotion-uses', 'fplus-events', 'import-batches', 'tournament-invites', 'enquiries', 'trial-followups', 'trial-notes', 'payment-plans', 'scholarship-applications', 'scholarship-credits'])
const noLock = (c: CollectionConfig): CollectionConfig => (NO_LOCK.has(c.slug) ? { ...c, lockDocuments: false } : c)

const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || ''
const usePostgres = /^postgres(ql)?:\/\//.test(databaseUrl)

const MONEY = new Set(['amount', 'price', 'total', 'subtotal', 'postage', 'discount', 'refundedAmount', 'creditApplied', 'casualPrice', 'pricePerSession', 'twoNightPricePerSession', 'termMemberPrice', 'amountOff', 'paidAmount'])
/** Show money as $ in admin lists (only the list column — editing is unchanged). */
function withMoneyCells<T extends { fields: unknown[] }>(c: T): T {
  const walk = (fields: unknown[]): unknown[] =>
    fields.map((f) => {
      const x = f as { type?: string; name?: string; fields?: unknown[]; admin?: Record<string, unknown> }
      if (x.type === 'number' && x.name && MONEY.has(x.name)) return { ...x, admin: { ...x.admin, components: { ...((x.admin?.components as object) ?? {}), Cell: '/components/admin/MoneyCell#MoneyCell' } } }
      if ((x.type === 'row' || x.type === 'group' || x.type === 'collapsible') && x.fields) return { ...x, fields: walk(x.fields) }
      return x
    })
  return { ...c, fields: walk(c.fields) }
}

export default buildConfig({
  admin: {
    user: Users.slug,
    meta: { titleSuffix: ' · Rowville Eagles Admin' },
    importMap: { baseDir: path.resolve(dirname) },
    // Dates read like the rest of the site, e.g. "9 Nov 2026, 5:30 pm"
    dateFormat: 'd MMM yyyy, h:mm a',
    // Built-in avatar: don't send admins' email hashes to Gravatar
    avatar: 'default',
    components: {
      beforeNavLinks: ['/components/admin/BackToManagement#BackToManagement'],
      afterNavLinks: ['/components/admin/PricesNavLink#SetupNavLink', '/components/admin/PricesNavLink#PricesNavLink', '/components/admin/PricesNavLink#PdrNavLink', '/components/admin/PricesNavLink#FoundationPlusNavLink'],
      beforeDashboard: ['/components/admin/SetupCard#SetupCard', '/components/admin/PricesNavLink#PricesDashboardCard'],
      views: {
        prices: { Component: '/components/admin/PricesView#PricesView', path: '/prices', meta: { title: 'Prices' } },
        setup: { Component: '/components/admin/SetupView#SetupView', path: '/setup', meta: { title: 'Setup checklist' } },
        foundationPlus: { Component: '/components/admin/FoundationPlusView#FoundationPlusView', path: '/foundation-plus', meta: { title: 'Foundation+ dashboard' } },
        pdr: { Component: '/components/admin/PdrMapView#PdrMapView', path: '/pdr', meta: { title: 'Foundation+ content map' } },
      },
    },
  },
  collections: [AcademyBookings, AcademyShareLinks, AcademySessions, AcademyGroups, AcademyGroupInvites, TrainingAttendance, AcademyTerms, YearSetups, Announcements, AcademyTermSlots, AcademyRegistrations, AcademyNotify, PdrAreas, PdrLevels, PdrStages, PdrVideos, PdrBadges, PdrProgress, PdrChallenges, PdrSubmissions, PdrAudit, PdrAwards, FplusWaitlist, FplusEvents, FplusTrialCards, FormThrottle, AcademyCoaches, AcademyAvailability, AcademyReminderLog, AcademyCredits, Posts, SelectionRounds, Squads, SelectionEntries, TrialInvites, TrialGroups, TrialFollowups, TrialNotes, Faqs, GuideSections, PaymentPlans, ScholarshipApplications, ScholarshipCredits, SelectionAudit, ImportBatches, TrialSessions, Programs, Bookings, CampPlacements, CampCoaches, CoachBlocks, Products, Orders, Invoices, Refunds, ReferralInvites, Referrals, ReferralMilestones, ReferralRewards, ReflectionPillars, MatchReflections, WelfareFlags, ReflectionReports, ReflectionReminders, Teams, TeamMembers, TeamPosts, ForumThreads, ForumReplies, Sponsors, Events, Enquiries, RfaTournaments, TournamentSquads, TournamentInvites, Participants, Users, ConsentRecords, MessageLog, HeldMessages, CurriculumStandards, ReportCycles, PlayerReports, ReportReminderLog, Promotions, PromotionUses, SeenMarkers, Conversations, Messages, InviteTokens, WwccFiles, PushSubscriptions, SessionSummaries, NumberRanges, PlayerNumbers, NumberAudit, KitItems, FitoutSessions, FitoutEntries, ActivityLog, StaffFeed, CoachPayRates, CoachPayProfiles, CoachHourAdjustments, PayWeeks, FinanceReports, ExpenseCategories, ReceiptFiles, Expenses, BankTransactions, ProjectionScenarios, FinanceAuditLog, Media, Documents].map((c) => withStaffFeed(withActivity(withMoneyCells(c)))).map(noLock),
  globals: [SiteSettings, About, SeniorTeamsPage, Policies, DifferencePage, AcademySettings, PdrSettings, ReferralSettings, ReflectionSettings, FinanceSettings, SetupProgress, PushKeys, PortalLaunch, TrialSettings, ScholarshipSettings].map((g) => withGlobalActivity(g)),
  editor: lexicalEditor(),
  ...(process.env.RESEND_API_KEY
    ? {
        email: resendAdapter({
          apiKey: process.env.RESEND_API_KEY,
          defaultFromAddress: process.env.EMAIL_DEFAULT_FROM_ADDRESS || 'hello@rowvilleeagles.com.au',
          defaultFromName: 'Rowville Eagles FC',
        }),
      }
    : {}),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
  // Postgres (Neon) when DATABASE_URL is a postgres URL — production & previews. SQLite file for quick local dev.
  db: usePostgres
    ? postgresAdapter({
        // Small pool per serverless instance; idle connections close quickly so Neon can sleep
        pool: { connectionString: databaseUrl, max: 5, idleTimeoutMillis: 10_000 },
        migrationDir: path.resolve(dirname, 'migrations'),
        push: false, // schema changes ship as migrations (npm run migrate:create)
      })
    : sqliteAdapter({ client: { url: databaseUrl } }),
  sharp,
  // Not used (the site and admin use the REST/local API) — switched off to shrink what's exposed
  graphQL: { disable: true },
  plugins: [
    // Uploaded images go to Vercel Blob when configured (Vercel's filesystem is not persistent).
    vercelBlobStorage({
      enabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
      collections: { media: true, 'receipt-files': true, 'wwcc-files': true, documents: true },
      token: process.env.BLOB_READ_WRITE_TOKEN || '',
      // Upload straight from the browser to Blob — avoids Vercel's 4.5 MB request limit for large photos.
      // BLOB_CLIENT_UPLOADS=false sends uploads through the server instead (photos then need to be under 4.5 MB).
      clientUploads: process.env.BLOB_CLIENT_UPLOADS !== 'false',
    }),
  ],
})
