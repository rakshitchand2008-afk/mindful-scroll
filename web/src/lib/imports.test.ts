import { describe, expect, it } from 'vitest'
import { importActivityPayload } from './contract'
import { applyImportedData, mergeSyncedActivity } from './imports'
import type { ActivityEvent, ImportedActivityData } from './types'

const session = {
  id: 'session-one',
  schemaVersion: 1 as const,
  platform: 'youtube' as const,
  startedAt: Date.parse('2026-12-01T10:00:00.000Z'),
  endedAt: Date.parse('2026-12-01T10:02:00.000Z'),
  lastActiveAt: Date.parse('2026-12-01T10:02:00.000Z'),
  activeMs: 90_000,
  updatedAt: Date.parse('2026-12-01T10:02:00.000Z'),
}

const activity = {
  id: 'activity-one',
  schemaVersion: 1 as const,
  sessionId: session.id,
  platform: 'youtube' as const,
  surface: 'shorts' as const,
  contentId: 'video-one',
  playbackMs: 12_345,
  startedAt: session.startedAt,
  endedAt: session.endedAt,
  updatedAt: session.endedAt,
}

function payload() {
  return {
    application: 'Mind Scroll',
    schemaVersion: 1,
    exportedAt: '2026-12-05T19:00:00.000Z',
    extensionVersion: '0.2.0',
    sessions: [session],
    activities: [activity],
  }
}

function asImported(events: ActivityEvent[] = []): ImportedActivityData {
  return { source: 'extension', events, sessions: [session], activities: [activity] }
}

describe('extension JSON imports', () => {
  it('maps a valid versioned export without inventing video metadata', () => {
    const result = importActivityPayload(payload())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.origin).toBe('extension-export')
    expect(result.events[0].title).toBe('Shorts video')
    expect(result.events[0].category).toBe('other')
    expect(result.extensionData?.activities[0].playbackMs).toBe(12_345)
    expect(result.extensionData?.sessions[0].activeMs).toBe(90_000)
  })

  it('rejects unsupported versions, malformed timestamps, negative durations, and missing session references', () => {
    expect(importActivityPayload({ ...payload(), schemaVersion: 2 }).ok).toBe(false)
    expect(importActivityPayload({ ...payload(), sessions: [{ ...session, startedAt: Number.NaN }] }).ok).toBe(false)
    expect(importActivityPayload({ ...payload(), sessions: [{ ...session, activeMs: -1 }] }).ok).toBe(false)
    expect(importActivityPayload({ ...payload(), activities: [{ ...activity, sessionId: 'missing' }] }).ok).toBe(false)
  })

  it('merges by stable ID idempotently and uses incoming records on conflicts', () => {
    const existing = asImported()
    const first = applyImportedData(existing, asImported(), 'merge')
    expect(first.data.sessions).toHaveLength(1)
    expect(first.data.activities).toHaveLength(1)
    expect(first.skipped).toBe(2)

    const update = asImported()
    update.sessions = [{ ...session, activeMs: 99_000 }]
    const conflict = applyImportedData(existing, update, 'merge')
    expect(conflict.updated.sessions).toBe(1)
    expect(conflict.data.sessions[0].activeMs).toBe(99_000)
  })

  it('keeps a user category correction when refreshed synced measurements update', () => {
    const mapped = importActivityPayload(payload())
    if (!mapped.ok) throw new Error('Expected the fixture export to be valid.')
    const corrected = {
      ...mapped.events[0],
      category: 'education' as const,
      classification: { ...mapped.events[0].classification, method: 'user' as const, userCorrected: true },
    }
    const refreshed = {
      ...asImported([mapped.events[0]]),
      events: [{ ...mapped.events[0], durationSeconds: mapped.events[0].durationSeconds + 1 }],
    }
    const merged = mergeSyncedActivity(asImported([corrected]), refreshed)
    expect(merged.events[0].durationSeconds).toBe(mapped.events[0].durationSeconds + 1)
    expect(merged.events[0].category).toBe('education')
    expect(merged.events[0].classification.userCorrected).toBe(true)
  })

  it('replace changes only the imported dataset and never mutates the previous one', () => {
    const existing = asImported()
    const replacement = { source: 'events' as const, events: [], sessions: [], activities: [] }
    const result = applyImportedData(existing, replacement, 'replace')
    expect(result.data).toEqual(replacement)
    expect(existing.sessions).toHaveLength(1)
    expect(existing.activities).toHaveLength(1)
  })
})
