import { validateActivityExport } from '../../../shared/activity-contract.js'
import {
  createAdminClient,
  getSupabaseCredentials,
  handleOptions,
  jsonResponse,
  randomHex,
  requestJson,
  sha256,
} from '../_shared/http.ts'

type ExportPayload = {
  extensionVersion: string
  sessions: Array<Record<string, unknown>>
  activities: Array<Record<string, unknown>>
}

async function findCredential(admin: ReturnType<typeof createAdminClient>, tokenHash: string) {
  const active = await admin.from('extension_device_credentials')
    .select('device_id, token_hash, previous_token_hash, previous_valid_until')
    .eq('token_hash', tokenHash)
    .maybeSingle()
  if (active.error) throw new Error('credential_lookup_failed')
  if (active.data) return active.data

  const previous = await admin.from('extension_device_credentials')
    .select('device_id, token_hash, previous_token_hash, previous_valid_until')
    .eq('previous_token_hash', tokenHash)
    .gt('previous_valid_until', new Date().toISOString())
    .maybeSingle()
  if (previous.error) throw new Error('credential_lookup_failed')
  return previous.data
}

Deno.serve(async (request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405)
  try {
    const { url, serviceKey } = getSupabaseCredentials()
    const admin = createAdminClient(url, serviceKey)
    const token = request.headers.get('authorization')?.match(/^Bearer\s+([0-9a-f]{64})$/i)?.[1]
    if (!token) return jsonResponse({ error: 'device_authentication_required' }, 401)

    const credential = await findCredential(admin, await sha256(token.toLowerCase()))
    if (!credential) return jsonResponse({ error: 'device_authentication_failed' }, 401)
    const { data: device, error: deviceError } = await admin.from('extension_devices')
      .select('id, user_id, revoked_at')
      .eq('id', credential.device_id)
      .maybeSingle()
    if (deviceError || !device || device.revoked_at) {
      return jsonResponse({ error: 'device_revoked_or_missing' }, 401)
    }

    const body = await requestJson(request)
    const validation = validateActivityExport(body)
    if (!validation.ok) return jsonResponse({ error: 'invalid_payload', reason: validation.reason }, 400)
    const payload = validation.payload as ExportPayload
    const sessions = payload.sessions.map((session) => ({
      user_id: device.user_id,
      id: session.id,
      device_id: device.id,
      schema_version: 1,
      platform: 'youtube',
      started_at: new Date(Number(session.startedAt)).toISOString(),
      ended_at: session.endedAt === null ? null : new Date(Number(session.endedAt)).toISOString(),
      last_active_at: new Date(Number(session.lastActiveAt)).toISOString(),
      active_ms: session.activeMs,
      updated_at: new Date(Number(session.updatedAt)).toISOString(),
    }))
    const activities = payload.activities.map((activity) => ({
      user_id: device.user_id,
      id: activity.id,
      device_id: device.id,
      session_id: activity.sessionId,
      schema_version: 1,
      platform: 'youtube',
      surface: activity.surface,
      content_id: activity.contentId,
      playback_ms: activity.playbackMs,
      started_at: new Date(Number(activity.startedAt)).toISOString(),
      ended_at: activity.endedAt === null ? null : new Date(Number(activity.endedAt)).toISOString(),
      updated_at: new Date(Number(activity.updatedAt)).toISOString(),
    }))

    if (sessions.length) {
      const { error } = await admin.from('activity_sessions')
        .upsert(sessions, { onConflict: 'user_id,id' })
      if (error) {
        console.error('session sync upsert failed', error.code)
        return jsonResponse({ error: 'session_sync_failed', retryable: true }, 503)
      }
    }
    if (activities.length) {
      const { error } = await admin.from('activity_records')
        .upsert(activities, { onConflict: 'user_id,id' })
      if (error) {
        console.error('activity sync upsert failed', error.code)
        return jsonResponse({ error: 'activity_sync_failed', retryable: true }, 503)
      }
    }

    const syncedAt = new Date().toISOString()
    const maxUpdatedAt = Math.max(
      ...payload.sessions.map((row) => Number(row.updatedAt)),
      ...payload.activities.map((row) => Number(row.updatedAt)),
      0,
    )
    const { error: deviceUpdateError } = await admin.from('extension_devices')
      .update({ extension_version: payload.extensionVersion, last_seen_at: syncedAt })
      .eq('id', device.id)
      .is('revoked_at', null)
    if (deviceUpdateError) {
      console.error('device activity update failed', deviceUpdateError.code)
      return jsonResponse({ error: 'sync_state_update_failed', retryable: true }, 503)
    }
    const { error: syncStateError } = await admin.from('sync_state').upsert({
      device_id: device.id,
      user_id: device.user_id,
      last_successful_sync_at: syncedAt,
      sync_cursor: maxUpdatedAt ? new Date(maxUpdatedAt).toISOString() : syncedAt,
      updated_at: syncedAt,
    })
    if (syncStateError) {
      console.error('sync cursor update failed', syncStateError.code)
      return jsonResponse({ error: 'sync_state_update_failed', retryable: true }, 503)
    }

    const nextToken = randomHex()
    const { data: rotated, error: rotationError } = await admin.rpc('rotate_device_credential', {
      p_device_id: device.id,
      p_presented_hash: await sha256(token.toLowerCase()),
      p_new_hash: await sha256(nextToken),
    })
    if (rotationError) console.error('device token rotation failed', rotationError.code)

    return jsonResponse({
      ok: true,
      syncedAt,
      sessionIds: payload.sessions.map((row) => row.id),
      activityIds: payload.activities.map((row) => row.id),
      ...(rotated === true ? { deviceToken: nextToken } : {}),
    })
  } catch (error) {
    console.error('sync endpoint failed', error instanceof Error ? error.message : 'unknown')
    return jsonResponse({ error: 'sync_unavailable', retryable: true }, 503)
  }
})
