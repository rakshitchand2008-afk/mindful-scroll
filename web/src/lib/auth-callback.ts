export type EmailOtpType = 'signup' | 'invite' | 'magiclink' | 'recovery' | 'email_change' | 'email'

type CallbackSession = { user: { id: string } }

export type AuthCallbackClient = {
  getSession: () => Promise<{ session: CallbackSession | null; error: Error | null }>
  verifyOtp: (input: { token_hash: string; type: EmailOtpType }) => Promise<{ session: CallbackSession | null; error: Error | null }>
  exchangeCodeForSession: (code: string) => Promise<{ session: CallbackSession | null; error: Error | null }>
  setSession: (tokens: { access_token: string; refresh_token: string }) => Promise<{ session: CallbackSession | null; error: Error | null }>
  getUser: () => Promise<{ user: { id: string } | null; error: Error | null }>
}

export type AuthCallbackResult =
  | { kind: 'confirmed' }
  | { kind: 'authenticated'; userId: string; recovery: boolean }

function isEmailOtpType(value: string | null): value is EmailOtpType {
  return value === 'signup'
    || value === 'invite'
    || value === 'magiclink'
    || value === 'recovery'
    || value === 'email_change'
    || value === 'email'
}

export async function resolveAuthCallback(
  auth: AuthCallbackClient,
  callbackUrl: URL,
): Promise<AuthCallbackResult> {
  const params = callbackUrl.searchParams
  const hashParams = new URLSearchParams(callbackUrl.hash.replace(/^#/, ''))
  const callbackType = params.get('type') ?? hashParams.get('type')
  const recovery = params.get('next') === '/reset' || callbackType === 'recovery'
  const tokenHash = params.get('token_hash')
  const code = params.get('code')
  const accessToken = hashParams.get('access_token')
  const refreshToken = hashParams.get('refresh_token')
  const hasAuthCredential = Boolean(tokenHash || code || (accessToken && refreshToken))

  if (params.has('error') || hashParams.has('error')) {
    throw new Error('The authentication provider rejected this callback.')
  }

  let session: CallbackSession | null = null
  if (tokenHash) {
    if (!isEmailOtpType(callbackType)) throw new Error('Unsupported confirmation link type.')
    const result = await auth.verifyOtp({ token_hash: tokenHash, type: callbackType })
    if (result.error) throw result.error
    session = result.session
  } else {
    const current = await auth.getSession()
    if (current.error) throw current.error
    session = current.session

    if (!session && code) {
      const exchanged = await auth.exchangeCodeForSession(code)
      if (exchanged.error) throw exchanged.error
      session = exchanged.session
    } else if (!session && accessToken && refreshToken) {
      const restored = await auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      })
      if (restored.error) throw restored.error
      session = restored.session
    }
  }

  if (!session) {
    if (hasAuthCredential && (callbackType === 'signup' || callbackType === 'email')) {
      return { kind: 'confirmed' }
    }
    throw new Error('No valid session was established by this link.')
  }

  if (recovery && (!hasAuthCredential || (callbackType && callbackType !== 'recovery'))) {
    throw new Error('A valid password recovery link is required.')
  }

  const currentUser = await auth.getUser()
  if (currentUser.error) throw currentUser.error
  if (!currentUser.user) throw new Error('The callback session could not be verified.')

  return { kind: 'authenticated', userId: currentUser.user.id, recovery }
}
