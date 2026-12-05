/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module '@shared/activity-contract.js' {
  export const CATEGORIES: readonly string[]
  export const CONTENT_TYPES: readonly string[]
  export const EVENT_TYPES: readonly string[]
  export const PLATFORMS: readonly string[]

  export function validateActivityEvent(input: unknown):
    | { ok: true; event: Record<string, unknown> }
    | { ok: false; reason: string }

  export function validateActivityExport(input: unknown):
    | {
        ok: true
        payload: {
          application: string
          schemaVersion: number
          exportedAt: string
          extensionVersion: string
          sessions: Record<string, unknown>[]
          activities: Record<string, unknown>[]
        }
      }
    | { ok: false; reason: string }

  export function mapExtensionState(state: unknown): {
    ok: boolean
    events: Record<string, unknown>[]
    skipped: number
    reason?: string
  }
}
