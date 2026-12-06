export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

const recoverySessionKey = 'mind-scroll:password-recovery-user'
const initialPageUrl = typeof window === 'undefined' ? null : new URL(window.location.href)

export function authCallbackUrl(origin: string, next?: 'reset'): string {
  const url = new URL('/auth/callback', origin)
  if (next === 'reset') url.searchParams.set('next', '/reset')
  return url.toString()
}

export function initialAuthCallbackUrl(): URL | null {
  if (typeof window === 'undefined') return null
  const currentUrl = new URL(window.location.href)
  if (currentUrl.pathname !== '/auth/callback') return null
  if (initialPageUrl?.pathname === currentUrl.pathname) return new URL(initialPageUrl.href)
  return currentUrl
}

export function markPasswordRecoverySession(userId: string): boolean {
  try {
    window.sessionStorage.setItem(recoverySessionKey, userId)
    return true
  } catch {
    return false
  }
}

export function isPasswordRecoverySession(userId: string): boolean {
  try {
    return window.sessionStorage.getItem(recoverySessionKey) === userId
  } catch {
    return false
  }
}

export function hasPasswordRecoveryMarker(): boolean {
  try {
    return window.sessionStorage.getItem(recoverySessionKey) !== null
  } catch {
    return false
  }
}

export function clearPasswordRecoverySession(): void {
  try {
    window.sessionStorage.removeItem(recoverySessionKey)
  } catch {
    // The marker is only a same-tab UX guard; Supabase still validates password updates.
  }
}

export function emailLooksValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))
}

export async function hashPassword(email: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`mindscroll-local-v1:${normalizeEmail(email)}:${password}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function hashCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mindscroll-device:${code}`))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
