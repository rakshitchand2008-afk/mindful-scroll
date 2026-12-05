import { emptyBundle, type ImportedActivityData, type Store, type UserBundle } from './types'

const KEY = 'mindscroll.web.v1'

export function emptyStore(): Store {
  return { users: [], sessionUserId: null, bundles: {}, guestImportedData: null }
}

export function loadStore(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Store
    if (!parsed || !Array.isArray(parsed.users) || !parsed.bundles || typeof parsed.bundles !== 'object') {
      return emptyStore()
    }
    return {
      users: parsed.users,
      sessionUserId: typeof parsed.sessionUserId === 'string' ? parsed.sessionUserId : null,
      bundles: parsed.bundles,
      guestImportedData: parsed.guestImportedData && typeof parsed.guestImportedData === 'object'
        ? parsed.guestImportedData
        : null,
    }
  } catch {
    return emptyStore()
  }
}

export function saveStore(store: Store): void {
  localStorage.setItem(KEY, JSON.stringify(store))
}

export function readGuestImportedData(): ImportedActivityData | null {
  return loadStore().guestImportedData
}

export function writeGuestImportedData(data: ImportedActivityData | null): void {
  const store = loadStore()
  store.guestImportedData = data
  saveStore(store)
}

export function readBundle(store: Store, userId: string, name = ''): UserBundle {
  return store.bundles[userId] ?? emptyBundle(name)
}

export function writeBundle(userId: string, bundle: UserBundle, sessionUserId?: string | null): void {
  const store = loadStore()
  store.bundles[userId] = bundle
  if (sessionUserId !== undefined) store.sessionUserId = sessionUserId
  saveStore(store)
}
