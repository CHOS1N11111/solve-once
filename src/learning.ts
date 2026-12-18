import type { Article } from './data.ts'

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

export function lessonMatches(lesson: Lesson, text: string) {
  if (!validLesson(lesson)) return false
  const haystack = ' ' + normalize(text) + ' '
  const token = (term: string) => /\p{Script=Han}/u.test(term) ? term : ' ' + term + ' '
  const matches = (term: string) => haystack.includes(token(term))
  // A denied prerequisite is unsafe even when the subject also suggests it.
  // Match whole alternatives so an explicit condition like "not arriving" works.
  const denied = (term: string) => {
    const needle = token(term)
    for (let pos = haystack.indexOf(needle); pos !== -1; pos = haystack.indexOf(needle, pos + 1)) {
      const before = haystack.slice(Math.max(0, pos - 32), pos).trimEnd()
      if (/(?:^| )(?:no|not|never|without|didn t|doesn t|isn t|haven t|hasn t|sin|nunca)(?: a| any| the)?$|(?:\u6ca1\u6709|\u5e76\u672a|\u672a\u66fe|\u4ece\u672a|\u4e0d\u662f)$/u.test(before)) return true
    }
    return false
  }
  return lesson.conditions.every(group => {
    const terms = words(group)
    return terms.some(matches) && !terms.some(denied)
  }) && !lesson.exclusions.some(group => words(group).some(matches))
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
