import { localDateKey } from './dates'
import type { AttentionReport } from './attention'
import type { InterventionOverride, Preferences } from './types'

export type Intervention = {
  id: string
  message: string
  reason: string
  signals: string[]
  status: 'open' | 'dismissed' | 'snoozed'
  snoozeUntil: string | null
}

const COPY: Record<string, (report: AttentionReport, prefs: Preferences) => { message: string; reason: string; signals: string[] } | null> = {
  'shorts-streak': (report) => {
    const indicator = report.indicators.find((item) => item.id === 'shorts-streak')
    if (!indicator?.observed) return null
    return {
      message: "You've watched several Shorts in a row. Is this what you intended to do?",
      reason: indicator.summary,
      signals: indicator.signals.map((signal) => `${signal.label}: ${signal.detail}`),
    }
  },
  'shorts-budget': (report, prefs) => {
    const minutes = Math.round(report.shortsSeconds / 60)
    if (!report.shortsOverDailyBudget) return null
    return {
      message: `You've spent ${minutes} minutes in short-form content in the dates you are reviewing.`,
      reason: `That total is above ${prefs.dailyShortsLimitMinutes} minutes per day for the length of the selected dates.`,
      signals: [
        `Short-form time: ${minutes} minutes`,
        `Daily limit: ${prefs.dailyShortsLimitMinutes} minutes`,
      ],
    }
  },
  'long-session': (report, prefs) => {
    const indicator = report.indicators.find((item) => item.id === 'long-session')
    if (!indicator?.observed) return null
    const usual = indicator.signals.some((signal) => signal.detail.includes('Median'))
    return {
      message: usual
        ? 'Your browsing session has been longer than your usual sessions.'
        : `A browsing session has been longer than the ${prefs.distractionSessionMinutes} minutes you set.`,
      reason: indicator.summary,
      signals: indicator.signals.map((signal) => `${signal.label}: ${signal.detail}`),
    }
  },
  'priority-mismatch': (report) => {
    const indicator = report.indicators.find((item) => item.id === 'priority-mismatch')
    if (!indicator?.observed) return null
    return {
      message: 'Your recent activity differs from your selected priorities.',
      reason: indicator.summary,
      signals: indicator.signals.map((signal) => `${signal.label}: ${signal.detail}`),
    }
  },
}

export function buildInterventions(
  report: AttentionReport,
  prefs: Preferences,
  noticesEnabled: boolean,
  overrides: InterventionOverride[],
  range: { start: Date; end: Date },
  now: Date,
): Intervention[] {
  if (!noticesEnabled) return []
  const enabled: Record<string, boolean> = {
    'shorts-streak': prefs.interventions.shortsStreak,
    'shorts-budget': prefs.interventions.shortsBudget,
    'long-session': prefs.interventions.longSession,
    'priority-mismatch': prefs.interventions.priorityMismatch,
  }
  const items: Intervention[] = []
  const stamp = `${localDateKey(range.start)}:${localDateKey(range.end)}`
  for (const [key, builder] of Object.entries(COPY)) {
    if (!enabled[key]) continue
    const copy = builder(report, prefs)
    if (!copy) continue
    const id = `${key}:${stamp}`
    const saved = overrides.find((item) => item.id === id)
    let status: Intervention['status'] = 'open'
    const snoozeUntil = saved?.snoozeUntil ?? null
    if (saved?.status === 'dismissed') status = 'dismissed'
    if (saved?.status === 'snoozed' && snoozeUntil && new Date(snoozeUntil) > now) status = 'snoozed'
    items.push({
      id,
      message: copy.message,
      reason: copy.reason,
      signals: copy.signals,
      status,
      snoozeUntil,
    })
  }
  return items
}
