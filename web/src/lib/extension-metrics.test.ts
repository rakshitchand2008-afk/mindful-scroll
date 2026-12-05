import { describe, expect, it } from 'vitest'
import { summarizeExtensionData } from './extension-metrics'
import type { ExtensionActivity, ExtensionSession } from './types'

const start = new Date('2026-12-01T10:00:00.000Z')

const sessions: ExtensionSession[] = [
  {
    id: 'session-one',
    schemaVersion: 1,
    platform: 'youtube',
    startedAt: start.getTime(),
    endedAt: start.getTime() + 120_000,
    lastActiveAt: start.getTime() + 120_000,
    activeMs: 90_000,
    updatedAt: start.getTime() + 120_000,
  },
  {
    id: 'session-two',
    schemaVersion: 1,
    platform: 'youtube',
    startedAt: new Date('2026-12-02T10:00:00.000Z').getTime(),
    endedAt: new Date('2026-12-02T10:01:00.000Z').getTime(),
    lastActiveAt: new Date('2026-12-02T10:01:00.000Z').getTime(),
    activeMs: 30_000,
    updatedAt: new Date('2026-12-02T10:01:00.000Z').getTime(),
  },
]

const activities: ExtensionActivity[] = [
  {
    id: 'short-activity',
    schemaVersion: 1,
    sessionId: 'session-one',
    platform: 'youtube',
    surface: 'shorts',
    contentId: 'short-id',
    playbackMs: 12_500,
    startedAt: start.getTime(),
    endedAt: start.getTime() + 12_500,
    updatedAt: start.getTime() + 12_500,
  },
  {
    id: 'watch-activity',
    schemaVersion: 1,
    sessionId: 'session-one',
    platform: 'youtube',
    surface: 'watch',
    contentId: 'video-id',
    playbackMs: 60_000,
    startedAt: start.getTime(),
    endedAt: start.getTime() + 60_000,
    updatedAt: start.getTime() + 60_000,
  },
]

describe('summarizeExtensionData', () => {
  it('keeps session-active and content-playback time separate and filters by date', () => {
    const result = summarizeExtensionData(sessions, activities, {
      start,
      end: new Date('2026-12-01T23:59:59.999Z'),
    })

    expect(result.activeSeconds).toBe(90)
    expect(result.playbackSeconds).toBe(72.5)
    expect(result.shortsPlaybackSeconds).toBe(12.5)
    expect(result.longFormPlaybackSeconds).toBe(60)
    expect(result.sessionCount).toBe(1)
    expect(result.averageSessionActiveSeconds).toBe(90)
    expect(result.dailyActive[0].minutes).toBe(1.5)
    expect(result.coverageStart).toBe(start.toISOString())
  })

  it('returns zero metrics for an empty imported dataset', () => {
    const result = summarizeExtensionData([], [], { start, end: start })
    expect(result.activeSeconds).toBe(0)
    expect(result.playbackSeconds).toBe(0)
    expect(result.sessionCount).toBe(0)
    expect(result.coverageStart).toBeNull()
  })
})
