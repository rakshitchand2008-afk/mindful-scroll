import { eachLocalDay, inRange, startOfLocalDay } from './range'
import { localDateKey } from './dates'
import {
  CATEGORY_LABELS,
  PRODUCTIVE_CORE,
  type ActivityEvent,
  type Category,
  type Preferences,
} from './types'

export type DayBucket = {
  date: string
  label: string
  shortsMinutes: number
  longFormMinutes: number
  totalMinutes: number
}

export type Summary = {
  totalSeconds: number
  youtubeSeconds: number
  shortsSeconds: number
  longFormSeconds: number
  shortsViewed: number
  sessionCount: number
  averageSessionSeconds: number
  productiveSeconds: number
  estimatedDistractionSeconds: number | null
  distractionBasis: string
  shortsTodaySeconds: number
  shortsLimitSeconds: number
  byDay: DayBucket[]
  byCategory: { category: Category; label: string; seconds: number }[]
  recent: ActivityEvent[]
}

function isView(event: ActivityEvent): boolean {
  return event.eventType === 'content_view'
}

function minutes(seconds: number): number {
  return Math.round((seconds / 60) * 10) / 10
}

export function productiveCategories(prefs: Preferences): Set<Category> {
  const categories = new Set<Category>(PRODUCTIVE_CORE)
  for (const category of prefs.preferredCategories) categories.add(category)
  for (const category of prefs.reduceCategories) categories.delete(category)
  return categories
}

export function summarize(
  events: ActivityEvent[],
  range: { start: Date; end: Date },
  prefs: Preferences,
  now: Date,
): Summary {
  const views = events.filter(isView)
  const inWindow = views.filter((event) => inRange(event.timestamp, range.start, range.end))
  const productive = productiveCategories(prefs)

  let totalSeconds = 0
  let youtubeSeconds = 0
  let shortsSeconds = 0
  let longFormSeconds = 0
  let productiveSeconds = 0
  let reduceSeconds = 0
  const shortsIds = new Set<string>()
  const sessionSeconds = new Map<string, number>()
  const categorySeconds = new Map<Category, number>()

  for (const event of inWindow) {
    totalSeconds += event.durationSeconds
    if (event.platform === 'youtube') youtubeSeconds += event.durationSeconds
    if (event.contentType === 'shorts') {
      shortsSeconds += event.durationSeconds
      if (event.durationSeconds >= 1) shortsIds.add(event.contentId)
    }
    if (event.contentType === 'long_form') longFormSeconds += event.durationSeconds
    if (productive.has(event.category)) productiveSeconds += event.durationSeconds
    if (prefs.reduceCategories.includes(event.category)) reduceSeconds += event.durationSeconds
    sessionSeconds.set(event.sessionId, (sessionSeconds.get(event.sessionId) || 0) + event.durationSeconds)
    categorySeconds.set(event.category, (categorySeconds.get(event.category) || 0) + event.durationSeconds)
  }

  const sessionTotals = [...sessionSeconds.values()]
  const averageSessionSeconds = sessionTotals.length
    ? sessionTotals.reduce((sum, value) => sum + value, 0) / sessionTotals.length
    : 0

  const todayKey = localDateKey(now)
  const shortsTodaySeconds = views
    .filter((event) => event.contentType === 'shorts' && localDateKey(new Date(event.timestamp)) === todayKey)
    .reduce((sum, event) => sum + event.durationSeconds, 0)

  const days = eachLocalDay(range.start, range.end)
  const byDay = days.map((day) => {
    const key = localDateKey(day)
    let shorts = 0
    let longForm = 0
    for (const event of inWindow) {
      if (localDateKey(new Date(event.timestamp)) !== key) continue
      if (event.contentType === 'shorts') shorts += event.durationSeconds
      if (event.contentType === 'long_form') longForm += event.durationSeconds
    }
    const label = days.length <= 7
      ? day.toLocaleDateString(undefined, { weekday: 'short' })
      : day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    return {
      date: key,
      label,
      shortsMinutes: minutes(shorts),
      longFormMinutes: minutes(longForm),
      totalMinutes: minutes(shorts + longForm),
    }
  })

  const byCategory = [...categorySeconds.entries()]
    .map(([category, seconds]) => ({ category, label: CATEGORY_LABELS[category], seconds }))
    .sort((a, b) => b.seconds - a.seconds)

  const recent = [...inWindow].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 8)

  const estimatedDistractionSeconds = prefs.reduceCategories.length === 0 ? null : reduceSeconds
  const distractionBasis = prefs.reduceCategories.length === 0
    ? 'No distraction estimate yet. Choose categories to reduce and this total will sum recorded time in those categories.'
    : `Estimated from recorded time in ${prefs.reduceCategories.map((category) => CATEGORY_LABELS[category]).join(', ')}. Short-form time is counted here only when its category is on that list.`

  return {
    totalSeconds,
    youtubeSeconds,
    shortsSeconds,
    longFormSeconds,
    shortsViewed: shortsIds.size,
    sessionCount: sessionTotals.length,
    averageSessionSeconds,
    productiveSeconds,
    estimatedDistractionSeconds,
    distractionBasis,
    shortsTodaySeconds,
    shortsLimitSeconds: Math.max(0, prefs.dailyShortsLimitMinutes) * 60,
    byDay,
    byCategory,
    recent,
  }
}

export function sessionDurations(events: ActivityEvent[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const event of events) {
    if (!isView(event)) continue
    totals.set(event.sessionId, (totals.get(event.sessionId) || 0) + event.durationSeconds)
  }
  return totals
}

export function isSameLocalDay(iso: string, day: Date): boolean {
  return localDateKey(new Date(iso)) === localDateKey(startOfLocalDay(day))
}
