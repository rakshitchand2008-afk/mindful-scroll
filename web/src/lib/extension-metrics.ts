import { eachLocalDay, inRange } from './range'
import { localDateKey } from './dates'
import type { ExtensionActivity, ExtensionSession } from './types'

export type ExtensionMetrics = {
  activeSeconds: number
  playbackSeconds: number
  shortsPlaybackSeconds: number
  longFormPlaybackSeconds: number
  sessionCount: number
  averageSessionActiveSeconds: number
  dailyActive: { date: string; label: string; minutes: number }[]
  coverageStart: string | null
  coverageEnd: string | null
}

export function summarizeExtensionData(
  sessions: ExtensionSession[],
  activities: ExtensionActivity[],
  range: { start: Date; end: Date },
): ExtensionMetrics {
  const selectedSessions = sessions.filter((session) => inRange(new Date(session.startedAt).toISOString(), range.start, range.end))
  const selectedActivities = activities.filter((activity) => inRange(new Date(activity.startedAt).toISOString(), range.start, range.end))
  const activeMs = selectedSessions.reduce((total, session) => total + session.activeMs, 0)
  let shortsPlaybackMs = 0
  let longFormPlaybackMs = 0
  for (const activity of selectedActivities) {
    if (activity.surface === 'shorts') shortsPlaybackMs += activity.playbackMs
    else longFormPlaybackMs += activity.playbackMs
  }

  const dailyActive = eachLocalDay(range.start, range.end).map((day) => {
    const date = localDateKey(day)
    const milliseconds = selectedSessions
      .filter((session) => localDateKey(new Date(session.startedAt)) === date)
      .reduce((total, session) => total + session.activeMs, 0)
    return {
      date,
      label: day.toLocaleDateString(undefined, { weekday: 'short' }),
      minutes: Math.round(milliseconds / 60_000 * 10) / 10,
    }
  })

  const timestamps = [
    ...sessions.map((session) => session.startedAt),
    ...activities.map((activity) => activity.startedAt),
  ].sort((a, b) => a - b)

  return {
    activeSeconds: activeMs / 1000,
    playbackSeconds: (shortsPlaybackMs + longFormPlaybackMs) / 1000,
    shortsPlaybackSeconds: shortsPlaybackMs / 1000,
    longFormPlaybackSeconds: longFormPlaybackMs / 1000,
    sessionCount: selectedSessions.length,
    averageSessionActiveSeconds: selectedSessions.length ? activeMs / 1000 / selectedSessions.length : 0,
    dailyActive,
    coverageStart: timestamps.length ? new Date(timestamps[0]).toISOString() : null,
    coverageEnd: timestamps.length ? new Date(timestamps[timestamps.length - 1]).toISOString() : null,
  }
}
