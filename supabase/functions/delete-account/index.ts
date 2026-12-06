import {
  authenticatedUser,
  createAdminClient,
  getSupabaseCredentials,
  handleOptions,
  jsonResponse,
} from '../_shared/http.ts'

Deno.serve(async (request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405)
  try {
    const { url, anonKey, serviceKey } = getSupabaseCredentials()
    const user = await authenticatedUser(request, url, anonKey)
    if (!user) return jsonResponse({ error: 'authentication_required' }, 401)
    const admin = createAdminClient(url, serviceKey)
    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error) {
      console.error('account deletion failed', error.status || 'unknown')
      return jsonResponse({ error: 'account_deletion_failed' }, 500)
    }
    return jsonResponse({ ok: true })
  } catch (error) {
    console.error('account deletion endpoint failed', error instanceof Error ? error.message : 'unknown')
    return jsonResponse({ error: 'account_deletion_unavailable' }, 503)
  }
})
