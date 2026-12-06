import { describe, expect, it } from 'vitest'
import { defaultPreferences, type ActivityEvent, type ExtensionActivity, type ExtensionSession } from './types'
import { buildReport, reportToCsv } from './reports'

const now = new Date(2026, 11, 5, 15, 0, 0)
const startedAt = new Date(2026, 11, 5, 10, 0, 0)

const session: ExtensionSession = {
  id: 'report-session',
  schemaVersion: 1,
  platform: 'youtube',
  startedAt: startedAt.getTime(),
  endedAt: startedAt.getTime() + 120_000,
  lastActiveAt: startedAt.getTime() + 120_000,
  activeMs: 90_000,
  updatedAt: startedAt.getTime() + 120_000,
}

const activity: ExtensionActivity = {
  id: 'report-activity',
  schemaVersion: 1,
  sessionId: session.id,
  platform: 'youtube',
  surface: 'shorts',
  contentId: 'short-id',
  playbackMs: 12_345,
  startedAt: startedAt.getTime(),
  endedAt: startedAt.getTime() + 12_345,
  updatedAt: startedAt.getTime() + 12_345,
}

const event: ActivityEvent = {
  id: activity.id,
  timestamp: new Date(activity.startedAt).toISOString(),
  platform: 'youtube',
  contentType: 'shorts',
  contentId: activity.contentId,
  title: 'Shorts video',
  channel: '',
  category: 'other',
  durationSeconds: 12,
  sessionId: session.id,
  eventType: 'content_view',
  source: 'extension',
  classification: {
    confidence: 0.2,
    method: 'import',
    explanation: 'No metadata was present.',
    userCorrected: false,
  },
  scrollDistancePx: null,
}

describe('extension reports', () => {
  it('keeps active session time separate from exact playback and exports both', () => {
    const report = buildReport('week', [event], defaultPreferences(), now, [session], [activity])
    expect(report.activeSeconds).toBe(90)
    expect(report.totalSeconds).toBe(12.345)
    expect(report.sessionCount).toBe(1)
    expect(report.productiveSeconds).toBeNull()
    expect(report.categories[0].label).toBe('Unclassified')

    const csv = reportToCsv(report, [event], [activity])
    expect(csv).toContain('active YouTube session time,1m')
    expect(csv).toContain('playback_ms')
    expect(csv).toContain('12345')
    expect(csv).toContain('Unclassified')
  })
})
