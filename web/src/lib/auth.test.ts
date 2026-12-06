import { describe, expect, it } from 'vitest'
import { authCallbackUrl } from './auth'

describe('auth callback URLs', () => {
  it('uses the supplied origin for email confirmation', () => {
    expect(authCallbackUrl('https://mindscroll.example')).toBe('https://mindscroll.example/auth/callback')
  })

  it('routes password recovery through the callback and reset page', () => {
    const url = new URL(authCallbackUrl('https://mindscroll.example', 'reset'))
    expect(url.pathname).toBe('/auth/callback')
    expect(url.searchParams.get('next')).toBe('/reset')
  })

  it('does not retain an origin path or accept arbitrary destinations', () => {
    expect(authCallbackUrl('https://mindscroll.example/preview')).toBe('https://mindscroll.example/auth/callback')
    expect(authCallbackUrl('https://mindscroll.example', undefined)).not.toContain('next=')
  })
})
