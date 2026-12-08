import { sweepCampCoaches } from '../camps/staffing'
import { sweepInvoiceReminders } from '../invoices/service'
import { yearlyReminder } from '../academy/yearly-setup'
import { openDuePrograms } from '../academy/release-service'
import { runAnnouncements } from '../academy/announcements'
import { runYearPicks } from '../academy/terms/year-flow'
import type { Payload } from 'payload'
import { purgeOldInvites } from './invites'
import { sendAvailabilityReminders } from '../academy/reminders'
import { sendAccountReminders } from './account-reminders'
import { sendReviewRequests } from '../academy/review-requests'
import { runSelectionReminders } from '../selections/payment'
import { syncTeamMembers } from '../teams/service'
import { purgeSubmissionVideos } from '../academy/pdr/review'
import { purgeThrottle } from './form-guard'
import { graceSweep } from '../academy/pdr/billing/sync'
import { sendLaunchEmails, trialReminders } from '../academy/pdr/billing/trial'
import { announceChallenges, finaliseChallenges } from '../academy/pdr/challenges'
import { sendReportReminders } from '../academy/reports/service'
import { notifyReleasedJob } from '../academy/reports/review'
import { runScheduledPromotions } from '../promotions/send'
import { sendWeeklySummary } from './weekly-summary'
import { sweepGroups } from '../academy/group-decisions'

type Job = (payload: Payload) => Promise<Record<string, unknown>>

/**
 * Sending hours: families get nothing automatic between 9pm and 7am Melbourne time.
 * - The daily group runs at 21:07 UTC = 8:07am in summer (AEDT) / 7:07am in winter (AEST) — see vercel.json.
 * - The hourly group's jobs wait overnight and catch up at 7:07am (they're sweeps, so nothing is lost and
 *   reminders are worded at the time they go). Only these, which never message families, run around the clock.
 * - The 5-minute group only messages staff and coaches (trial alerts, session wrap-ups); cleanup sends nothing.
 * Messages a person sends from a page (e.g. Management inviting players at 10pm) still go straight away.
 */
export const QUIET_FROM = 21
export const QUIET_TO = 7
export const RUN_OVERNIGHT = new Set(['sessionLengths', 'financeGmail', 'staffAlerts', 'reflectionWelfare', 'financeReport'])
export const melbourneHour = (at: Date) => Number(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', hour: '2-digit', hourCycle: 'h23' }).format(at))
export const isQuietHour = (at: Date) => { const h = melbourneHour(at); return h >= QUIET_FROM || h < QUIET_TO }
/** True when this scheduled job should wait for the morning instead of running now. */
export const waitsForMorning = (group: string, name: string, at: Date) => group === 'messages' && !RUN_OVERNIGHT.has(name) && isQuietHour(at)

/**
 * Scheduled jobs, grouped by how often Vercel Cron calls them (see vercel.json).
 * Each job must be safe to run twice — logs/flags prevent duplicate emails.
 */
export const cronJobs: Record<string, Record<string, Job>> = {
  // 8:07am Melbourne in summer, 7:07am in winter: quick, important jobs first (payments, access, reminders)
  daily: {
    foundationGrace: (payload) => graceSweep(payload),
    smallGroupDeadlines: (payload) => sweepGroups(payload),
    campCoaches: (payload) => sweepCampCoaches(payload),
    openAcademyPrograms: (payload) => openDuePrograms(payload),
    yearPicks: (payload) => runYearPicks(payload),
    announcements: (payload) => runAnnouncements(payload),
    invoiceReminders: (payload) => sweepInvoiceReminders(payload),
    yearlySetup: (payload) => yearlyReminder(payload),
    teamMembers: (payload) => syncTeamMembers(payload),
    tournamentTeams: async (payload) => (await import('../tournaments/service')).sweepTournamentTeams(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    selectionPaymentReminders: (payload) => runSelectionReminders(payload),
    availabilityReminders: (payload) => sendAvailabilityReminders(payload),
    reportReminders: (payload) => sendReportReminders(payload),
    weeklySummary: (payload) => sendWeeklySummary(payload),
    trialReminders: async (payload) => (await import('./trials')).sendTrialReminders(payload),
    numberReminders: async (payload) => (await import('../numbers/service')).sendNumberReminders(payload),
    accountReminders: (payload) => sendAccountReminders(payload),
    portalLaunchReminders: async (payload) => (await import('../launch/service')).sendLaunchReminders(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    appReminders: async (payload) => (await import('./app-install')).sendAppReminders(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    foundationTrialReminders: (payload) => trialReminders(payload),
    foundationChallengeStart: (payload) => announceChallenges(payload),
    foundationChallengeResults: (payload) => finaliseChallenges(payload),
  },
  // Every 5 minutes: time-critical reminders (RFA trials: 1 day, 3 hours and 15 minutes before)
  frequent: {
    coachWrapUps: async (payload) => (await import('../academy/wrap-up')).sendWrapUps(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    rfaTrialReminders: async (payload) => (await import('../academy/trial-list')).sendTrialReminders(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
  },
  // Every hour (Vercel Pro): bulk messages and time-sensitive sweeps, each with its own time limit and able to carry on next run.
  // Between 9pm and 7am Melbourne only the RUN_OVERNIGHT ones run (see waitsForMorning).
  messages: {
    trialFamilyReminders: async (payload) => (await import('./follow-ups')).sendTrialReminders(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    trialFollowUps: async (payload) => (await import('./follow-ups')).sendTrialFollowUps(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    bookingRecovery: async (payload) => (await import('./follow-ups')).sendRecoveryEmails(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    paymentPlans: async (payload) => (await import('../finance/assist/plans')).runPaymentPlans(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    trialGroups: async (payload) => (await import('../selections/trial-group-service')).runTrialGroups(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    selectionPreferences: async (payload) => (await import('../selections/prefs')).sendPrefsReminders(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    tournamentInvites: async (payload) => (await import('../tournaments/service')).sweepInvites(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    sessionLengths: async (payload) => { const r = await (await import('../academy/session-lengths')).applySessionLengths(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()); return { changed: r.changed.length, skipped: r.skipped.length, trialNights: r.trialNights } },
    portalLaunch: async (payload) => (await import('../launch/service')).launchJob(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    sessionReminderPushes: async (payload) => (await import('./app-install')).sendSessionReminderPushes(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    scheduledPromotions: (payload) => runScheduledPromotions(payload),
    reportNotifications: (payload) => notifyReleasedJob(payload),
    foundationLaunchEmails: (payload) => sendLaunchEmails(payload, 100, { deadline: Date.now() + 60_000 }),
    reviewRequests: (payload) => sendReviewRequests(payload),
    smallGroupDeadlines: (payload) => sweepGroups(payload),
    campCoaches: (payload) => sweepCampCoaches(payload),
    openAcademyPrograms: (payload) => openDuePrograms(payload),
    yearPicks: (payload) => runYearPicks(payload),
    announcements: (payload) => runAnnouncements(payload),
    referrals: async (payload) => (await import('../referrals/service')).runReferralConfirmations(payload),
    sessionSummaries: async (payload) => (await import('../academy/summaries/service')).nudgeCoaches(payload, (globalThis as { __cronNow?: Date }).__cronNow ?? new Date()),
    financeGmail: async (payload) => (await import('../finance/gmail')).importGmailReceipts(payload),
    financeReport: async (payload) => (await import('../finance/report')).runWeeklyFinanceReport(payload),
    staffAlerts: async (payload) => (await import('../staff-feed/service')).runStaffAlerts(payload),
    reflectionReminders: async (payload) => (await import('../reflections/service')).sendReflectionReminders(payload),
    reflectionWelfare: async (payload) => (await import('../reflections/welfare')).retryWelfareChecks(payload),
    reflectionReports: async (payload) => (await import('../reflections/reports')).runWeeklyReports(payload),
  },
  // ~3:37am Melbourne (summer): housekeeping, no messages
  cleanup: {
    purgeOldInvites,
    foundationVideos: (payload) => purgeSubmissionVideos(payload),
    formThrottle: (payload) => purgeThrottle(payload),
    oldMessageLog: async (payload) => {
      // Email/SMS delivery log: keep 12 months (enough for any query or complaint)
      const r = await payload.delete({ collection: 'message-log', where: { createdAt: { less_than: new Date(Date.now() - 365 * 86_400_000).toISOString() } }, overrideAccess: true, depth: 0 })
      return { deleted: r.docs.length }
    },
  },
}
