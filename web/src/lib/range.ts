import type { RangeKey } from './types'

export function startOfLocalDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

export function endOfLocalDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(23, 59, 59, 999)
  return next
}

export function rangeBounds(
  key: RangeKey,
  now: Date,
  custom?: { start: string; end: string },
): { start: Date; end: Date } {
  if (key === 'custom' && custom?.start && custom?.end) {
    const start = new Date(`${custom.start}T00:00:00`)
    const end = new Date(`${custom.end}T23:59:59.999`)
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && start <= end) {
      return { start, end }
    }
  }
  const end = endOfLocalDay(now)
  const start = startOfLocalDay(now)
  if (key === '7d') start.setDate(start.getDate() - 6)
  if (key === '30d') start.setDate(start.getDate() - 29)
  return { start, end }
}

export function eachLocalDay(start: Date, end: Date): Date[] {
  const days: Date[] = []
  const cursor = startOfLocalDay(start)
  const last = startOfLocalDay(end)
  while (cursor <= last && days.length < 62) {
    days.push(new Date(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return days
}

export function inRange(iso: string, start: Date, end: Date): boolean {
  const time = new Date(iso).getTime()
  return time >= start.getTime() && time <= end.getTime()
}
