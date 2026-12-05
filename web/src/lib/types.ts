export const CATEGORIES = [
  'education',
  'career',
  'technology',
  'entertainment',
  'gaming',
  'lifestyle',
  'news',
  'comedy',
  'vlogs',
  'other',
] as const

export type Category = (typeof CATEGORIES)[number]

export const CATEGORY_LABELS: Record<Category, string> = {
  education: 'Education',
  career: 'Career and productivity',
  technology: 'Technology',
  entertainment: 'Entertainment',
  gaming: 'Gaming',
  lifestyle: 'Lifestyle',
  news: 'News and information',
  comedy: 'Comedy',
  vlogs: 'Vlogs',
  other: 'Other',
}

export type Platform = 'youtube' | 'web'
export type ContentFormat = 'shorts' | 'long_form' | 'page'
export type EventType = 'content_view' | 'session_start' | 'session_end' | 'scroll'
export type DataSource = 'demo' | 'extension' | 'manual' | 'import'
export type ClassificationMethod = 'rules' | 'user' | 'import'

export type Classification = {
  confidence: number
  method: ClassificationMethod
  explanation: string
  userCorrected: boolean
}

export type ActivityEvent = {
  id: string
  timestamp: string
  platform: Platform
  contentType: ContentFormat
  contentId: string
  title: string
  channel: string
  category: Category
  durationSeconds: number
  sessionId: string
  eventType: EventType
  source: DataSource
  classification: Classification
  scrollDistancePx: number | null
}

export type Preferences = {
  preferredCategories: Category[]
  reduceCategories: Category[]
  prioritizeEducationCareer: boolean
  dailyShortsLimitMinutes: number
  filteringEnabled: boolean
  distractionSessionMinutes: number
  intentionalGoal: string
  interventions: {
    shortsStreak: boolean
    shortsBudget: boolean
    longSession: boolean
    priorityMismatch: boolean
  }
  snoozeMinutes: number
}

export type Settings = {
  displayName: string
  productUpdates: boolean
  interventionNotices: boolean
}

export type LocalUser = {
  id: string
  email: string
  name: string
  passwordHash: string
  createdAt: string
}

export type DeviceRecord = {
  id: string
  label: string
  createdAt: string
  codeHash: string
  status: 'pending' | 'revoked'
  note: string
}

export type InterventionOverride = {
  id: string
  status: 'dismissed' | 'snoozed'
  snoozeUntil: string | null
}

export type DataMode = 'empty' | 'demo' | 'imported'

export type UserBundle = {
  preferences: Preferences
  settings: Settings
  events: ActivityEvent[]
  interventionOverrides: InterventionOverride[]
  devices: DeviceRecord[]
  dataMode: DataMode
}

export type Store = {
  users: LocalUser[]
  sessionUserId: string | null
  bundles: Record<string, UserBundle>
}

export type RangeKey = 'today' | '7d' | '30d' | 'custom'

export const PRODUCTIVE_CORE: Category[] = ['education', 'career', 'technology']

export function defaultPreferences(): Preferences {
  return {
    preferredCategories: ['education', 'career', 'technology'],
    reduceCategories: ['entertainment', 'comedy'],
    prioritizeEducationCareer: true,
    dailyShortsLimitMinutes: 20,
    filteringEnabled: false,
    distractionSessionMinutes: 45,
    intentionalGoal: 'Decide what I came to watch before opening Shorts.',
    interventions: {
      shortsStreak: true,
      shortsBudget: true,
      longSession: true,
      priorityMismatch: true,
    },
    snoozeMinutes: 30,
  }
}

export function defaultSettings(name = ''): Settings {
  return {
    displayName: name,
    productUpdates: false,
    interventionNotices: true,
  }
}

export function emptyBundle(name = ''): UserBundle {
  return {
    preferences: defaultPreferences(),
    settings: defaultSettings(name),
    events: [],
    interventionOverrides: [],
    devices: [],
    dataMode: 'empty',
  }
}
