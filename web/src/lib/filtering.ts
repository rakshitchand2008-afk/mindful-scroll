import { CATEGORY_LABELS, type Category, type Preferences } from './types'

export type FilterMark = 'aligned' | 'reduce' | 'neutral'

export function markCategory(category: Category, prefs: Preferences): { mark: FilterMark; reason: string } {
  if (prefs.reduceCategories.includes(category)) {
    return {
      mark: 'reduce',
      reason: `${CATEGORY_LABELS[category]} is on your reduce list. This is a label for your review. It does not change YouTube recommendations.`,
    }
  }
  if (prefs.preferredCategories.includes(category) || (prefs.prioritizeEducationCareer && (category === 'education' || category === 'career'))) {
    return {
      mark: 'aligned',
      reason: `${CATEGORY_LABELS[category]} matches a category you asked to keep visible.`,
    }
  }
  return {
    mark: 'neutral',
    reason: `${CATEGORY_LABELS[category]} is neither preferred nor on the reduce list.`,
  }
}

export function toggleCategory(list: Category[], category: Category, enabled: boolean): Category[] {
  if (enabled) return list.includes(category) ? list : [...list, category]
  return list.filter((item) => item !== category)
}
