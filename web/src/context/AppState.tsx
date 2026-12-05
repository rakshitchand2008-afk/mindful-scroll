import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { emailLooksValid, hashCode, hashPassword, normalizeEmail } from '../lib/auth'
import { importActivityPayload } from '../lib/contract'
import { buildDemoEvents, correctCategory } from '../lib/demo-data'
import { getSupabase, isSupabaseConfigured, supabaseConfigError } from '../lib/supabase'
import { loadStore, readBundle, saveStore, writeBundle } from '../lib/storage'
import {
  emptyBundle,
  type Category,
  type DataMode,
  type DeviceRecord,
  type Preferences,
  type Settings,
  type UserBundle,
} from '../lib/types'

export type AuthUser = { id: string; email: string; name: string }

type AppContextValue = {
  ready: boolean
  authMode: 'local' | 'supabase'
  configError: string | null
  user: AuthUser | null
  bundle: UserBundle | null
  notice: string | null
  clearNotice: () => void
  signUp: (input: { name: string; email: string; password: string }) => Promise<string | null>
  signIn: (input: { email: string; password: string }) => Promise<string | null>
  signOut: () => Promise<void>
  resetPassword: (email: string, password?: string) => Promise<string | null>
  updatePassword: (password: string) => Promise<string | null>
  updateProfile: (name: string) => Promise<string | null>
  updateSettings: (settings: Settings) => void
  updatePreferences: (preferences: Preferences) => void
  loadDemo: () => void
  clearEvents: () => void
  correct: (contentId: string, category: Category) => void
  setIntervention: (id: string, action: 'dismiss' | 'snooze') => void
  createDevice: (label: string) => Promise<string>
  revokeDevice: (id: string) => void
  importJson: (raw: string) => string
  deleteLocalAccount: () => Promise<string | null>
  checkDatabase: () => Promise<string>
}

const AppContext = createContext<AppContextValue | null>(null)

function pairingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
}

export function AppProvider({ children }: { children: ReactNode }) {
  const configError = supabaseConfigError()
  const authMode = isSupabaseConfigured() ? 'supabase' : 'local'
  const [ready, setReady] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [bundle, setBundle] = useState<UserBundle | null>(null)
  const [notice, setNotice] = useState<string | null>(configError)

  function adopt(nextUser: AuthUser, nextBundle: UserBundle) {
    setUser(nextUser)
    setBundle(nextBundle)
  }

  function commit(next: UserBundle) {
    if (!user) return
    setBundle(next)
    writeBundle(user.id, next, authMode === 'local' ? user.id : undefined)
  }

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
    supabase.auth.getSession().then(({ data }) => {
      if (ignore) return
      const sessionUser = data.session?.user
      if (sessionUser) {
        const name = String(sessionUser.user_metadata?.display_name || '')
        const store = loadStore()
        adopt(
          { id: sessionUser.id, email: sessionUser.email || '', name },
          readBundle(store, sessionUser.id, name),
        )
      }
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const sessionUser = session?.user
      if (!sessionUser) {
        setUser(null)
        setBundle(null)
        return
      }
      const name = String(sessionUser.user_metadata?.display_name || '')
      const store = loadStore()
      adopt(
        { id: sessionUser.id, email: sessionUser.email || '', name },
        readBundle(store, sessionUser.id, name),
      )
    })
    return () => {
      ignore = true
      data.subscription.unsubscribe()
    }
  }, [])

  const value = useMemo<AppContextValue>(() => ({
    ready,
    authMode,
    configError,
    user,
    bundle,
    notice,
    clearNotice: () => setNotice(null),
    async signUp({ name, email, password }) {
      const cleanName = name.trim()
      const cleanEmail = normalizeEmail(email)
      if (cleanName.length < 1 || cleanName.length > 80) return 'Enter a name.'
      if (!emailLooksValid(cleanEmail)) return 'Enter a valid email address.'
      if (password.length < 8) return 'Use at least 8 characters.'
      const supabase = getSupabase()
      if (supabase) {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { display_name: cleanName }, emailRedirectTo: `${window.location.origin}/login` },
        })
        if (error) return error.message
        if (!data.session || !data.user) {
          return 'Account created. Confirm the email in your inbox, then sign in. Supabase may require confirmation before a session starts.'
        }
        const next = emptyBundle(cleanName)
        writeBundle(data.user.id, next)
        adopt({ id: data.user.id, email: cleanEmail, name: cleanName }, next)
        return null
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
      const cleanEmail = normalizeEmail(email)
      if (!emailLooksValid(cleanEmail) || password.length < 8) return 'Email or password is not valid.'
      const supabase = getSupabase()
      if (supabase) {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password })
        if (error) return error.message
        return null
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
    async signOut() {
      const supabase = getSupabase()
      if (supabase) await supabase.auth.signOut()
      const store = loadStore()
      store.sessionUserId = null
      saveStore(store)
      setUser(null)
      setBundle(null)
    },
    async resetPassword(email, password) {
      const cleanEmail = normalizeEmail(email)
      if (!emailLooksValid(cleanEmail)) return 'Enter a valid email address.'
      const supabase = getSupabase()
      if (supabase) {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/reset`,
        })
        return error ? error.message : 'If Supabase accepts that address, a reset message is on its way.'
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
      const supabase = getSupabase()
      if (supabase) {
        const { error } = await supabase.auth.updateUser({ password })
        return error ? error.message : null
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
      setUser({ ...user, name: cleanName })
      commit({ ...bundle, settings: { ...bundle.settings, displayName: cleanName } })
      return null
    },
    updateSettings(settings) {
      if (!bundle) return
      commit({ ...bundle, settings })
    },
    updatePreferences(preferences) {
      if (!bundle) return
      commit({ ...bundle, preferences })
    },
    loadDemo() {
      if (!bundle) return
      commit({ ...bundle, events: buildDemoEvents(new Date()), dataMode: 'demo' })
    },
    clearEvents() {
      if (!bundle) return
      commit({ ...bundle, events: [], dataMode: 'empty', interventionOverrides: [] })
    },
    correct(contentId, category) {
      if (!bundle) return
      commit({ ...bundle, events: correctCategory(bundle.events, contentId, category) })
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
    async createDevice(label) {
      if (!bundle) return ''
      const code = pairingCode()
      const device: DeviceRecord = {
        id: crypto.randomUUID(),
        label: label.trim() || 'This browser',
        createdAt: new Date().toISOString(),
        codeHash: await hashCode(code),
        status: 'pending',
        note: 'No extension has redeemed this code. The current extension does not call the web app.',
      }
      commit({ ...bundle, devices: [device, ...bundle.devices] })
      return code
    },
    revokeDevice(id) {
      if (!bundle) return
      commit({
        ...bundle,
        devices: bundle.devices.map((device) => device.id === id ? { ...device, status: 'revoked', note: 'Revoked in this browser. Nothing was connected.' } : device),
      })
    },
    importJson(raw) {
      if (!bundle) return 'Sign in first.'
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return 'That text is not JSON.'
      }
      const result = importActivityPayload(parsed)
      if (!result.ok) return `Nothing was imported (${result.reason}).`
      const mode: DataMode = 'imported'
      commit({ ...bundle, events: result.events, dataMode: mode })
      return `Imported ${result.events.length} records. Skipped ${result.skipped}. Source labelled import. Origin: ${result.origin}.`
    },
    async deleteLocalAccount() {
      if (!user) return 'Sign in first.'
      const supabase = getSupabase()
      if (supabase) {
        const tables = ['activity_events', 'browsing_sessions', 'content_items', 'attention_insights', 'interventions', 'daily_summaries', 'extension_devices', 'user_preferences', 'profiles']
        const failures: string[] = []
        for (const table of tables) {
          const { error } = await supabase.from(table).delete().eq(table === 'profiles' ? 'id' : 'user_id', user.id)
          if (error) failures.push(`${table}: ${error.message}`)
        }
        await supabase.auth.signOut()
        const store = loadStore()
        delete store.bundles[user.id]
        saveStore(store)
        setUser(null)
        setBundle(null)
        if (failures.length) {
          return `Local records for this login were removed. The server delete did not fully succeed (${failures[0]}). The auth user remains until it is removed in the Supabase dashboard. A service-role key is not used here.`
        }
        return 'Rows visible to this login were deleted where the tables exist. The auth user remains until it is removed in the Supabase dashboard.'
      }
      const store = loadStore()
      store.users = store.users.filter((item) => item.id !== user.id)
      delete store.bundles[user.id]
      store.sessionUserId = null
      saveStore(store)
      setUser(null)
      setBundle(null)
      return null
    },
    async checkDatabase() {
      const supabase = getSupabase()
      if (!supabase) return 'Supabase is not configured. Accounts and activity in this session stay in this browser.'
      const { error } = await supabase.from('profiles').select('id').limit(1)
      if (error) return `Profiles could not be read: ${error.message}`
      return 'The profiles query succeeded under the signed-in session. An empty result is normal before the migration creates your row. Extension ingest has not been run from here.'
    },
  }), [authMode, bundle, configError, notice, ready, user])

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
