import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

export function keyLooksLikeServiceRole(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const parts = key.split('.')
  if (parts.length < 2) return false
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(padded)) as { role?: string }
    return payload.role === 'service_role'
  } catch {
    return false
  }
}

export function supabaseConfigError(): string | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!url && !key) return null
  if (!url || !key) return 'Set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or leave both empty for local mode.'
  if (keyLooksLikeServiceRole(key)) {
    return 'That key is a service role key. Mind Scroll will not use it in the browser. Put the anon key in web/.env.'
  }
  return null
}

export function isSupabaseConfigured(): boolean {
  return supabaseConfigError() === null
    && Boolean(import.meta.env.VITE_SUPABASE_URL?.trim() && import.meta.env.VITE_SUPABASE_ANON_KEY?.trim())
}

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null
  if (!client) {
    client = createClient(import.meta.env.VITE_SUPABASE_URL!.trim(), import.meta.env.VITE_SUPABASE_ANON_KEY!.trim(), {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  }
  return client
}
