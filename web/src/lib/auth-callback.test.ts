import { describe, expect, it, vi } from 'vitest'
import { resolveAuthCallback, type AuthCallbackClient } from './auth-callback'

const session = { user: { id: 'user-123' } }

function makeAuth(overrides: Partial<AuthCallbackClient> = {}): AuthCallbackClient {
  return {
    getSession: async () => ({ session: null, error: null }),
    verifyOtp: async () => ({ session, error: null }),
    exchangeCodeForSession: async () => ({ session, error: null }),
    setSession: async () => ({ session, error: null }),
    getUser: async () => ({ user: session.user, error: null }),
    ...overrides,
  }
}

describe('Supabase authentication callbacks', () => {
  it('accepts a session established by Supabase PKCE URL detection', async () => {
    const exchangeCodeForSession = vi.fn()
    const auth = makeAuth({
      getSession: async () => ({ session, error: null }),
      exchangeCodeForSession,
    })

    await expect(resolveAuthCallback(auth, new URL('https://app.example/auth/callback?code=verified&next=%2Freset')))
      .resolves.toEqual({ kind: 'authenticated', userId: 'user-123', recovery: true })
    expect(exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('exchanges a PKCE code when URL detection did not establish a session', async () => {
    const exchangeCodeForSession = vi.fn(async () => ({ session, error: null }))
    const auth = makeAuth({ exchangeCodeForSession })

    await expect(resolveAuthCallback(auth, new URL('https://app.example/auth/callback?code=pkce-code')))
      .resolves.toEqual({ kind: 'authenticated', userId: 'user-123', recovery: false })
    expect(exchangeCodeForSession).toHaveBeenCalledWith('pkce-code')
  })

  it('verifies token-hash confirmation links and identifies recovery type', async () => {
    const verifyOtp = vi.fn(async () => ({ session, error: null }))
    const auth = makeAuth({ verifyOtp })

    await expect(resolveAuthCallback(
      auth,
      new URL('https://app.example/auth/callback?token_hash=one-time&next=%2Freset&type=recovery'),
    )).resolves.toEqual({ kind: 'authenticated', userId: 'user-123', recovery: true })
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'one-time', type: 'recovery' })
  })

  it('restores a token-based session from the URL fragment', async () => {
    const setSession = vi.fn(async () => ({ session, error: null }))
    const auth = makeAuth({ setSession })

    await expect(resolveAuthCallback(
      auth,
      new URL('https://app.example/auth/callback#access_token=access&refresh_token=refresh&type=recovery'),
    )).resolves.toEqual({ kind: 'authenticated', userId: 'user-123', recovery: true })
    expect(setSession).toHaveBeenCalledWith({ access_token: 'access', refresh_token: 'refresh' })
  })

  it('allows a verified signup to continue to login when confirmation creates no session', async () => {
    const auth = makeAuth({
      verifyOtp: async () => ({ session: null, error: null }),
    })

    await expect(resolveAuthCallback(
      auth,
      new URL('https://app.example/auth/callback?token_hash=verified&type=signup'),
    )).resolves.toEqual({ kind: 'confirmed' })
  })

  it('rejects expired links and ordinary signed-in sessions as recovery proof', async () => {
    const expiredAuth = makeAuth({
      exchangeCodeForSession: async () => ({ session: null, error: new Error('expired') }),
    })
    await expect(resolveAuthCallback(
      expiredAuth,
      new URL('https://app.example/auth/callback?code=expired&next=%2Freset'),
    )).rejects.toThrow('expired')

    const ordinarySessionAuth = makeAuth({
      getSession: async () => ({ session, error: null }),
    })
    await expect(resolveAuthCallback(
      ordinarySessionAuth,
      new URL('https://app.example/auth/callback?next=%2Freset'),
    )).rejects.toThrow('recovery link')
  })
})
