import { mapExtensionState } from '@shared/activity-contract.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { coerceActivityEvent } from './contract'
import {
  CATEGORIES,
  defaultPreferences,
  defaultSettings,
  type Category,
  type ExtensionActivity,
  type ExtensionSession,
  type ImportedActivityData,
  type Preferences,
  type Settings,
} from './types'

const PAGE_SIZE = 1000
const MAX_CLOUD_RECORDS = 250_000

export type ConnectedDevice = {
  id: string
  name: string
  extensionVersion: string
  createdAt: string
  lastSeenAt: string | null
  revokedAt: string | null
  lastSuccessfulSyncAt: string | null
}

export type AccountPreferences = {
  preferences: Preferences
  settings: Pick<Settings, 'productUpdates' | 'interventionNotices'>
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The server returned malformed account preferences.')
  }
  return value as Record<string, unknown>
}

function categoryList(value: unknown, fallback: Category[]): Category[] {
  if (value === undefined) return fallback
  if (!Array.isArray(value) || value.some((entry) => !CATEGORIES.includes(entry as Category))) {
    throw new Error('The server returned invalid category preferences.')
  }
  return value as Category[]
}

function preferenceNumber(source: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
  const value = source[key]
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`The server returned an invalid ${key} preference.`)
  }
  return value
}

export async function loadAccountPreferences(client: SupabaseClient, userId: string): Promise<AccountPreferences | null> {
  const { data, error } = await client.from('user_preferences')
    .select('privacy_preferences,notification_preferences')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(`Could not load account preferences: ${error.message}`)
  if (!data) return null
  const privacy = record(data.privacy_preferences)
  const notifications = record(data.notification_preferences)
  const defaults = defaultPreferences()
  const interventions = privacy.interventions === undefined ? defaults.interventions : record(privacy.interventions)
  const boolean = (source: Record<string, unknown>, key: string, fallback: boolean) => {
    const value = source[key]
    if (value === undefined) return fallback
    if (typeof value !== 'boolean') throw new Error(`The server returned an invalid ${key} preference.`)
    return value
  }
  const goal = privacy.intentionalGoal
  if (goal !== undefined && (typeof goal !== 'string' || goal.length > 240)) {
    throw new Error('The server returned an invalid intentional goal.')
  }
  return {
    preferences: {
      preferredCategories: categoryList(privacy.preferredCategories, defaults.preferredCategories),
      reduceCategories: categoryList(privacy.reduceCategories, defaults.reduceCategories),
      prioritizeEducationCareer: boolean(privacy, 'prioritizeEducationCareer', defaults.prioritizeEducationCareer),
      dailyShortsLimitMinutes: preferenceNumber(privacy, 'dailyShortsLimitMinutes', defaults.dailyShortsLimitMinutes, 1, 1440),
      filteringEnabled: boolean(privacy, 'filteringEnabled', defaults.filteringEnabled),
      distractionSessionMinutes: preferenceNumber(privacy, 'distractionSessionMinutes', defaults.distractionSessionMinutes, 1, 1440),
      intentionalGoal: typeof goal === 'string' ? goal : defaults.intentionalGoal,
      interventions: {
        shortsStreak: boolean(interventions, 'shortsStreak', defaults.interventions.shortsStreak),
        shortsBudget: boolean(interventions, 'shortsBudget', defaults.interventions.shortsBudget),
        longSession: boolean(interventions, 'longSession', defaults.interventions.longSession),
        priorityMismatch: boolean(interventions, 'priorityMismatch', defaults.interventions.priorityMismatch),
      },
      snoozeMinutes: preferenceNumber(privacy, 'snoozeMinutes', defaults.snoozeMinutes, 1, 1440),
    },
    settings: {
      productUpdates: boolean(notifications, 'productUpdates', defaultSettings().productUpdates),
      interventionNotices: boolean(notifications, 'interventionNotices', defaultSettings().interventionNotices),
    },
  }
}

export async function saveAccountPreferences(
  client: SupabaseClient,
  userId: string,
  preferences: Preferences,
  settings: Pick<Settings, 'productUpdates' | 'interventionNotices'>,
): Promise<void> {
  const values = {
    privacy_preferences: preferences,
    notification_preferences: settings,
    updated_at: new Date().toISOString(),
  }
  const update = () => client.from('user_preferences')
    .update(values)
    .eq('user_id', userId)
    .select('user_id')
    .maybeSingle()
  const { data, error } = await update()
  if (error) throw new Error(`Could not save account preferences: ${error.message}`)
  if (data) return

  const { error: insertError } = await client.from('user_preferences').insert({ user_id: userId, ...values })
  if (!insertError) return
  if (insertError.code !== '23505') {
    throw new Error(`Could not save account preferences: ${insertError.message}`)
  }
  const { error: retryError } = await update()
  if (retryError) throw new Error(`Could not save account preferences: ${retryError.message}`)
}

function timestamp(value: unknown, nullable = false): number | null {
  if (value == null && nullable) return null
  if (typeof value !== 'string') throw new Error('The server returned a record with an invalid timestamp.')
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) throw new Error('The server returned a record with an invalid timestamp.')
  return parsed
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('The server returned a record with an invalid text field.')
  }
  return value
}

async function loadRows(
  client: SupabaseClient,
  table: 'activity_sessions' | 'activity_records',
  columns: string,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  for (let offset = 0; offset < MAX_CLOUD_RECORDS; offset += PAGE_SIZE) {
    const { data, error } = await client.from(table)
      .select(columns)
      .order('started_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    if (error) throw new Error(`Could not load synced ${table === 'activity_sessions' ? 'sessions' : 'activity'}: ${error.message}`)
    const page: Record<string, unknown>[] = []
    for (const value of data ?? []) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error(`The server returned malformed ${table === 'activity_sessions' ? 'session' : 'activity'} rows.`)
      }
      page.push(value)
    }
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
  throw new Error(`Synced ${table === 'activity_sessions' ? 'session' : 'activity'} data exceeds the ${MAX_CLOUD_RECORDS.toLocaleString()}-record dashboard limit. No rows were discarded; use the CSV export or contact support.`)
}

export async function loadCloudActivity(client: SupabaseClient): Promise<ImportedActivityData> {
  const [sessionRows, activityRows] = await Promise.all([
    loadRows(
      client,
      'activity_sessions',
      'id,schema_version,platform,started_at,ended_at,last_active_at,active_ms,updated_at',
    ),
    loadRows(
      client,
      'activity_records',
      'id,session_id,schema_version,platform,surface,content_id,playback_ms,started_at,ended_at,updated_at',
    ),
  ])
  const sessions: ExtensionSession[] = sessionRows.map((row) => {
    if (row.platform !== 'youtube' || Number(row.schema_version) !== 1) {
      throw new Error('The server returned a session with an unsupported schema or platform.')
    }
    return {
      id: text(row.id),
      schemaVersion: 1,
      platform: 'youtube',
      startedAt: timestamp(row.started_at)!,
      endedAt: timestamp(row.ended_at, true),
      lastActiveAt: timestamp(row.last_active_at)!,
      activeMs: Number(row.active_ms),
      updatedAt: timestamp(row.updated_at)!,
    }
  })
  const activities: ExtensionActivity[] = activityRows.map((row) => {
    if (row.platform !== 'youtube' || Number(row.schema_version) !== 1
      || (row.surface !== 'shorts' && row.surface !== 'watch')) {
      throw new Error('The server returned activity with an unsupported schema, platform, or format.')
    }
    return {
      id: text(row.id),
      schemaVersion: 1,
      sessionId: text(row.session_id),
      platform: 'youtube',
      surface: row.surface,
      contentId: text(row.content_id),
      playbackMs: Number(row.playback_ms),
      startedAt: timestamp(row.started_at)!,
      endedAt: timestamp(row.ended_at, true),
      updatedAt: timestamp(row.updated_at)!,
    }
  })
  for (const session of sessions) {
    if (!Number.isSafeInteger(session.activeMs) || session.activeMs < 0) {
      throw new Error('The server returned a session with an invalid active duration.')
    }
  }
  for (const activity of activities) {
    if (!Number.isSafeInteger(activity.playbackMs) || activity.playbackMs < 0
      || (activity.surface !== 'shorts' && activity.surface !== 'watch')) {
      throw new Error('The server returned an activity record with an invalid duration or format.')
    }
  }
  const mapped = mapExtensionState({ activities })
  if (!mapped.ok || mapped.skipped > 0) {
    throw new Error('The server returned activity that did not match the supported extension schema.')
  }
  const events = mapped.events.map((row) => coerceActivityEvent(row, 'extension'))
  if (events.some((result) => !result.ok)) {
    throw new Error('The server returned activity that could not be mapped for the dashboard.')
  }
  return {
    source: 'extension',
    sessions,
    activities,
    events: events.map((result) => result.ok ? result.event : null).filter((event) => event !== null),
  }
}

export async function loadConnectedDevices(client: SupabaseClient): Promise<ConnectedDevice[]> {
  const { data: devices, error } = await client.from('extension_devices')
    .select('id,device_name,extension_version,created_at,last_seen_at,revoked_at')
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Could not load connected devices: ${error.message}`)
  if (!devices?.length) return []
  const deviceIds = devices.map((device) => device.id)
  const { data: syncStates, error: syncError } = await client.from('sync_state')
    .select('device_id,last_successful_sync_at')
    .in('device_id', deviceIds)
  if (syncError) throw new Error(`Could not load device sync status: ${syncError.message}`)
  const syncByDevice = new Map((syncStates ?? []).map((row) => [row.device_id, row.last_successful_sync_at]))
  return devices.map((device) => ({
    id: device.id,
    name: device.device_name,
    extensionVersion: device.extension_version,
    createdAt: device.created_at,
    lastSeenAt: device.last_seen_at,
    revokedAt: device.revoked_at,
    lastSuccessfulSyncAt: syncByDevice.get(device.id) ?? null,
  }))
}

export async function createPairingChallenge(
  client: SupabaseClient,
  deviceName: string,
  dashboardUrl: string,
): Promise<{ code: string; expiresAt: string; pairingText: string }> {
  const { data, error } = await client.functions.invoke('pairing', {
    body: { action: 'create', deviceName },
  })
  if (error) throw new Error(`Could not create an extension pairing code: ${error.message}`)
  if (!data?.ok || typeof data.code !== 'string' || typeof data.expiresAt !== 'string') {
    throw new Error('The pairing service returned an invalid response.')
  }
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!supabaseUrl || !anonKey) throw new Error('Supabase is not configured for extension pairing.')
  const raw = new TextEncoder().encode(JSON.stringify({
    version: 1,
    code: data.code,
    expiresAt: data.expiresAt,
    deviceName: deviceName.trim().slice(0, 80) || 'Chrome extension',
    supabaseUrl,
    anonKey,
    dashboardUrl,
  }))
  const bytes = Array.from(raw, (byte) => String.fromCharCode(byte)).join('')
  const encoded = btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return { code: `MS1:${encoded}`, expiresAt: data.expiresAt, pairingText: `MS1:${encoded}` }
}

export async function revokeConnectedDevice(client: SupabaseClient, deviceId: string): Promise<void> {
  const { data, error } = await client.functions.invoke('pairing', {
    body: { action: 'revoke', deviceId },
  })
  if (error) throw new Error(`Could not revoke the extension device: ${error.message}`)
  if (!data?.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'The device could not be revoked.')
}

export async function deleteCloudAccount(client: SupabaseClient): Promise<void> {
  const { data, error } = await client.functions.invoke('delete-account', { body: {} })
  if (error) throw new Error(`Could not delete the cloud account: ${error.message}`)
  if (!data?.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'The cloud account could not be deleted.')
}
