import {
  authenticatedUser,
  createAdminClient,
  getSupabaseCredentials,
  handleOptions,
  jsonResponse,
  randomHex,
  requestJson,
  sha256,
} from '../_shared/http.ts'

const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

Deno.serve(async (request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405)

  try {
    const { url, anonKey, serviceKey } = getSupabaseCredentials()
    const admin = createAdminClient(url, serviceKey)
    const body = await requestJson(request)
    if (!body || typeof body.action !== 'string') return jsonResponse({ error: 'invalid_request' }, 400)

    if (body.action === 'redeem') {
      if (typeof body.code !== 'string' || !/^[0-9a-f]{64}$/i.test(body.code)) {
        return jsonResponse({ error: 'invalid_or_expired_code' }, 400)
      }
      const token = randomHex()
      const { data, error } = await admin.rpc('redeem_device_pairing', {
        p_challenge_hash: await sha256(body.code.toLowerCase()),
        p_device_name: typeof body.deviceName === 'string' ? body.deviceName.slice(0, 80) : 'Chrome extension',
        p_extension_version: typeof body.extensionVersion === 'string' ? body.extensionVersion.slice(0, 64) : '',
        p_token_hash: await sha256(token),
      })
      if (error || !data?.device_id) {
        return jsonResponse({ error: 'invalid_expired_or_used_code' }, 400)
      }
      return jsonResponse({ ok: true, deviceId: data.device_id, deviceToken: token })
    }

    const user = await authenticatedUser(request, url, anonKey)
    if (!user) return jsonResponse({ error: 'authentication_required' }, 401)

    if (body.action === 'create') {
      const recent = await admin.from('device_pairing_challenges')
        .select('challenge_hash', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .gt('created_at', new Date(Date.now() - 5 * 60_000).toISOString())
      if (recent.error) {
        console.error('pairing rate check failed', recent.error.code)
        return jsonResponse({ error: 'pairing_unavailable' }, 503)
      }
      if ((recent.count ?? 0) >= 3) return jsonResponse({ error: 'pairing_rate_limited' }, 429)

      const code = randomHex()
      const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString()
      const { error } = await admin.from('device_pairing_challenges').insert({
        challenge_hash: await sha256(code),
        user_id: user.id,
        expires_at: expiresAt,
      })
      if (error) {
        console.error('pairing challenge creation failed', error.code)
        return jsonResponse({ error: 'pairing_unavailable' }, 503)
      }
      return jsonResponse({ ok: true, code, expiresAt })
    }

    if (body.action === 'revoke') {
      if (typeof body.deviceId !== 'string' || !DEVICE_ID.test(body.deviceId)) {
        return jsonResponse({ error: 'invalid_device' }, 400)
      }
      const { data, error } = await admin.from('extension_devices')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', body.deviceId)
        .eq('user_id', user.id)
        .is('revoked_at', null)
        .select('id')
        .maybeSingle()
      if (error) {
        console.error('device revocation failed', error.code)
        return jsonResponse({ error: 'device_revocation_failed' }, 500)
      }
      return data ? jsonResponse({ ok: true }) : jsonResponse({ error: 'device_not_found' }, 404)
    }

    return jsonResponse({ error: 'unsupported_action' }, 400)
  } catch (error) {
    console.error('pairing endpoint failed', error instanceof Error ? error.message : 'unknown')
    return jsonResponse({ error: 'pairing_unavailable' }, 503)
  }
})
