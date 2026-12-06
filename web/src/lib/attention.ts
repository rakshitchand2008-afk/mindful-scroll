import { localDateKey } from './dates'
import { inRange } from './range'
import { CATEGORY_LABELS, type ActivityEvent, type Preferences } from './types'

export type Signal = { label: string; detail: string }

export type Indicator = {
  id: string
  title: string
  summary: string
  severity: 'info' | 'notice'
  observed: boolean
  signals: Signal[]
  disclaimer: string
}

export type AttentionReport = {
  activeSeconds: number
  shortsSeconds: number
  longFormSeconds: number
  sessionCount: number
  averageSessionSeconds: number
  shortsViewed: number
  repeatedShortIds: number
  formatSwitches: number
  scrollEvents: number
  scrollDistancePx: number
  byHour: { hour: string; minutes: number }[]
  shortsOverDailyBudget: boolean
  indicators: Indicator[]
}

const DISCLAIMER = 'These notes describe recorded timestamps and durations. They are not a diagnosis and they do not establish why something was played.'

function viewsIn(events: ActivityEvent[], range: { start: Date; end: Date }): ActivityEvent[] {
  return events
    .filter((event) => event.eventType === 'content_view' && inRange(event.timestamp, range.start, range.end))
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2
  return sorted[mid]
}

type SessionSpan = {
  id: string
  seconds: number
  wallSeconds: number
  maxGapSeconds: number
  events: ActivityEvent[]
}

function sessionSpans(events: ActivityEvent[]): SessionSpan[] {
  const groups = new Map<string, ActivityEvent[]>()
  for (const event of events) {
    const list = groups.get(event.sessionId) || []
    list.push(event)
    groups.set(event.sessionId, list)
  }
  const spans: SessionSpan[] = []
  for (const [id, rows] of groups) {
    const sorted = [...rows].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    let maxGap = 0
    let previousEnd = new Date(sorted[0].timestamp).getTime() + sorted[0].durationSeconds * 1000
    for (let index = 1; index < sorted.length; index += 1) {
      const start = new Date(sorted[index].timestamp).getTime()
      maxGap = Math.max(maxGap, (start - previousEnd) / 1000)
      previousEnd = Math.max(previousEnd, start + sorted[index].durationSeconds * 1000)
    }
    const wallSeconds = (previousEnd - new Date(sorted[0].timestamp).getTime()) / 1000
    const seconds = sorted.reduce((sum, event) => sum + event.durationSeconds, 0)
    spans.push({ id, seconds, wallSeconds, maxGapSeconds: maxGap, events: sorted })
  }
  return spans
}

function shortsStreak(events: ActivityEvent[]): { count: number; spanMinutes: number; sessionId: string } | null {
  let best: { count: number; spanMinutes: number; sessionId: string } | null = null
  let run: ActivityEvent[] = []
  const flush = () => {
    if (run.length < 4) return
    const spanMinutes = (new Date(run[run.length - 1].timestamp).getTime() - new Date(run[0].timestamp).getTime()) / 60000
    if (!best || run.length > best.count) {
      best = { count: run.length, spanMinutes, sessionId: run[0].sessionId }
    }
  }
  for (const event of events) {
    const continues = run.length > 0
      && event.contentType === 'shorts'
      && run[run.length - 1].contentType === 'shorts'
      && new Date(event.timestamp).getTime() - new Date(run[run.length - 1].timestamp).getTime() <= 10 * 60 * 1000
    if (event.contentType === 'shorts' && (run.length === 0 || continues)) {
      run.push(event)
    } else {
      flush()
      run = event.contentType === 'shorts' ? [event] : []
    }
  }
  flush()
  return best
}

function formatSwitches(events: ActivityEvent[]): number {
  let switches = 0
  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1]
    const current = events[index]
    if (previous.sessionId !== current.sessionId) continue
    if (previous.contentType === current.contentType) continue
    const gap = new Date(current.timestamp).getTime() - new Date(previous.timestamp).getTime()
    if (gap <= 2 * 60 * 1000) switches += 1
  }
  return switches
}

function shortsReturns(events: ActivityEvent[]): number {
  const byDay = new Map<string, ActivityEvent[]>()
  for (const event of events) {
    if (event.contentType !== 'shorts' && event.contentType !== 'long_form') continue
    const key = localDateKey(new Date(event.timestamp))
    const list = byDay.get(key) || []
    list.push(event)
    byDay.set(key, list)
  }
  let returns = 0
  for (const rows of byDay.values()) {
    let seenLongForm = false
    let previousWasShort = false
    for (const event of rows) {
      if (event.contentType === 'long_form') {
        seenLongForm = true
        previousWasShort = false
      } else if (event.contentType === 'shorts') {
        if (seenLongForm && !previousWasShort) returns += 1
        previousWasShort = true
      }
    }
  }
  return returns
}

function dailyShorts(events: ActivityEvent[], end: Date, days: number): number[] {
  const totals: number[] = []
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(end)
    day.setDate(day.getDate() - offset)
    const key = localDateKey(day)
    const seconds = events
      .filter((event) => event.eventType === 'content_view' && event.contentType === 'shorts' && localDateKey(new Date(event.timestamp)) === key)
      .reduce((sum, event) => sum + event.durationSeconds, 0)
    totals.push(seconds)
  }
  return totals
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function analyzeAttention(
  allEvents: ActivityEvent[],
  range: { start: Date; end: Date },
  prefs: Preferences,
): AttentionReport {
  const events = viewsIn(allEvents, range)
  const spans = sessionSpans(events)
  const activeSeconds = events.reduce((sum, event) => sum + event.durationSeconds, 0)
  const shorts = events.filter((event) => event.contentType === 'shorts')
  const longForm = events.filter((event) => event.contentType === 'long_form')
  const shortsSeconds = shorts.reduce((sum, event) => sum + event.durationSeconds, 0)
  const longFormSeconds = longForm.reduce((sum, event) => sum + event.durationSeconds, 0)
  const uniqueShorts = new Set(shorts.filter((event) => event.durationSeconds >= 1).map((event) => event.contentId))
  const playCounts = new Map<string, number>()
  for (const event of shorts) playCounts.set(event.contentId, (playCounts.get(event.contentId) || 0) + 1)
  const repeatedShortIds = [...playCounts.values()].filter((count) => count > 1).length

  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour: `${hour}:00`, seconds: 0 }))
  for (const event of events) {
    hours[new Date(event.timestamp).getHours()].seconds += event.durationSeconds
  }

  const scrollEvents = allEvents.filter((event) => event.eventType === 'scroll' && inRange(event.timestamp, range.start, range.end))
  const switches = formatSwitches(events)
  const returns = shortsReturns(events)
  const streak = shortsStreak(events)
  const longSessions = spans.filter((span) => span.wallSeconds >= prefs.distractionSessionMinutes * 60 && span.maxGapSeconds <= 180)
  const priorSessions = sessionSpans(
    allEvents.filter((event) => event.eventType === 'content_view' && new Date(event.timestamp) < range.start),
  ).map((span) => span.seconds)
  const usual = priorSessions.length >= 4 ? median(priorSessions) : null

  const recent = dailyShorts(allEvents, range.end, 7)
  const previous = dailyShorts(allEvents, new Date(range.end.getTime() - 7 * 24 * 60 * 60 * 1000), 7)
  const recentAvg = average(recent)
  const previousAvg = average(previous)
  const enoughTrend = recent.some((value) => value > 0) && previous.some((value) => value > 0)
  const rising = enoughTrend && previousAvg > 0 && recentAvg > previousAvg * 1.2

  const educationCareer = events
    .filter((event) => event.category === 'education' || event.category === 'career')
    .reduce((sum, event) => sum + event.durationSeconds, 0)
  const rangeDays = Math.max(1, Math.round((range.end.getTime() - range.start.getTime()) / (24 * 60 * 60 * 1000)))
  const shortsLimit = prefs.dailyShortsLimitMinutes * 60 * rangeDays
  const share = activeSeconds > 0 ? educationCareer / activeSeconds : 0
  const priorityOff = prefs.prioritizeEducationCareer && activeSeconds >= 600 && share < 0.25
  const overLimit = shortsSeconds > shortsLimit && prefs.dailyShortsLimitMinutes > 0

  const indicators: Indicator[] = [
    {
      id: 'shorts-streak',
      title: 'Several Shorts played close together',
      summary: streak
        ? `${streak.count} short-form records sit in one run, with under 10 minutes between them.`
        : 'No run of 4 or more Shorts with under 10 minutes between plays was found in this range.',
      severity: streak ? 'notice' : 'info',
      observed: Boolean(streak),
      signals: streak
        ? [
            { label: 'Run length', detail: `${streak.count} short-form records` },
            { label: 'Span', detail: `${Math.max(1, Math.round(streak.spanMinutes))} minutes from the first to the last timestamp in the run` },
            { label: 'Session', detail: streak.sessionId },
          ]
        : [{ label: 'Threshold', detail: '4 Shorts, each starting within 10 minutes of the previous one' }],
      disclaimer: DISCLAIMER,
    },
    {
      id: 'long-session',
      title: 'A recorded session ran long without a long gap',
      summary: longSessions.length
        ? `${longSessions.length} session${longSessions.length === 1 ? '' : 's'} reached your ${prefs.distractionSessionMinutes}-minute mark with no gap over 3 minutes.`
        : `No session in this range reached ${prefs.distractionSessionMinutes} minutes with gaps of 3 minutes or less.`,
      severity: longSessions.length ? 'notice' : 'info',
      observed: longSessions.length > 0,
      signals: longSessions.length
        ? longSessions.slice(0, 3).map((span) => ({
            label: span.id,
            detail: `${Math.round(span.wallSeconds / 60)} minutes from the first timestamp to the end of the last record. Longest gap ${Math.round(span.maxGapSeconds)}s.${usual ? ` Median of earlier sessions is ${Math.round(usual / 60)} minutes.` : ' Fewer than 4 earlier sessions, so this uses your chosen threshold rather than a personal median.'}`,
          }))
        : [{ label: 'Threshold', detail: `${prefs.distractionSessionMinutes} minutes, set in preferences` }],
      disclaimer: DISCLAIMER,
    },
    {
      id: 'rapid-switching',
      title: 'Content format changed several times in a short period',
      summary: switches >= 4
        ? `${switches} switches between formats happened within 2 minutes of the previous record, inside the same session.`
        : 'Fewer than 4 close format switches were found in this range.',
      severity: switches >= 4 ? 'notice' : 'info',
      observed: switches >= 4,
      signals: [{ label: 'Switches', detail: `${switches} format changes within 2 minutes, counted only inside a session` }],
      disclaimer: DISCLAIMER,
    },
    {
      id: 'shorts-returns',
      title: 'Shorts playback resumed after long-form video',
      summary: returns >= 2
        ? `On the recorded days, Shorts started again after long-form video ${returns} times.`
        : 'Fewer than 2 returns from long-form video to Shorts were found.',
      severity: returns >= 2 ? 'notice' : 'info',
      observed: returns >= 2,
      signals: [{ label: 'Returns', detail: `${returns} times a Shorts record followed a long-form record after at least one long-form play that day` }],
      disclaimer: DISCLAIMER,
    },
    {
      id: 'increasing-shorts',
      title: 'Short-form time is higher than the previous week',
      summary: rising
        ? `Average short-form time over the 7 days ending ${localDateKey(range.end)} is higher than the 7 days before that.`
        : 'This comparison needs short-form time in both the latest 7 days and the 7 days before them, plus a rise of more than 20%. That pattern was not met.',
      severity: rising ? 'notice' : 'info',
      observed: rising,
      signals: [
        { label: 'Latest 7-day average', detail: `${Math.round(recentAvg / 60)} minutes per day` },
        { label: 'Previous 7-day average', detail: `${Math.round(previousAvg / 60)} minutes per day` },
        { label: 'Scope', detail: 'Uses records outside the chart filter when the filter is shorter than 14 days.' },
      ],
      disclaimer: DISCLAIMER,
    },
    {
      id: 'priority-mismatch',
      title: 'Recorded time differs from the priorities you set',
      summary: priorityOff || overLimit
        ? 'At least one of your saved limits was passed by the records in this range.'
        : 'Education and career share, and the Shorts limit, were inside the thresholds you set for this range.',
      severity: priorityOff || overLimit ? 'notice' : 'info',
      observed: priorityOff || overLimit,
      signals: [
        {
          label: 'Education and career',
          detail: prefs.prioritizeEducationCareer
            ? `${Math.round(share * 100)}% of recorded time in this range. The notice appears under 25% when at least 10 minutes were recorded.`
            : 'The education and career priority is turned off.',
        },
        {
          label: 'Shorts limit',
          detail: `${Math.round(shortsSeconds / 60)} minutes recorded against ${prefs.dailyShortsLimitMinutes} minutes per day across ${rangeDays} day${rangeDays === 1 ? '' : 's'}.`,
        },
        {
          label: 'Categories involved',
          detail: events.length ? [...new Set(events.map((event) => CATEGORY_LABELS[event.category]))].join(', ') : 'No content records',
        },
      ],
      disclaimer: DISCLAIMER,
    },
  ]

  return {
    activeSeconds,
    shortsSeconds,
    longFormSeconds,
    sessionCount: spans.length,
    averageSessionSeconds: spans.length ? activeSeconds / spans.length : 0,
    shortsViewed: uniqueShorts.size,
    repeatedShortIds,
    formatSwitches: switches,
    scrollEvents: scrollEvents.length,
    scrollDistancePx: scrollEvents.reduce((sum, event) => sum + (event.scrollDistancePx || 0), 0),
    byHour: hours.map((bucket) => ({ hour: bucket.hour, minutes: Math.round((bucket.seconds / 60) * 10) / 10 })),
    shortsOverDailyBudget: overLimit,
    indicators,
  }
}
