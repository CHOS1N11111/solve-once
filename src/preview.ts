import type { Ticket } from './data.ts'
import type { Language } from './languages.ts'
import { lessonEvidence } from './learning.ts'
import { investigate, localized, memoryStatus, type Memory } from './workspace.ts'

export type Probe = {
  outcome: 'reuse' | 'excluded' | 'denied' | 'missing' | 'ambiguous' | 'translation' | 'inactive' | 'unrelated'
  language: Language
  fix?: string
  conditions?: string[]
}

function sameVersion(left: Memory, right: Memory, language: Language) {
  return left.id === right.id && left.articleId === right.articleId && left.sourceId === right.sourceId
    && left.agent === right.agent && left.language === right.language && left.fix === right.fix
    && left.reviewedAt === right.reviewedAt && left.expiresAt === right.expiresAt
    && localized(left, language) === localized(right, language)
    && JSON.stringify(left.lesson) === JSON.stringify(right.lesson)
}

// This is a read-only rehearsal of workspace routing, without publication,
// retrieval, model calls or any dependency on the sample ticket sequence.
export function probeFix(query: string, target: Memory, memories: Memory[], now = Date.now()): Probe {
  const ticket: Ticket = {
    id: 'preview', name: 'Preview', company: 'Local preview', subject: '', message: query,
    age: 0, priority: 'Normal', category: 'Other', agent: 'Iris',
  }
  // A proposed fix may extend the workspace, but must never replace a current
  // version or hide a competing solution. Existing IDs are already represented.
  const candidates = memories.some(memory => memory.id === target.id) ? memories : [...memories, target]
  const decision = investigate(ticket, candidates, now)
  const { language } = decision
  const result = (outcome: Probe['outcome'], conditions?: string[]): Probe => ({
    outcome, language, ...(conditions?.length ? { conditions } : {}),
  })
  if (decision.reason === 'ambiguous' || decision.reason === 'conflict') return result('ambiguous')
  if (decision.article && decision.article.id !== target.articleId) return result('unrelated')
  if (target.lesson) {
    const evidence = lessonEvidence(target.lesson, query)
    if (evidence.excluded.length) return result('excluded', evidence.excluded)
    if (evidence.denied.length) return result('denied', evidence.denied)
    if (evidence.missing.length) {
      return evidence.missing.length === target.lesson.conditions.length
        ? result('unrelated') : result('missing', evidence.missing)
    }
    if (!evidence.matched) return result('unrelated')
  }
  if (memoryStatus(target, now) === 'conflict') return result('ambiguous')
  if (memoryStatus(target, now) !== 'active') return result('inactive')
  if (decision.article?.id !== target.articleId) return result('unrelated')
  if (decision.reason === 'translation') return result('translation')
  if (decision.blocked) return result('inactive')
  if (!decision.memory || !sameVersion(decision.memory, target, language)
    || decision.fix !== localized(target, language) || !decision.fix.trim()) return result('unrelated')
  return { outcome: 'reuse', language, fix: decision.fix }
}
