import { CATEGORY_LABELS, type Category, type Classification } from './types'

type Rule = { category: Category; terms: string[] }

const RULES: Rule[] = [
  { category: 'education', terms: ['lecture', 'tutorial', 'course', 'lesson', 'study', 'university', 'textbook', 'explained'] },
  { category: 'career', terms: ['resume', 'interview', 'productivity', 'career', 'workplace', 'excel'] },
  { category: 'technology', terms: ['programming', 'software', 'typescript', 'linux', 'developer', 'compiler', 'algorithm'] },
  { category: 'gaming', terms: ['gameplay', 'walkthrough', 'minecraft', 'fortnite', 'speedrun', 'gaming'] },
  { category: 'comedy', terms: ['comedy', 'sketch', 'standup', 'funny'] },
  { category: 'news', terms: ['news', 'headline', 'election', 'bulletin'] },
  { category: 'vlogs', terms: ['vlog', 'day in the life'] },
  { category: 'lifestyle', terms: ['routine', 'recipe', 'fashion', 'cooking'] },
  { category: 'entertainment', terms: ['trailer', 'movie', 'music video', 'celebrity', 'official video', 'soundtrack'] },
]

function hits(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text)
}

export function classifyFromMetadata(input: { title: string; channel?: string }): {
  category: Category
  classification: Classification
} {
  const text = `${input.title} ${input.channel ?? ''}`.trim()
  let best: { category: Category; terms: string[] } = { category: 'other', terms: [] }

  for (const rule of RULES) {
    const matched = rule.terms.filter((term) => hits(text, term))
    if (matched.length > best.terms.length) {
      best = { category: rule.category, terms: matched }
    }
  }

  const metadataNote = 'This uses words in the title and channel only. It does not assess the video.'
  if (best.terms.length === 0) {
    return {
      category: 'other',
      classification: {
        confidence: 0.3,
        method: 'rules',
        explanation: `The title and channel did not match the configured word lists, so the category is Other. ${metadataNote}`,
        userCorrected: false,
      },
    }
  }

  return {
    category: best.category,
    classification: {
      confidence: best.terms.length >= 2 ? 0.74 : 0.56,
      method: 'rules',
      explanation: `Matched “${best.terms.join('”, “')}” in the title or channel. The word list assigns ${CATEGORY_LABELS[best.category]}. ${metadataNote}`,
      userCorrected: false,
    },
  }
}
