import { validateActivityExport } from '../../../shared/activity-contract.js'
import { toSyncSqlPayload } from '../../../shared/sync-payload.js'
import {
  createAdminClient,
  getSupabaseCredentials,
  handleOptions,
  jsonResponse,
  requestJson,
  sha256,
} from '../_shared/http.ts'

type ExportPayload = {
  extensionVersion: string
  sessions: Array<Record<string, unknown>>
  activities: Array<Record<string, unknown>>
}

async function shaPayload(payload: Record<string, unknown>, rotationId: string): Promise<string> {
  const stable = JSON.stringify({
    rotationId,
    sessions: payload.sessions,
    activities: payload.activities,
  })
  return sha256(stable)
}

async function findCredential(admin: ReturnType<typeof createAdminClient>, tokenHash: string) {
  const active = await admin.from('extension_device_credentials')
    .select('device_id, token_hash, previous_token_hash, previous_valid_until, pending_valid_until')
    .eq('token_hash', tokenHash)
    .maybeSingle()
  if (active.error) throw new Error('credential_lookup_failed')
  if (active.data) return active.data

  const previous = await admin.from('extension_device_credentials')
    .select('device_id, token_hash, previous_token_hash, previous_valid_until, pending_valid_until')
    .eq('previous_token_hash', tokenHash)
    .gt('pending_valid_until', new Date().toISOString())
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
    const rawBody = body as Record<string, unknown>
    const rotationId = typeof rawBody.rotationId === 'string' ? rawBody.rotationId : ''
    const nextDeviceToken = typeof rawBody.nextDeviceToken === 'string' ? rawBody.nextDeviceToken : ''
    const payloadHash = typeof rawBody.payloadHash === 'string' ? rawBody.payloadHash : ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rotationId)
      || !/^[0-9a-f]{64}$/i.test(nextDeviceToken)
      || !/^[0-9a-f]{64}$/i.test(payloadHash)) {
      return jsonResponse({ error: 'invalid_rotation', retryable: false }, 400)
    }
    const expectedPayloadHash = await shaPayload(payload, rotationId)
    if (payloadHash !== expectedPayloadHash) {
      return jsonResponse({ error: 'payload_rotation_mismatch', retryable: false }, 400)
    }

    const nextHash = await sha256(nextDeviceToken.toLowerCase())
    const presentedHash = await sha256(token.toLowerCase())
    const sqlPayload = toSyncSqlPayload(payload)
    const { data: result, error: rotationError } = await admin.rpc('sync_device_activity', {
      p_device_id: credential.device_id,
      p_presented_hash: presentedHash,
      p_rotation_id: rotationId,
      p_new_hash: nextHash,
      p_payload_hash: payloadHash,
      p_extension_version: payload.extensionVersion,
      p_sessions: sqlPayload.sessions,
      p_activities: sqlPayload.activities,
    })
    if (rotationError) {
      console.error('atomic sync and credential rotation failed', rotationError.code)
      return jsonResponse({ error: 'sync_commit_failed', retryable: true }, 503)
    }
    if (!result || typeof result !== 'object') {
      return jsonResponse({ error: 'sync_commit_failed', retryable: true }, 503)
    }
    const status = (result as Record<string, unknown>).status
    if (status === 'rejected') {
      return jsonResponse({ error: 'rotation_rejected', retryable: false }, 409)
    }
    if (status === 'revoked') {
      return jsonResponse({ error: 'device_revoked_or_missing' }, 401)
    }
    if (status !== 'rotated' && status !== 'replayed') {
      return jsonResponse({ error: 'sync_commit_failed', retryable: true }, 503)
    }
    return jsonResponse({
      ok: true,
      rotationStatus: status,
      syncedAt: (result as Record<string, unknown>).synced_at,
      sessionIds: (result as Record<string, unknown>).session_ids ?? [],
      activityIds: (result as Record<string, unknown>).activity_ids ?? [],
      deviceToken: nextDeviceToken,
    })
  } catch (error) {
    console.error('sync endpoint failed', error instanceof Error ? error.message : 'unknown')
    return jsonResponse({ error: 'sync_unavailable', retryable: true }, 503)
  }
})
