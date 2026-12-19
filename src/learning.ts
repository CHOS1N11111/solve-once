import type { Article } from './data.ts'
import { deniedTerm } from './negation.ts'

// A reviewer defines the scope of a new issue. Every condition must match.
// Alternatives within one condition are separated by a vertical bar.
export type Lesson = { title: string; conditions: string[]; exclusions: string[] }

function normalize(text: string) {
  return text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function words(text: string) {
  return text.split('|').map(normalize)
}

export function validLesson(input: unknown): input is Lesson {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const { title, conditions, exclusions } = input as Lesson
  if (Object.keys(input).length !== 3 || typeof title !== 'string' || !title.trim() || title.length > 90 ||
      !Array.isArray(conditions) || conditions.length < 2 || conditions.length > 5 ||
      !Array.isArray(exclusions) || exclusions.length > 5) return false
  const seen = new Set<string>()
  for (const group of [...conditions, ...exclusions]) {
    if (typeof group !== 'string' || group.length > 100) return false
    const alternatives = words(group)
    if (alternatives.length > 6) return false
    for (const term of alternatives) {
      if (term.length < 2 || term.length > 48 || seen.has(term)) return false
      seen.add(term)
    }
  }
  return true
}

export function lessonId(lesson: Lesson) {
  // A revision may change a title or an exclusion without creating a new issue.
  return 'lesson:' + JSON.stringify(lesson.conditions.map(group => words(group).sort()).sort())
}

export function lessonEvidence(lesson: Lesson, text: string): { matched: boolean; missing: string[]; denied: string[]; excluded: string[] } {
  if (!validLesson(lesson)) return { matched: false, missing: [], denied: [], excluded: [] }
  const haystack = ' ' + normalize(text) + ' '
  const token = (term: string) => /\p{Script=Han}/u.test(term) ? term : ' ' + term + ' '
  const matches = (term: string) => haystack.includes(token(term))
  const missing: string[] = []
  const denied: string[] = []
  for (const group of lesson.conditions) {
    const terms = words(group)
    if (!terms.some(matches)) missing.push(group)
    // A denied prerequisite is unsafe even when another mention is positive.
    // Match whole alternatives so an explicit condition like "not arriving" works.
    if (terms.some(term => deniedTerm(text, term))) denied.push(group)
  }
  // Exclusions remain conservative, including explicitly denied exclusions.
  const excluded = lesson.exclusions.filter(group => words(group).some(matches))
  return { matched: !missing.length && !denied.length && !excluded.length, missing, denied, excluded }
}

export function lessonMatches(lesson: Lesson, text: string) {
  return lessonEvidence(lesson, text).matched
}

export function lessonArticle(lesson: Lesson): Article {
  return {
    id: lessonId(lesson), title: lesson.title, category: 'Specialist', terms: lesson.conditions.map(words),
    excerpt: 'Requires ' + lesson.conditions.join(' + ') +
      (lesson.exclusions.length ? '. Excludes ' + lesson.exclusions.join(', ') : ''), fix: '',
  }
}

export const boardExample = {
  subject: 'Board freezes when pinning a lane',
  message: 'Orbit stops responding when I pin a swimlane on our team board. Other views work.',
  lesson: {
    title: 'Board freeze after pinning a lane',
    conditions: ['board | kanban', 'pin | pinned | pinning', 'lane | swimlane', 'freeze | freezes | frozen | hangs | stalls'],
    exclusions: ['offline', 'resolved'],
  },
  fix: 'Open the board in List view, unpin the lane from the view menu, then reload the board before pinning it again.',
  repeat: 'My kanban view hangs after I pin a swimlane. How do I get my board back?',
} satisfies { subject: string; message: string; lesson: Lesson; fix: string; repeat: string }
