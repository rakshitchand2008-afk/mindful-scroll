import { formatDuration, localDateKey } from './dates'
import { endOfLocalDay, startOfLocalDay } from './range'
import { analyzeAttention } from './attention'
import { summarize } from './metrics'
import { CATEGORY_LABELS, type ActivityEvent, type Preferences } from './types'

export type ReportPeriod = 'day' | 'week' | 'month'

export type Report = {
  period: ReportPeriod
  label: string
  start: string
  end: string
  totalSeconds: number
  shortsSeconds: number
  longFormSeconds: number
  productiveSeconds: number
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

export function buildReport(period: ReportPeriod, events: ActivityEvent[], prefs: Preferences, now: Date): Report {
  const bounds = periodBounds(period, now)
  const current = summarize(events, bounds, prefs, now)
  const previous = summarize(events, { start: bounds.previousStart, end: bounds.previousEnd }, prefs, now)
  const attention = analyzeAttention(events, bounds, prefs)
  const patterns = attention.indicators
    .filter((indicator) => indicator.observed)
    .map((indicator) => `${indicator.title}. ${indicator.summary}`)
  return {
    period,
    label: bounds.label,
    start: localDateKey(bounds.start),
    end: localDateKey(bounds.end),
    totalSeconds: current.totalSeconds,
    shortsSeconds: current.shortsSeconds,
    longFormSeconds: current.longFormSeconds,
    productiveSeconds: current.productiveSeconds,
    estimatedDistractionSeconds: current.estimatedDistractionSeconds,
    sessionCount: current.sessionCount,
    shortsViewed: current.shortsViewed,
    categories: current.byCategory.map((item) => ({ label: item.label, seconds: item.seconds })),
    patterns: patterns.length ? patterns : ['No attention indicators were triggered for this period.'],
    goal: prefs.intentionalGoal || 'No intentional browsing goal has been written yet.',
    comparisonNote: comparisonNote(current.totalSeconds, previous.totalSeconds),
    previousTotalSeconds: previous.totalSeconds,
  }
}

function csvCell(value: string | number): string {
  const text = String(value)
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

export function reportToCsv(report: Report, events: ActivityEvent[]): string {
  const summary = [
    ['section', 'field', 'value'],
    ['summary', 'period', report.label],
    ['summary', 'start', report.start],
    ['summary', 'end', report.end],
    ['summary', 'recorded time', formatDuration(report.totalSeconds)],
    ['summary', 'shorts', formatDuration(report.shortsSeconds)],
    ['summary', 'long form', formatDuration(report.longFormSeconds)],
    ['summary', 'productive', formatDuration(report.productiveSeconds)],
    ['summary', 'estimated distraction', report.estimatedDistractionSeconds == null ? 'not estimated' : formatDuration(report.estimatedDistractionSeconds)],
    ['summary', 'comparison', report.comparisonNote],
    ['summary', 'goal', report.goal],
  ]
  for (const category of report.categories) {
    summary.push(['category', category.label, String(category.seconds)])
  }
  const start = new Date(`${report.start}T00:00:00`).getTime()
  const end = new Date(`${report.end}T23:59:59.999`).getTime()
  const rows = events.filter((event) => {
    const time = new Date(event.timestamp).getTime()
    return time >= start && time <= end
  })
  const header = ['timestamp', 'title', 'channel', 'platform', 'format', 'category', 'seconds', 'session', 'source', 'explanation']
  const lines = [
    summary.map((row) => row.map(csvCell).join(',')).join('\n'),
    '',
    header.join(','),
    ...rows.map((event) => [
      event.timestamp,
      event.title,
      event.channel,
      event.platform,
      event.contentType,
      CATEGORY_LABELS[event.category],
      event.durationSeconds,
      event.sessionId,
      event.source,
      event.classification.explanation,
    ].map(csvCell).join(',')),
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
