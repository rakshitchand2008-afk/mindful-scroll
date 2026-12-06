import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  authCallbackUrl,
  clearPasswordRecoverySession,
  emailLooksValid,
  hashPassword,
  normalizeEmail,
} from '../lib/auth'
import {
  createPairingChallenge,
  deleteCloudAccount,
  loadAccountPreferences,
  loadCloudActivity,
  loadConnectedDevices,
  revokeConnectedDevice,
  saveAccountPreferences,
  type ConnectedDevice,
} from '../lib/cloud'
import { importActivityPayload } from '../lib/contract'
import { buildDemoEvents, correctCategory } from '../lib/demo-data'
import { getSupabase, isSupabaseConfigured, supabaseConfigError } from '../lib/supabase'
import { loadStore, readBundle, readGuestImportedData, saveStore, writeBundle, writeGuestImportedData } from '../lib/storage'
import { formatDuration } from '../lib/dates'
import { applyImportedData, mergeSyncedActivity } from '../lib/imports'
import {
  emptyBundle,
  type Category,
  type ImportedActivityData,
  type Preferences,
  type Settings,
  type UserBundle,
} from '../lib/types'

export type AuthUser = { id: string; email: string; name: string; isDemo?: boolean }

type AppContextValue = {
  ready: boolean
  authMode: 'local' | 'supabase'
  configError: string | null
  user: AuthUser | null
  bundle: UserBundle | null
  cloudActivity: ImportedActivityData | null
  cloudStatus: 'not-configured' | 'loading' | 'ready' | 'error'
  cloudError: string | null
  devices: ConnectedDevice[]
  notice: string | null
  clearNotice: () => void
  signUp: (input: { name: string; email: string; password: string }) => Promise<string | null>
  signIn: (input: { email: string; password: string }) => Promise<string | null>
  startDemo: () => void
  signOut: () => Promise<string | null>
  resetPassword: (email: string, password?: string) => Promise<string | null>
  updatePassword: (password: string) => Promise<string | null>
  updateProfile: (name: string) => Promise<string | null>
  updateSettings: (settings: Settings) => void
  updatePreferences: (preferences: Preferences) => void
  loadDemo: () => void
  showImportedData: () => void
  clearEvents: () => void
  clearImportedData: () => void
  correct: (contentId: string, category: Category) => void
  setIntervention: (id: string, action: 'dismiss' | 'snooze') => void
  refreshCloudData: () => Promise<void>
  createDevice: (label: string) => Promise<{ pairingText: string; expiresAt: string }>
  revokeDevice: (id: string) => Promise<string | null>
  importJson: (raw: string, strategy: 'merge' | 'replace') => ImportResult
  deleteLocalAccount: () => Promise<string | null>
  checkDatabase: () => Promise<string>
}

export type ImportResult = {
  ok: boolean
  message: string
  sessionsImported: number | null
  activitiesImported: number | null
  activeMs: number | null
  playbackMs: number | null
  coverageStart: number | null
  coverageEnd: number | null
  duplicatesSkipped: number
  recordsUpdated: number
}

const AppContext = createContext<AppContextValue | null>(null)

function emptyImportedData(source: ImportedActivityData['source'] = 'events'): ImportedActivityData {
  return { source, events: [], sessions: [], activities: [] }
}

function failedImport(message: string): ImportResult {
  return {
    ok: false,
    message,
    sessionsImported: null,
    activitiesImported: null,
    activeMs: null,
    playbackMs: null,
    coverageStart: null,
    coverageEnd: null,
    duplicatesSkipped: 0,
    recordsUpdated: 0,
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const configError = supabaseConfigError()
  const authMode = isSupabaseConfigured() ? 'supabase' : 'local'
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [bundle, setBundle] = useState<UserBundle | null>(null)
  const [cloudActivity, setCloudActivity] = useState<ImportedActivityData | null>(null)
  const [devices, setDevices] = useState<ConnectedDevice[]>([])
  const [cloudStatus, setCloudStatus] = useState<'not-configured' | 'loading' | 'ready' | 'error'>('not-configured')
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(configError)
  const demoSession = useRef(false)
  const userRef = useRef<AuthUser | null>(null)

  function adopt(nextUser: AuthUser, nextBundle: UserBundle) {
    userRef.current = nextUser
    setUser(nextUser)
    setBundle(nextBundle)
  }

  const commit = useCallback((next: UserBundle) => {
    if (!user) return
    if (user.isDemo) {
      if (next.importedData) writeGuestImportedData(next.importedData)
    } else {
      writeBundle(user.id, next, authMode === 'local' ? user.id : undefined)
    }
    setBundle(next)
  }, [authMode, user])

  useEffect(() => {
    const supabase = getSupabase()
    if (!supabase) {
      const store = loadStore()
      const existing = store.users.find((item) => item.id === store.sessionUserId)
      if (existing) {
        adopt(
          { id: existing.id, email: existing.email, name: existing.name },
          readBundle(store, existing.id, existing.name),
        )
      }
      setReady(true)
      return
    }

    let ignore = false
    let authEventVersion = 0
    const adoptSession = (session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']) => {
      authEventVersion += 1
      if (demoSession.current) {
        setReady(true)
        return
      }
      const sessionUser = session?.user
      if (!sessionUser) {
        userRef.current = null
        setUser(null)
        setBundle(null)
        setReady(true)
        return
      }
      const name = String(sessionUser.user_metadata?.display_name || '')
      const store = loadStore()
      adopt(
        { id: sessionUser.id, email: sessionUser.email || '', name },
        readBundle(store, sessionUser.id, name),
      )
      setReady(true)
    }
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (ignore) return
      adoptSession(session)
    })
    void supabase.auth.getSession().then(({ data: sessionData, error }) => {
      if (ignore) return
      if (authEventVersion === 0) adoptSession(sessionData.session)
      if (error) setNotice(`Could not restore your sign-in session: ${error.message}`)
      setReady(true)
    }).catch((error: unknown) => {
      if (ignore) return
      setNotice(`Could not restore your sign-in session: ${error instanceof Error ? error.message : String(error)}`)
      setReady(true)
    })
    return () => {
      ignore = true
      data.subscription.unsubscribe()
    }
  }, [])

  const refreshCloudData = useCallback(async () => {
    const supabase = getSupabase()
    if (!supabase || !user || user.isDemo) {
      setCloudActivity(null)
      setDevices([])
      setCloudStatus('not-configured')
      setCloudError(null)
      return
    }
    setCloudStatus('loading')
    setCloudError(null)
    try {
      const [activity, connectedDevices, accountPreferences] = await Promise.all([
        loadCloudActivity(supabase),
        loadConnectedDevices(supabase),
        loadAccountPreferences(supabase, user.id),
      ])
      if (userRef.current?.id !== user.id || userRef.current.isDemo) return
      setCloudActivity(activity)
      setDevices(connectedDevices)
      setCloudStatus('ready')
      setBundle((current) => {
        if (!current || userRef.current?.id !== user.id) return current
        const oldImported = current.importedData ?? emptyImportedData()
        const merged = mergeSyncedActivity(oldImported, activity)
        const hasRemoteRecords = activity.sessions.length > 0 || activity.activities.length > 0
        return {
          ...current,
          preferences: accountPreferences?.preferences ?? current.preferences,
          settings: accountPreferences
            ? { ...current.settings, ...accountPreferences.settings }
            : current.settings,
          importedData: merged,
          events: current.dataMode === 'demo'
            ? current.events
            : current.dataMode === 'imported' || (current.dataMode === 'empty' && hasRemoteRecords)
              ? merged.events
              : current.events,
          dataMode: current.dataMode === 'empty' && hasRemoteRecords ? 'imported' : current.dataMode,
        }
      })
    } catch (error) {
      if (userRef.current?.id !== user.id || userRef.current.isDemo) return
      setCloudStatus('error')
      setCloudError(error instanceof Error ? error.message : String(error))
    }
  }, [user])

  useEffect(() => {
    if (!user || user.isDemo || !getSupabase()) {
      setCloudActivity(null)
      setDevices([])
      setCloudStatus('not-configured')
      setCloudError(null)
      return
    }
    let active = true
    const refresh = async () => {
      if (!active) return
      await refreshCloudData()
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [refreshCloudData, user])

  const value = useMemo<AppContextValue>(() => ({
    ready,
    authMode,
    configError,
    user,
    bundle,
    cloudActivity,
    cloudStatus,
    cloudError,
    devices,
    notice,
    clearNotice: () => setNotice(null),
    async signUp({ name, email, password }) {
      demoSession.current = false
      const cleanName = name.trim()
      const cleanEmail = normalizeEmail(email)
      if (cleanName.length < 1 || cleanName.length > 80) return 'Enter a name.'
      if (!emailLooksValid(cleanEmail)) return 'Enter a valid email address.'
      if (password.length < 8) return 'Use at least 8 characters.'
      const supabase = getSupabase()
      if (supabase) {
        try {
          const { data, error } = await supabase.auth.signUp({
            email: cleanEmail,
            password,
            options: {
              data: { display_name: cleanName },
              emailRedirectTo: authCallbackUrl(window.location.origin),
            },
          })
          if (error) return error.message
          if (!data.session || !data.user) {
            return 'Account created. Confirm the email in your inbox, then sign in. Supabase may require confirmation before a session starts.'
          }
          const next = emptyBundle(cleanName)
          writeBundle(data.user.id, next)
          adopt({ id: data.user.id, email: cleanEmail, name: cleanName }, next)
          return null
        } catch (error) {
          return error instanceof Error ? error.message : 'Account creation failed. Please try again.'
        }
      }
      const store = loadStore()
      if (store.users.some((item) => item.email === cleanEmail)) return 'An account with that email already exists in this browser.'
      const nextUser = {
        id: crypto.randomUUID(),
        email: cleanEmail,
        name: cleanName,
        passwordHash: await hashPassword(cleanEmail, password),
        createdAt: new Date().toISOString(),
      }
      const next = emptyBundle(cleanName)
      store.users.push(nextUser)
      store.sessionUserId = nextUser.id
      store.bundles[nextUser.id] = next
      saveStore(store)
      adopt({ id: nextUser.id, email: cleanEmail, name: cleanName }, next)
      return null
    },
    async signIn({ email, password }) {
      demoSession.current = false
      const cleanEmail = normalizeEmail(email)
      if (!emailLooksValid(cleanEmail) || password.length < 8) return 'Email or password is not valid.'
      const supabase = getSupabase()
      if (supabase) {
        try {
          const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password })
          return error ? error.message : null
        } catch (error) {
          return error instanceof Error ? error.message : 'Sign in failed. Please try again.'
        }
      }
      const store = loadStore()
      const existing = store.users.find((item) => item.email === cleanEmail)
      if (!existing) return 'No local account uses that email.'
      const hash = await hashPassword(cleanEmail, password)
      if (hash !== existing.passwordHash) return 'Email or password does not match.'
      store.sessionUserId = existing.id
      saveStore(store)
      adopt({ id: existing.id, email: existing.email, name: existing.name }, readBundle(store, existing.id, existing.name))
      return null
    },
    startDemo() {
      demoSession.current = true
      const name = 'Demo visitor'
      const demoEvents = buildDemoEvents(new Date())
      const next = {
        ...emptyBundle(name),
        events: demoEvents,
        demoEvents,
        importedData: readGuestImportedData(),
        dataMode: 'demo' as const,
      }
      adopt({ id: `demo-${crypto.randomUUID()}`, email: '', name, isDemo: true }, next)
    },
    async signOut() {
      if (!user?.isDemo) {
        const supabase = getSupabase()
        if (supabase) {
          try {
            const { error } = await supabase.auth.signOut()
            if (error) {
              setNotice(`Could not sign out: ${error.message}`)
              return error.message
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Could not sign out. Please try again.'
            setNotice(message)
            return message
          }
        }
        const store = loadStore()
        store.sessionUserId = null
        saveStore(store)
      }
      userRef.current = null
      setUser(null)
      setBundle(null)
      clearPasswordRecoverySession()
      return null
    },
    async resetPassword(email, password) {
      const cleanEmail = normalizeEmail(email)
      if (!emailLooksValid(cleanEmail)) return 'Enter a valid email address.'
      const supabase = getSupabase()
      if (supabase) {
        try {
          const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
            redirectTo: authCallbackUrl(window.location.origin, 'reset'),
          })
          return error ? error.message : 'If Supabase accepts that address, a reset message is on its way.'
        } catch (error) {
          return error instanceof Error ? error.message : 'Could not request a reset link. Please try again.'
        }
      }
      if (!password || password.length < 8) return 'Enter a new password of at least 8 characters.'
      const store = loadStore()
      const existing = store.users.find((item) => item.email === cleanEmail)
      if (!existing) return 'No local account uses that email.'
      existing.passwordHash = await hashPassword(cleanEmail, password)
      saveStore(store)
      return 'Password updated for the local account in this browser.'
    },
    async updatePassword(password) {
      if (password.length < 8) return 'Use at least 8 characters.'
      if (user?.isDemo) return 'Demo workspaces do not have an account password.'
      const supabase = getSupabase()
      if (supabase) {
        try {
          const { error } = await supabase.auth.updateUser({ password })
          return error ? error.message : null
        } catch (error) {
          return error instanceof Error ? error.message : 'Password update failed. Please try again.'
        }
      }
      if (!user) return 'Sign in first.'
      const store = loadStore()
      const existing = store.users.find((item) => item.id === user.id)
      if (!existing) return 'Local account was not found.'
      existing.passwordHash = await hashPassword(existing.email, password)
      saveStore(store)
      return null
    },
    async updateProfile(name) {
      const cleanName = name.trim()
      if (!user || !bundle) return 'Sign in first.'
      if (cleanName.length < 1 || cleanName.length > 80) return 'Enter a name.'
      const supabase = getSupabase()
      if (supabase) {
        const { error } = await supabase.auth.updateUser({ data: { display_name: cleanName } })
        if (error) return error.message
      } else {
        const store = loadStore()
        const existing = store.users.find((item) => item.id === user.id)
        if (existing) {
          existing.name = cleanName
          saveStore(store)
        }
      }
      adopt({ ...user, name: cleanName }, { ...bundle, settings: { ...bundle.settings, displayName: cleanName } })
      return null
    },
    updateSettings(settings) {
      if (!bundle) return
      commit({ ...bundle, settings })
      if (user && !user.isDemo && authMode === 'supabase') {
        const supabase = getSupabase()
        if (supabase) void saveAccountPreferences(supabase, user.id, bundle.preferences, settings)
          .catch((error: unknown) => setNotice(`Settings saved locally, but cloud sync failed: ${error instanceof Error ? error.message : String(error)}`))
      }
    },
    updatePreferences(preferences) {
      if (!bundle) return
      commit({ ...bundle, preferences })
      if (user && !user.isDemo && authMode === 'supabase') {
        const supabase = getSupabase()
        if (supabase) void saveAccountPreferences(supabase, user.id, preferences, bundle.settings)
          .catch((error: unknown) => setNotice(`Preferences saved locally, but cloud sync failed: ${error instanceof Error ? error.message : String(error)}`))
      }
    },
    loadDemo() {
      if (!bundle) return
      const importedData = bundle.importedData ?? (bundle.dataMode === 'imported'
        ? { source: 'events' as const, events: bundle.events, sessions: [], activities: [] }
        : null)
      const demoEvents = bundle.demoEvents ?? buildDemoEvents(new Date())
      commit({ ...bundle, importedData, events: demoEvents, demoEvents, dataMode: 'demo' })
    },
    showImportedData() {
      if (!bundle?.importedData) return
      commit({ ...bundle, events: bundle.importedData.events, dataMode: 'imported' })
    },
    clearEvents() {
      if (!bundle) return
      if (bundle.dataMode === 'imported') {
        commit({ ...bundle, events: [], importedData: emptyImportedData(), dataMode: 'empty', interventionOverrides: [] })
        return
      }
      commit({
        ...bundle,
        events: [],
        demoEvents: bundle.dataMode === 'demo' ? [] : bundle.demoEvents,
        dataMode: 'empty',
        interventionOverrides: [],
      })
    },
    clearImportedData() {
      if (!bundle) return
      const showingImported = bundle.dataMode === 'imported'
      commit({
        ...bundle,
        events: showingImported ? [] : bundle.events,
        importedData: emptyImportedData(),
        dataMode: showingImported ? 'empty' : bundle.dataMode,
      })
    },
    correct(contentId, category) {
      if (!bundle) return
      const importedData = bundle.dataMode === 'imported' && bundle.importedData
        ? { ...bundle.importedData, events: correctCategory(bundle.importedData.events, contentId, category) }
        : bundle.importedData
      commit({ ...bundle, events: correctCategory(bundle.events, contentId, category), importedData })
    },
    setIntervention(id, action) {
      if (!bundle) return
      const snoozeUntil = action === 'snooze'
        ? new Date(Date.now() + bundle.preferences.snoozeMinutes * 60 * 1000).toISOString()
        : null
      const others = bundle.interventionOverrides.filter((item) => item.id !== id)
      commit({
        ...bundle,
        interventionOverrides: [...others, { id, status: action === 'snooze' ? 'snoozed' : 'dismissed', snoozeUntil }],
      })
    },
    refreshCloudData,
    async createDevice(label) {
      if (!user || user.isDemo) throw new Error('Sign in with a Supabase account to connect the extension.')
      const supabase = getSupabase()
      if (!supabase) throw new Error('Configure Supabase before pairing an extension.')
      return createPairingChallenge(supabase, label.trim() || 'Chrome extension', window.location.origin)
    },
    async revokeDevice(id) {
      if (!user || user.isDemo) return 'Sign in with your account to manage connected devices.'
      const supabase = getSupabase()
      if (!supabase) return 'Supabase is not configured.'
      try {
        await revokeConnectedDevice(supabase, id)
        await refreshCloudData()
        return null
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    },
    importJson(raw, strategy) {
      if (!bundle) return failedImport('Sign in first.')
      if (new TextEncoder().encode(raw).byteLength > 1024 * 1024) {
        return failedImport('This JSON payload is larger than the 1 MB import limit.')
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return failedImport('That text is not JSON.')
      }
      const result = importActivityPayload(parsed)
      if (!result.ok) return failedImport(`Nothing was imported (${result.reason}).`)

      const oldData = bundle.importedData ?? (bundle.dataMode === 'imported'
        ? { source: 'events', events: bundle.events, sessions: [], activities: [] }
        : emptyImportedData())
      const incomingData: ImportedActivityData = {
        source: result.origin === 'extension-export' ? 'extension' : 'events',
        events: result.events,
        sessions: result.extensionData?.sessions ?? [],
        activities: result.extensionData?.activities ?? [],
      }
      const applied = applyImportedData(oldData, incomingData, strategy)
      const nextImported = applied.data
      const demoEvents = bundle.demoEvents ?? (bundle.dataMode === 'demo' ? bundle.events : null)
      const timestamps = [
        ...nextImported.sessions.flatMap((session) => [session.startedAt, session.endedAt ?? session.lastActiveAt]),
        ...nextImported.activities.flatMap((activity) => [activity.startedAt, activity.endedAt ?? activity.updatedAt]),
      ].sort((a, b) => a - b)
      const activeMs = nextImported.sessions.reduce((total, session) => total + session.activeMs, 0)
      const playbackMs = nextImported.activities.reduce((total, activity) => total + activity.playbackMs, 0)
      const duplicatesSkipped = applied.skipped
      const recordsUpdated = applied.updated.events + applied.updated.sessions + applied.updated.activities
      const recordCounts = result.origin === 'extension-export'
        ? `Payload contains ${incomingData.sessions.length} sessions and ${incomingData.activities.length} activity records. Added ${applied.added.sessions} sessions and ${applied.added.activities} activity records.`
        : `Processed ${applied.added.events} activity records.`
      const measurementSummary = result.origin === 'extension-export'
        ? ` Imported dataset now has ${nextImported.sessions.length} sessions and ${nextImported.activities.length} activity records; ${formatDuration(activeMs / 1000)} active session time and ${formatDuration(playbackMs / 1000)} playback.`
          + (timestamps.length ? ` Coverage: ${new Date(timestamps[0]).toLocaleDateString()}–${new Date(timestamps[timestamps.length - 1]).toLocaleDateString()}.` : '')
        : ''
      try {
        commit({
          ...bundle,
          events: nextImported.events,
          demoEvents,
          importedData: nextImported,
          dataMode: 'imported',
        })
      } catch (error) {
        return failedImport(`Could not save imported activity locally: ${error instanceof Error ? error.message : String(error)}`)
      }
      return {
        ok: true,
        message: `${recordCounts} ${duplicatesSkipped} unchanged duplicates skipped; ${recordsUpdated} existing records updated; ${result.skipped} invalid records skipped.${measurementSummary} Data is stored locally in this dashboard; JSON import is not a live extension connection.`,
        sessionsImported: result.origin === 'extension-export' ? incomingData.sessions.length : null,
        activitiesImported: result.origin === 'extension-export' ? incomingData.activities.length : null,
        activeMs: result.origin === 'extension-export' ? activeMs : null,
        playbackMs: result.origin === 'extension-export' ? playbackMs : null,
        coverageStart: timestamps[0] ?? null,
        coverageEnd: timestamps[timestamps.length - 1] ?? null,
        duplicatesSkipped,
        recordsUpdated,
      }
    },
    async deleteLocalAccount() {
      if (!user) return 'Sign in first.'
      if (user.isDemo) {
        userRef.current = null
        setUser(null)
        setBundle(null)
        return null
      }
      const supabase = getSupabase()
      if (supabase) {
        try {
          await deleteCloudAccount(supabase)
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
        const store = loadStore()
        delete store.bundles[user.id]
        store.users = store.users.filter((item) => item.id !== user.id)
        saveStore(store)
        userRef.current = null
        setUser(null)
        setBundle(null)
        setDevices([])
        return signOutError ? `The cloud account and its records were deleted, but this browser session could not be cleared: ${signOutError.message}` : null
      }
      const store = loadStore()
      store.users = store.users.filter((item) => item.id !== user.id)
      delete store.bundles[user.id]
      store.sessionUserId = null
      saveStore(store)
      userRef.current = null
      setUser(null)
      setBundle(null)
      return null
    },
    async checkDatabase() {
      const supabase = getSupabase()
      if (!supabase) return 'Supabase is not configured. Accounts and activity in this session stay in this browser.'
      const { error } = await supabase.from('profiles').select('id').limit(1)
      if (error) return `Profiles could not be read: ${error.message}`
      return 'The profiles query succeeded under the signed-in session. An empty result is normal before the migration creates your row. This check does not verify that extension pairing or sync functions have been deployed.'
    },
  }), [authMode, bundle, cloudActivity, cloudError, cloudStatus, commit, configError, devices, notice, ready, refreshCloudData, user])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider')
  return value
}

export function useBundle(): UserBundle {
  const { bundle } = useApp()
  if (!bundle) throw new Error('Expected a signed-in bundle')
  return bundle
}
