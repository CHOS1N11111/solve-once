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

function containsTerm(haystack: string, term: string) {
  return haystack.includes(/\p{Script=Han}/u.test(term) ? term : ' ' + term + ' ')
}

function unconfirmedAccess(phrases: string[], lesson: Lesson) {
  return phrases.some(phrase => {
    const related = /\b(?:it|its|them)\b|\bcan (?:edit|save)$/.test(phrase)
      || /^(?:(?:my|our|the) )?(?:ownership|permissions?|editing rights|editing access) (?:is|are|remains?)\b/.test(phrase)
      || lesson.conditions.some(group => words(group).some(term => containsTerm(' ' + phrase + ' ', term)))
    if (!related) return false
    return /\b(?:do not know|don t know|cannot confirm|can t confirm|not sure|unsure|have not confirmed|has not confirmed|nobody knows) (?:(?:yet|about) )?(?:who (?:owns|can edit|can save)|(?:whether|if) (?:\w+ ){0,5}(?:own|owns|have permission|has permission|can edit|can save)|(?:(?:the|my|our) )?(?:ownership|permissions?|editing rights|editing access))\b/.test(phrase)
      || /\b(?:ownership|permissions?|editing (?:rights|access|permission)|ability to (?:edit|save))(?: to (?:edit|save))? (?:is|are|remains?) (?:still )?(?:unconfirmed|unknown|uncertain|not (?:yet )?(?:confirmed|verified|checked))\b/.test(phrase)
  })
}

function hypotheticalTerm(phrases: string[], term: string) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(/\p{Script=Han}/u.test(term) ? escaped : `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu')
  let hypothetical = false
  for (const phrase of phrases) {
    for (const match of phrase.matchAll(pattern)) {
      const before = phrase.slice(0, match.index).trimEnd()
      const after = phrase.slice(match.index + match[0].length)
      const uncertain = /(?:^| )(?:maybe|perhaps|possibly|suggested|suspects?|suspected)(?: (?:that|it|is|was|be|the|a|an|our|my)){0,4}$/.test(before)
        || /(?:^| )(?:may|might|could) be(?: (?:the|a|an))?$/.test(before)
        || /^ (?:as )?(?:a )?(?:possible|potential|suspected|unconfirmed) (?:cause|reason|explanation)\b/.test(after)
        || /^ (?:may|might|could) be (?:the |a )?(?:cause|reason|explanation)\b/.test(after)
      if (!uncertain) return false
      hypothetical = true
    }
  }
  return hypothetical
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

// Retrieval includes uncertain, denied and excluded candidates for later review.
export function lessonCandidate(lesson: Lesson, text: string): boolean {
  if (!validLesson(lesson)) return false
  const haystack = ' ' + normalize(text) + ' '
  return lesson.conditions.every(group => words(group).some(term => containsTerm(haystack, term)))
}

export function lessonEvidence(lesson: Lesson, text: string): { matched: boolean; missing: string[]; denied: string[]; excluded: string[] } {
  if (!validLesson(lesson)) return { matched: false, missing: [], denied: [], excluded: [] }
  const haystack = ' ' + normalize(text) + ' '
  const matches = (term: string) => containsTerm(haystack, term)
  const phrases = text.split(/[.!?;,\n]|\b(?:but|however)\b/iu).map(normalize)
  const missing: string[] = unconfirmedAccess(phrases, lesson) ? ['Confirmed access prerequisites'] : []
  const denied: string[] = []
  for (const group of lesson.conditions) {
    const terms = words(group)
    if (!terms.some(term => matches(term) && !hypotheticalTerm(phrases, term))) missing.push(group)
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
