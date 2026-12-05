import { mapExtensionState, validateActivityEvent } from '@shared/activity-contract.js'
import type { ActivityEvent, Category, ClassificationMethod, ContentFormat, DataSource, EventType, Platform } from './types'
import { CATEGORIES } from './types'

const SOURCES: DataSource[] = ['demo', 'extension', 'manual', 'import']
const METHODS: ClassificationMethod[] = ['rules', 'user', 'import']

function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value)
}

export function coerceActivityEvent(
  input: unknown,
  source: DataSource = 'extension',
): { ok: true; event: ActivityEvent } | { ok: false; reason: string } {
  const result = validateActivityEvent(input)
  if (!result.ok) return result
  const raw = result.event
  if (!isCategory(raw.category)) return { ok: false, reason: 'category' }
  const classification = raw.classification
  if (!classification || typeof classification !== 'object') return { ok: false, reason: 'classification' }
  const record = classification as Record<string, unknown>
  const method = record.method
  if (typeof method !== 'string' || !METHODS.includes(method as ClassificationMethod)) {
    return { ok: false, reason: 'classification' }
  }
  if (!SOURCES.includes(source)) return { ok: false, reason: 'source' }

  return {
    ok: true,
    event: {
      id: String(raw.id),
      timestamp: String(raw.timestamp),
      platform: raw.platform as Platform,
      contentType: raw.contentType as ContentFormat,
      contentId: String(raw.contentId),
      title: String(raw.title),
      channel: String(raw.channel),
      category: raw.category,
      durationSeconds: Number(raw.durationSeconds),
      sessionId: String(raw.sessionId),
      eventType: raw.eventType as EventType,
      source,
      classification: {
        confidence: Number(record.confidence),
        method: method as ClassificationMethod,
        explanation: String(record.explanation),
        userCorrected: record.userCorrected === true,
      },
      scrollDistancePx: raw.scrollDistancePx == null ? null : Number(raw.scrollDistancePx),
    },
  }
}

export function importActivityPayload(input: unknown): {
  ok: true
  events: ActivityEvent[]
  skipped: number
  origin: 'events' | 'extension-state'
} | { ok: false; reason: string } {
  const extension = mapExtensionState(input)
  if (extension.ok && extension.events.length > 0) {
    const events: ActivityEvent[] = []
    for (const row of extension.events) {
      const coerced = coerceActivityEvent(row, 'import')
      if (coerced.ok) events.push(coerced.event)
    }
    return { ok: true, events, skipped: extension.skipped, origin: 'extension-state' }
  }

  const list = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray((input as { events?: unknown }).events)
      ? (input as { events: unknown[] }).events
      : null
  if (!list) return { ok: false, reason: extension.reason || 'shape' }
  if (list.length > 5000) return { ok: false, reason: 'too-many' }

  const events: ActivityEvent[] = []
  let skipped = 0
  for (const row of list) {
    const coerced = coerceActivityEvent(row, 'import')
    if (!coerced.ok) {
      skipped += 1
      continue
    }
    events.push(coerced.event)
  }
  if (events.length === 0) return { ok: false, reason: 'empty' }
  return { ok: true, events, skipped, origin: 'events' }
}
