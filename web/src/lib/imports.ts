import type { ImportedActivityData } from './types'

export type ImportStrategy = 'merge' | 'replace'

function upsertById<T extends { id: string }>(existing: T[], incoming: T[]) {
  const rows = new Map(existing.map((row) => [row.id, row]))
  let added = 0
  let updated = 0
  let skipped = 0
  for (const row of incoming) {
    const previous = rows.get(row.id)
    if (!previous) {
      rows.set(row.id, row)
      added += 1
    } else if (JSON.stringify(previous) === JSON.stringify(row)) {
      skipped += 1
    } else {
      rows.set(row.id, row)
      updated += 1
    }
  }
  return { rows: [...rows.values()], added, updated, skipped }
}

export function applyImportedData(
  existing: ImportedActivityData | null,
  incoming: ImportedActivityData,
  strategy: ImportStrategy,
) {
  const base = existing ?? { source: 'events' as const, events: [], sessions: [], activities: [] }
  const eventMerge = strategy === 'replace'
    ? { rows: incoming.events, added: incoming.events.length, updated: 0, skipped: 0 }
    : upsertById(base.events, incoming.events)
  const sessionMerge = strategy === 'replace'
    ? { rows: incoming.sessions, added: incoming.sessions.length, updated: 0, skipped: 0 }
    : upsertById(base.sessions, incoming.sessions)
  const activityMerge = strategy === 'replace'
    ? { rows: incoming.activities, added: incoming.activities.length, updated: 0, skipped: 0 }
    : upsertById(base.activities, incoming.activities)

  return {
    data: {
      source: incoming.source === 'extension' || (strategy === 'merge' && base.source === 'extension')
        ? 'extension' as const
        : 'events' as const,
      events: eventMerge.rows,
      sessions: sessionMerge.rows,
      activities: activityMerge.rows,
    },
    added: {
      events: eventMerge.added,
      sessions: sessionMerge.added,
      activities: activityMerge.added,
    },
    updated: {
      events: eventMerge.updated,
      sessions: sessionMerge.updated,
      activities: activityMerge.updated,
    },
    skipped: eventMerge.skipped + sessionMerge.skipped + activityMerge.skipped,
  }
}

export function mergeSyncedActivity(
  existing: ImportedActivityData | null,
  incoming: ImportedActivityData,
): ImportedActivityData {
  const corrected = new Map(
    (existing?.events ?? [])
      .filter((event) => event.classification.userCorrected)
      .map((event) => [event.id, event]),
  )
  const preserved = {
    ...incoming,
    events: incoming.events.map((event) => {
      const previous = corrected.get(event.id)
      return previous
        ? { ...event, category: previous.category, classification: previous.classification }
        : event
    }),
  }
  return applyImportedData(existing, preserved, 'merge').data
}
