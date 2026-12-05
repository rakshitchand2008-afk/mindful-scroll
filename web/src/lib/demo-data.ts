import { classifyFromMetadata } from './classify'
import type { ActivityEvent, Category } from './types'

export function correctCategory(events: ActivityEvent[], contentId: string, category: Category): ActivityEvent[] {
  return events.map((event) => {
    if (event.contentId !== contentId) return event
    return {
      ...event,
      category,
      classification: {
        confidence: 1,
        method: 'user',
        explanation: 'You set this category. The word-list label is no longer used for this item.',
        userCorrected: true,
      },
    }
  })
}

type Item = { title: string; channel: string; seconds: number; format: 'shorts' | 'long_form' }
type SessionSeed = { hour: number; minute: number; items: Item[] }
type DaySeed = { offset: number; sessions: SessionSeed[] }

const lecture = (title: string, minutes: number): Item => ({ title, channel: 'Northline Lectures', seconds: minutes * 60, format: 'long_form' })
const career = (title: string, minutes: number): Item => ({ title, channel: 'Field Desk', seconds: minutes * 60, format: 'long_form' })
const tech = (title: string, minutes: number): Item => ({ title, channel: 'Kernel Club', seconds: minutes * 60, format: 'long_form' })
const short = (title: string, channel: string, seconds: number): Item => ({ title, channel, seconds, format: 'shorts' })

const DAYS: DaySeed[] = [
  {
    offset: 0,
    sessions: [
      {
        hour: 9,
        minute: 10,
        items: [
          lecture('Linear algebra lecture on vectors', 28),
          tech('How a compiler schedules instructions', 22),
          short('Funny sketch about meetings', 'Late Carton', 40),
          short('Official music video excerpt', 'Ribbon & Co', 35),
        ],
      },
    ],
  },
  {
    offset: 1,
    sessions: [
      {
        hour: 21,
        minute: 5,
        items: [
          short('Funny kitchen sketch', 'Late Carton', 180),
          short('Another funny sketch', 'Late Carton', 200),
          short('Celebrity trailer reaction', 'Ribbon & Co', 210),
          short('Movie trailer countdown', 'Ribbon & Co', 190),
          short('Standup comedy clip', 'Late Carton', 220),
          short('Comedy sketch on trains', 'Late Carton', 160),
          short('Official video outtake', 'Ribbon & Co', 200),
          short('Funny pet sketch', 'Late Carton', 175),
          career('A short workplace note', 8),
        ],
      },
    ],
  },
  {
    offset: 2,
    sessions: [
      {
        hour: 8,
        minute: 40,
        items: [
          career('Resume review for a product role', 24),
          lecture('Study skills lesson for exams', 31),
          tech('Programming a small search index', 26),
          short('One funny sketch', 'Late Carton', 22),
        ],
      },
    ],
  },
  {
    offset: 3,
    sessions: [
      {
        hour: 14,
        minute: 0,
        items: [
          lecture('University lecture on photosynthesis', 36),
          lecture('Textbook walk-through of the water cycle', 18),
          lecture('A course lesson on close reading', 27),
        ],
      },
    ],
  },
  {
    offset: 4,
    sessions: [
      {
        hour: 11,
        minute: 15,
        items: [
          tech('Linux permissions for a home server', 19),
          short('Minecraft gameplay moment', 'Patch Notes', 42),
          lecture('Explained: how vaccines are tested', 16),
          short('Morning routine clip', 'House Hour', 38),
        ],
      },
      {
        hour: 19,
        minute: 30,
        items: [
          career('Interview stories from a hiring manager', 14),
          short('Day in the life vlog teaser', 'Paper Boat', 46),
        ],
      },
    ],
  },
  {
    offset: 5,
    sessions: [
      {
        hour: 22,
        minute: 10,
        items: [
          short('Funny sketch one', 'Late Carton', 24),
          short('Funny sketch two', 'Late Carton', 26),
          short('Funny sketch three', 'Late Carton', 30),
          short('Comedy clip four', 'Late Carton', 22),
          short('Trailer mashup', 'Ribbon & Co', 40),
          tech('A developer answers one question', 11),
        ],
      },
    ],
  },
  {
    offset: 6,
    sessions: [
      {
        hour: 10,
        minute: 5,
        items: [
          { title: 'Saturday market notes', channel: 'Paper Boat', seconds: 12 * 60, format: 'long_form' },
          short('Recipe short', 'House Hour', 50),
        ],
      },
    ],
  },
  {
    offset: 8,
    sessions: [{ hour: 18, minute: 20, items: [lecture('Lecture on tides', 20), short('News bulletin clip', 'Civic Desk', 40), career('Productivity review of the week', 15)] }],
  },
  {
    offset: 10,
    sessions: [{ hour: 20, minute: 40, items: [short('Gameplay highlight', 'Patch Notes', 36), short('Speedrun clip', 'Patch Notes', 41), short('Funny sketch', 'Late Carton', 25), lecture('Explained in ten minutes', 10)] }],
  },
  {
    offset: 12,
    sessions: [{ hour: 7, minute: 50, items: [career('Excel practice for a budget', 22), tech('Software design critique', 18)] }],
  },
]

function slug(title: string): string {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
  return base || 'item'
}

export function buildDemoEvents(now: Date): ActivityEvent[] {
  const events: ActivityEvent[] = []
  for (const day of DAYS) {
    day.sessions.forEach((session, sessionIndex) => {
      const clock = new Date(now)
      clock.setDate(clock.getDate() - day.offset)
      clock.setHours(session.hour, session.minute, 0, 0)
      let cursor = clock.getTime()
      const sessionId = `demo-${day.offset}-${sessionIndex}`
      session.items.forEach((item, itemIndex) => {
        const classified = classifyFromMetadata({ title: item.title, channel: item.channel })
        events.push({
          id: `demo-${day.offset}-${sessionIndex}-${itemIndex}`,
          timestamp: new Date(cursor).toISOString(),
          platform: 'youtube',
          contentType: item.format,
          contentId: slug(item.title),
          title: item.title,
          channel: item.channel,
          category: classified.category,
          durationSeconds: item.seconds,
          sessionId,
          eventType: 'content_view',
          source: 'demo',
          classification: classified.classification,
          scrollDistancePx: null,
        })
        cursor += item.seconds * 1000 + 5000
      })
    })
  }

  const scrollDay = new Date(now)
  scrollDay.setHours(9, 5, 0, 0)
  events.push({
    id: 'demo-scroll-1',
    timestamp: scrollDay.toISOString(),
    platform: 'youtube',
    contentType: 'page',
    contentId: 'youtube-home',
    title: 'YouTube home',
    channel: '',
    category: 'other',
    durationSeconds: 0,
    sessionId: 'demo-0-0',
    eventType: 'scroll',
    source: 'demo',
    classification: {
      confidence: 0.3,
      method: 'rules',
      explanation: 'Sample scroll distance for the demo day. The active extension does not currently send scroll events.',
      userCorrected: false,
    },
    scrollDistancePx: 4200,
  })
  return events
}
