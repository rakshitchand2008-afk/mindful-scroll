import { formatDuration, localDateKey } from './dates'
import { endOfLocalDay, startOfLocalDay } from './range'
import { analyzeAttention } from './attention'
import { summarize } from './metrics'
import { CATEGORY_LABELS, type ActivityEvent, type ExtensionActivity, type ExtensionSession, type Preferences } from './types'

export type ReportPeriod = 'day' | 'week' | 'month'

export type Report = {
  period: ReportPeriod
  label: string
  start: string
  end: string
  totalSeconds: number
  activeSeconds: number | null
  shortsSeconds: number
  longFormSeconds: number
  productiveSeconds: number | null
  estimatedDistractionSeconds: number | null
  sessionCount: number
  shortsViewed: number
  categories: { label: string; seconds: number }[]
  patterns: string[]
  goal: string
  comparisonNote: string
  previousTotalSeconds: number
}

function periodBounds(period: ReportPeriod, now: Date): { start: Date; end: Date; previousStart: Date; previousEnd: Date; label: string } {
  const end = endOfLocalDay(now)
  const start = startOfLocalDay(now)
  if (period === 'week') start.setDate(start.getDate() - 6)
  if (period === 'month') start.setDate(start.getDate() - 29)
  const length = end.getTime() - start.getTime()
  const previousEnd = new Date(start.getTime() - 1)
  const previousStart = new Date(previousEnd.getTime() - length)
  const label = period === 'day' ? 'Today' : period === 'week' ? 'Last 7 days' : 'Last 30 days'
  return { start, end, previousStart, previousEnd, label }
}

export function comparisonNote(current: number, previous: number): string {
  if (current === 0 && previous === 0) return 'No recorded time in this period or the one before it.'
  if (previous === 0) return 'The previous period has no recorded time, so a percentage change is not shown.'
  const pct = Math.round(((current - previous) / previous) * 100)
  const direction = pct > 0 ? `${pct}% more` : pct < 0 ? `${Math.abs(pct)}% less` : 'the same amount of'
  return `${direction} recorded time than the previous period.`
}

export function buildReport(
  period: ReportPeriod,
  events: ActivityEvent[],
  prefs: Preferences,
  now: Date,
  extensionSessions?: ExtensionSession[],
  extensionActivities?: ExtensionActivity[],
): Report {
  const bounds = periodBounds(period, now)
  const current = summarize(events, bounds, prefs, now)
  const previous = summarize(events, { start: bounds.previousStart, end: bounds.previousEnd }, prefs, now)
  const attention = analyzeAttention(events, bounds, prefs)
  const isExtension = extensionSessions !== undefined && extensionActivities !== undefined
  const selectedActivities = (extensionActivities ?? []).filter((activity) =>
    activity.startedAt >= bounds.start.getTime() && activity.startedAt <= bounds.end.getTime())
  const shortsPlaybackSeconds = selectedActivities
    .filter((activity) => activity.surface === 'shorts')
    .reduce((total, activity) => total + activity.playbackMs / 1000, 0)
  const longFormPlaybackSeconds = selectedActivities
    .filter((activity) => activity.surface === 'watch')
    .reduce((total, activity) => total + activity.playbackMs / 1000, 0)
  const playbackSeconds = shortsPlaybackSeconds + longFormPlaybackSeconds
  const selectedSessions = (extensionSessions ?? []).filter((session) =>
    session.startedAt >= bounds.start.getTime() && session.startedAt <= bounds.end.getTime())
  const previousPlaybackSeconds = (extensionActivities ?? [])
    .filter((activity) => activity.startedAt >= bounds.previousStart.getTime() && activity.startedAt <= bounds.previousEnd.getTime())
    .reduce((total, activity) => total + activity.playbackMs / 1000, 0)
  const patterns = attention.indicators
    .filter((indicator) => indicator.observed)
    .map((indicator) => `${indicator.title}. ${indicator.summary}`)
  return {
    period,
    label: bounds.label,
    start: localDateKey(bounds.start),
    end: localDateKey(bounds.end),
    totalSeconds: isExtension ? playbackSeconds : current.totalSeconds,
    activeSeconds: extensionSessions
      ? selectedSessions.reduce((total, session) => total + session.activeMs / 1000, 0)
      : null,
    shortsSeconds: isExtension ? shortsPlaybackSeconds : current.shortsSeconds,
    longFormSeconds: isExtension ? longFormPlaybackSeconds : current.longFormSeconds,
    productiveSeconds: isExtension ? null : current.productiveSeconds,
    estimatedDistractionSeconds: isExtension ? null : current.estimatedDistractionSeconds,
    sessionCount: extensionSessions ? selectedSessions.length : current.sessionCount,
    shortsViewed: isExtension
      ? new Set(selectedActivities.filter((activity) => activity.surface === 'shorts' && activity.playbackMs >= 1000).map((activity) => activity.contentId)).size
      : current.shortsViewed,
    categories: isExtension
      ? playbackSeconds > 0 ? [{ label: 'Unclassified', seconds: playbackSeconds }] : []
      : current.byCategory.map((item) => ({
          label: events.some((event) => event.source === 'extension') && item.label === CATEGORY_LABELS.other ? 'Unclassified' : item.label,
          seconds: item.seconds,
      })),
    patterns: isExtension
      ? ['Sequence-based patterns are unavailable because extension playback is aggregated by video and session.']
      : patterns.length ? patterns : ['No attention indicators were triggered for this period.'],
    goal: prefs.intentionalGoal || 'No intentional browsing goal has been written yet.',
    comparisonNote: comparisonNote(
      isExtension ? playbackSeconds : current.totalSeconds,
      isExtension ? previousPlaybackSeconds : previous.totalSeconds,
    ),
    previousTotalSeconds: isExtension ? previousPlaybackSeconds : previous.totalSeconds,
  }
}

function csvCell(value: string | number): string {
  const text = String(value)
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

export function reportToCsv(report: Report, events: ActivityEvent[], extensionActivities?: ExtensionActivity[]): string {
  const summary = [
    ['section', 'field', 'value'],
    ['summary', 'period', report.label],
    ['summary', 'start', report.start],
    ['summary', 'end', report.end],
    ['summary', report.activeSeconds === null ? 'recorded time' : 'playback time', formatDuration(report.totalSeconds)],
    ['summary', 'shorts', formatDuration(report.shortsSeconds)],
    ['summary', 'long form', formatDuration(report.longFormSeconds)],
    ['summary', 'productive', report.productiveSeconds === null ? 'not classified' : formatDuration(report.productiveSeconds)],
    ['summary', 'estimated distraction', report.estimatedDistractionSeconds == null ? 'not estimated' : formatDuration(report.estimatedDistractionSeconds)],
    ['summary', 'comparison', report.comparisonNote],
    ['summary', 'goal', report.goal],
  ]
  if (report.activeSeconds !== null) {
    summary.splice(5, 0, ['summary', 'active YouTube session time', formatDuration(report.activeSeconds)])
  }
  for (const category of report.categories) {
    summary.push(['category', category.label, String(category.seconds)])
  }
  const start = new Date(`${report.start}T00:00:00`).getTime()
  const end = new Date(`${report.end}T23:59:59.999`).getTime()
  const rows = events.filter((event) => {
    const time = new Date(event.timestamp).getTime()
    return time >= start && time <= end
  })
  const activitiesById = new Map((extensionActivities ?? []).map((activity) => [activity.id, activity]))
  const header = ['timestamp', 'title', 'channel', 'platform', 'format', 'category', 'seconds', 'playback_ms', 'session', 'source', 'explanation']
  const lines = [
    summary.map((row) => row.map(csvCell).join(',')).join('\n'),
    '',
    header.join(','),
    ...rows.map((event) => {
      const activity = activitiesById.get(event.id)
      return [
        event.timestamp,
        activity ? event.contentType === 'shorts' ? 'Shorts video' : 'Long-form video' : event.title,
        event.channel,
        event.platform,
        event.contentType,
        event.source === 'extension' ? 'Unclassified' : CATEGORY_LABELS[event.category],
        activity ? activity.playbackMs / 1000 : event.durationSeconds,
        activity ? activity.playbackMs : event.durationSeconds * 1000,
        event.sessionId,
        event.source,
        event.classification.explanation,
      ].map(csvCell).join(',')
    }),
  ]
  return lines.join('\n')
}

export function downloadText(filename: string, contents: string, type = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([contents], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
