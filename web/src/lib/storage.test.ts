import { afterEach, describe, expect, it } from 'vitest'
import { readGuestImportedData, writeGuestImportedData } from './storage'
import type { ImportedActivityData } from './types'

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

describe('guest imported activity persistence', () => {
  it('survives a store reload without persisting sample records', () => {
    const values = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
    const importedData: ImportedActivityData = {
      source: 'extension',
      events: [],
      sessions: [],
      activities: [],
    }

    writeGuestImportedData(importedData)

    expect(readGuestImportedData()).toEqual(importedData)
    expect(JSON.stringify([...values.values()])).not.toContain('demo-')
  })
})
