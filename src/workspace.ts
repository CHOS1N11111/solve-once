import { articles, tickets, type Article, type Ticket } from './data.ts'
import { detectLanguage, findIssues, guideFix, type Language } from './languages.ts'
import type { DraftResult } from './assist.ts'
import { lessonArticle, lessonId, lessonMatches, validLesson, type Lesson } from './learning.ts'

export const day = 86_400_000
export const languages: Language[] = ['en', 'zh', 'es']
type Reviewer = 'alex' | 'sample'
export type MemoryStatus = 'active' | 'expired' | 'incorrect' | 'retired' | 'conflict'

export type Memory = {
  lesson?: Lesson
  id: string
  articleId: string
  sourceId: string
  fix: string
  agent: Ticket['agent']
  archived: boolean
  reviewedBy: Reviewer
  reviewedAt: number
  expiresAt: number
  language: Language
  translations: Partial<Record<Language, string>>
  flag?: 'incorrect' | 'conflict'
  note?: string
  replaces?: string
}

type Resolution = {
  fix: string
  articleId?: string
  usedId?: string
  createdId?: string
  escalated: boolean
  reviewedBy: Reviewer
  language: Language
  reused: boolean
  heldFor?: Decision['reason']
  check?: Omit<DraftResult, 'fix'> & { model: boolean; meko: boolean; edited: boolean }
}

export type Workspace = {
  extra: Ticket[]
  memories: Memory[]
  resolved: Record<string, Resolution>
  escalations: Record<string, string>
}

export type Decision = {
  article?: Article
  memory?: Memory
  fix: string
  language: Language
  blocked: boolean
  reason?: Exclude<MemoryStatus, 'active'> | 'translation' | 'ambiguous'
  review?: Memory
}

type Review = { now?: number; lifetimeDays?: number; reviewedBy?: Reviewer; lesson?: Lesson }
const sourceTickets = ['1013', '1015', '1017', '1019', '1020', '1022', '1024', '1034', '1036']

function validity(options: Review) {
  const reviewedAt = options.now ?? Date.now()
  const days = options.lifetimeDays ?? 30
  if (![7, 30, 90].includes(days)) throw new Error('Invalid review period.')
  return { reviewedBy: options.reviewedBy ?? 'alex', reviewedAt, expiresAt: reviewedAt + days * day }
}

export function memoryStatus(memory: Memory, now = Date.now()): MemoryStatus {
  if (memory.flag === 'incorrect') return 'incorrect'
  if (memory.archived) return 'retired'
  if (memory.flag === 'conflict') return 'conflict'
  if (!Number.isFinite(memory.expiresAt) || memory.expiresAt <= now) return 'expired'
  return 'active'
}

export function emptyWorkspace(): Workspace {
  return { extra: [], memories: [], resolved: {}, escalations: {} }
}

function issueText(ticket: Ticket) {
  return ticket.subject + ' ' + ticket.message
}

export function match(ticket: Ticket): Article | undefined {
  const matches = findIssues(issueText(ticket))
  return matches.length === 1 ? matches[0] : undefined
}

// Only exact guide text has vetted equivalents. A revision starts with one approved language.
function translations(article: Article, language: Language, fix: string): Memory['translations'] {
  if (guideFix(article, language) !== fix) return {}
  return Object.fromEntries(languages.filter(lang => lang !== language).map(lang => [lang, guideFix(article, lang)]))
}

export function localized(memory: Memory, language: Language) {
  return (memory.language === language ? memory.fix : memory.translations[language]) ?? ''
}

// A withdrawal covers every language of that version, even if text is pasted into a different field.
function checkCorrection(state: Workspace, articleId: string, fix: string, variants: Memory['translations'] = {}) {
  const normalize = (text: string) => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
  const proposed = new Set([fix, ...Object.values(variants)].map(normalize))
  for (const memory of state.memories) {
    if (memory.articleId !== articleId || memory.flag !== 'incorrect') continue
    if ([memory.fix, ...Object.values(memory.translations)].some(text => proposed.has(normalize(text)))) {
      throw new Error('A reported mistake cannot be shared again. Correct the text first.')
    }
  }
}

export function investigate(ticket: Ticket, memories: Memory[], now = Date.now()): Decision {
  const language = detectLanguage(issueText(ticket))
  const matches = findIssues(issueText(ticket))
  const seen = new Set<string>()
  for (const { articleId, lesson } of memories) {
    if (!lesson || seen.has(articleId)) continue
    seen.add(articleId)
    if (lessonMatches(lesson, issueText(ticket)) && lessonId(lesson) === articleId) matches.push(lessonArticle(lesson))
  }
  if (matches.length !== 1) {
    return { language, blocked: matches.length > 1, reason: matches.length ? 'ambiguous' : undefined, fix: '' }
  }
  const article = matches[0]
  const versions = memories.filter(m => m.articleId === article.id)
  if (!versions.length) return { language, article, blocked: false, fix: guideFix(article, language) }

  // An unresolved conflict invalidates the entire issue, regardless of array order.
  const candidates = versions.filter(m => ['active', 'conflict'].includes(memoryStatus(m, now)))
  const review = candidates[0] ?? versions.find(m => !m.archived) ?? versions[0]
  const status = memoryStatus(review, now)
  const blocked = { article, language, blocked: true, review, fix: '' }
  if (candidates.length > 1) return { ...blocked, reason: 'conflict' }
  if (status !== 'active') return { ...blocked, reason: status }
  const fix = localized(review, language)
  if (!fix) return { ...blocked, reason: 'translation' }
  return { article, language, blocked: false, memory: review, fix }
}

export function escalate(state: Workspace, ticket: Ticket, reason: string): Workspace {
  if (!reason.trim() || state.resolved[ticket.id]) throw new Error('A pending case and a reason are required.')
  return { ...state, escalations: { ...state.escalations, [ticket.id]: reason.trim() } }
}

function current(state: Workspace, id: string, allowed: MemoryStatus[], now = Date.now()) {
  const memory = state.memories.find(m => m.id === id)
  if (!memory || !allowed.includes(memoryStatus(memory, now))) throw new Error('This version is no longer available for that action.')
  return memory
}

function revise(state: Workspace, id: string, patch: Partial<Memory>): Workspace {
  return { ...state, memories: state.memories.map(m => m.id === id ? { ...m, ...patch } : m) }
}

export function archiveMemory(state: Workspace, id: string): Workspace {
  current(state, id, ['active', 'expired'])
  return revise(state, id, { archived: true })
}

export function markIncorrect(state: Workspace, id: string, reason: string, now = Date.now()): Workspace {
  current(state, id, ['active', 'expired'], now)
  if (!reason.trim()) throw new Error('Explain the error before withdrawing this fix.')
  return revise(state, id, { archived: true, flag: 'incorrect', note: reason.trim() })
}

export function expireMemory(state: Workspace, id: string, now = Date.now()): Workspace {
  current(state, id, ['active'], now)
  return revise(state, id, { expiresAt: now })
}

export function approveTranslation(state: Workspace, id: string, language: Language, text: string, now = Date.now()): Workspace {
  const memory = current(state, id, ['active'], now)
  const translated = text.trim()
  if (!languages.includes(language) || language === memory.language || !translated || translated.length > 2000 ||
      localized(memory, language) === translated) throw new Error('Provide a different translation in another language.')
  checkCorrection(state, memory.articleId, translated)
  const variants = { ...memory.translations, [language]: translated }
  if (!localized(memory, language)) return revise(state, id, { translations: variants })
  const replacement: Memory = {
    ...memory, id: 'revision-' + (state.memories.length + 1), reviewedAt: now, reviewedBy: 'alex',
    translations: variants, replaces: id,
  }
  return { ...state, memories: [replacement, ...revise(state, id, { archived: true }).memories] }
}

// Scope reviews keep the procedure and its original review deadline intact.
export function reviseExclusions(state: Workspace, id: string, exclusions: string[], now = Date.now()): Workspace {
  const original = current(state, id, ['active'], now)
  if (!original.lesson || !validLesson(original.lesson) || lessonId(original.lesson) !== original.articleId) {
    throw new Error('Only a taught specialist fix can have its exclusions reviewed.')
  }
  const related = state.memories.filter(memory => memory.articleId === original.articleId)
  if (related[0].id !== id || related.some(memory => memory.id !== id && !memory.archived)) {
    throw new Error('Review the current version instead.')
  }
  if (!Number.isSafeInteger(now) || now < original.reviewedAt) throw new Error('Provide a valid review time.')
  if (!Array.isArray(exclusions) || exclusions.some(row => typeof row !== 'string' || /[\r\n\0]/.test(row))) {
    throw new Error('Provide one exclusion per line.')
  }
  const cleaned = exclusions.map(row => row.trim().replace(/\s+/g, ' ')).filter(Boolean)
  const lesson = { ...structuredClone(original.lesson), exclusions: cleaned }
  if (!validLesson(lesson)) throw new Error('Provide up to five valid, distinct exclusions without repeating a required condition.')
  const signature = (rows: string[]) => JSON.stringify(rows.map(row => row.split('|').map(term =>
    term.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(),
  ).sort()).sort())
  if (signature(cleaned) === signature(original.lesson.exclusions)) throw new Error('Change the exclusions before approving a scope revision.')
  const source = state.extra.find(ticket => ticket.id === original.sourceId) ?? tickets.find(ticket => ticket.id === original.sourceId)
  if (!source) throw new Error('The source ticket is unavailable. Restore it before reviewing the scope.')
  if (!lessonMatches(lesson, issueText(source))) throw new Error('The source ticket must remain within the approved scope.')
  checkCorrection(state, original.articleId, original.fix, original.translations)
  const replacement: Memory = {
    ...original, id: 'revision-' + (state.memories.length + 1), lesson,
    translations: { ...original.translations }, reviewedAt: now, reviewedBy: 'alex', replaces: id,
  }
  return { ...state, memories: [replacement, ...revise(state, id, { archived: true }).memories] }
}

// Revalidate an expired fix, replace a withdrawn one or approve a correction.
// Published replies retain their original memory IDs and text.
export function reviseMemory(state: Workspace, id: string, text: string, options: Review = {}): Workspace {
  const original = current(state, id, ['active', 'expired', 'incorrect'], options.now)
  const fix = text.trim()
  const same = fix === original.fix
  if (!fix || fix.length > 2000 || (same && memoryStatus(original, options.now) !== 'expired')) {
    throw new Error('A correction needs a different, nonempty fix.')
  }
  const related = state.memories.filter(m => m.articleId === original.articleId)
  if (related[0].id !== id || related.some(m => m.id !== id && !m.archived)) throw new Error('Review the current version instead.')
  const article = articles.find(a => a.id === original.articleId)
  const replacement: Memory = {
    id: 'revision-' + (state.memories.length + 1), articleId: original.articleId,
    sourceId: original.sourceId, agent: original.agent, archived: false, replaces: id,
    language: original.language, fix, ...validity(options),
    translations: same ? original.translations : article ? translations(article, original.language, fix) : {},
    ...(original.lesson && { lesson: original.lesson }),
  }
  checkCorrection(state, original.articleId, fix, replacement.translations)
  const previous = revise(state, id, { archived: true })
  return { ...previous, memories: [replacement, ...previous.memories] }
}

export function resolveConflict(state: Workspace, id: string, options: Review = {}): Workspace {
  const winner = current(state, id, ['conflict'], options.now)
  checkCorrection(state, winner.articleId, winner.fix, winner.translations)
  const history = state.memories.filter(m => m.id !== id).map(m => {
    if (m.articleId !== winner.articleId || m.archived) return m
    return { ...m, flag: undefined, archived: true, note: 'Superseded during conflict review.' }
  })
  return { ...state, memories: [{ ...winner, flag: undefined, ...validity(options) }, ...history] }
}

export function rejectConflict(state: Workspace, id: string, reason: string): Workspace {
  const candidate = current(state, id, ['conflict'])
  if (!reason.trim()) throw new Error('Explain why none of the proposals can be reused.')
  return { ...state, memories: state.memories.map(memory =>
    memory.articleId === candidate.articleId && memoryStatus(memory) === 'conflict'
      ? { ...memory, archived: true, flag: 'incorrect' as const, note: reason.trim() }
      : memory) }
}

export function resolveTicket(state: Workspace, ticket: Ticket, fix: string, share = true, options: Review & { reusableFix?: string } = {}): Workspace {
  fix = fix.trim()
  if (!fix || fix.length > 2000 || state.resolved[ticket.id]) throw new Error('Invalid or duplicate resolution.')
  const decision = investigate(ticket, state.memories, options.now)
  const { memory, language, reason, fix: suggestion } = decision
  const lesson = options.lesson
  // A personalized reply may mention a file size, date or other one-off detail.
  // The reviewer can approve the reusable procedure separately for this issue.
  const sharedFix = options.reusableFix === undefined ? fix : options.reusableFix.trim()
  if (options.reusableFix !== undefined && (!share || !decision.article || decision.blocked || !suggestion ||
      lesson || !sharedFix || sharedFix.length > 2000)) {
    throw new Error('Review the reusable steps for an eligible issue before sharing.')
  }
  if (lesson && (!share || decision.article || reason || !validLesson(lesson) || !lessonMatches(lesson, issueText(ticket)) ||
      state.memories.some(m => m.articleId === lessonId(lesson)))) {
    throw new Error('Define at least two distinct conditions that match this new issue. Check the exclusions and existing fixes.')
  }
  const article = lesson ? lessonArticle(lesson) : decision.article
  const scope = lesson ?? memory?.lesson ?? decision.review?.lesson
  const reused = Boolean(memory && fix === suggestion)
  const resolution: Resolution = {
    fix, articleId: article?.id, usedId: memory?.id, escalated: Boolean(state.escalations[ticket.id]),
    reviewedBy: options.reviewedBy ?? 'alex', language, reused, heldFor: reason,
  }
  let memories = state.memories
  if (share && article && (!memory || sharedFix !== suggestion)) {
    if (reason === 'conflict' || reason === 'translation') throw new Error('Review the existing memory first.')
    const variants = scope ? {} : translations(article, language, sharedFix)
    checkCorrection(state, article.id, sharedFix, variants)
    if (memory) {
      memories = revise(state, memory.id, { flag: 'conflict' }).memories
    } else {
      memories = memories.map(m => m.articleId === article.id && !m.archived ? { ...m, archived: true } : m)
    }
    resolution.createdId = 'fix-' + ticket.id
    memories = [{
      id: resolution.createdId, articleId: article.id, agent: ticket.agent, language, fix: sharedFix,
      sourceId: ticket.id, archived: false, ...validity(options), translations: variants,
      ...(scope && { lesson: structuredClone(scope) }),
      flag: memory ? 'conflict' : undefined,
    }, ...memories]
  }
  return { ...state, memories, resolved: { ...state.resolved, [ticket.id]: resolution } }
}

export function initialWorkspace(now = Date.now()): Workspace {
  let state = emptyWorkspace()
  for (const id of sourceTickets) {
    const ticket = tickets.find(t => t.id === id)!
    state = resolveTicket(state, ticket, investigate(ticket, state.memories, now).fix, true, { reviewedBy: 'sample', now })
  }
  return state
}

// Earlier workspaces had no review dates. Start their first review window once on upgrade.
export function upgradeWorkspace(state: Workspace, now = Date.now()): Workspace {
  const reviewer = (id: string): Reviewer => sourceTickets.includes(id) ? 'sample' : 'alex'
  const memories = state.memories.map(memory => {
    if (memory.language && memory.translations && memory.reviewedAt != null) return { ...memory }
    const article = articles.find(a => a.id === memory.articleId)
    return { ...memory, ...validity({ now, reviewedBy: reviewer(memory.sourceId) }), language: 'en' as const,
      translations: article ? translations(article, 'en', memory.fix) : {} }
  })
  for (const issue of new Set(memories.map(m => m.articleId))) {
    const competing = memories.filter(m => m.articleId === issue && !m.archived && memoryStatus(m, now) !== 'expired')
    if (competing.length > 1) for (const memory of competing) memory.flag = 'conflict'
  }
  const resolved = Object.fromEntries(Object.entries(state.resolved).map(([id, r]) => [id,
    r.language ? r : { ...r, reviewedBy: reviewer(id), language: 'en' as const,
      reused: Boolean(r.usedId && memories.find(m => m.id === r.usedId)?.fix === r.fix) }]))
  return { ...state, memories, resolved }
}

export function newTicket(state: Workspace, subject: string, message: string): Ticket {
  const ticket: Ticket = {
    id: String(Number(tickets[0].id) + state.extra.length + 1),
    name: 'Demo Customer', company: 'Orbit sandbox', priority: 'Normal',
    age: 0, subject: subject.trim(), message: message.trim(),
    category: 'Other', agent: state.extra.length % 2 ? 'Iris' : 'Theo',
  }
  ticket.category = investigate(ticket, state.memories).article?.category ?? 'Other'
  return ticket
}

export function reuseCount(state: Workspace, memory: Memory) {
  return Object.values(state.resolved).filter(r => r.usedId === memory.id && r.reused).length
}

export function ticketDecision(state: Workspace, ticket: Ticket): Decision {
  const result = state.resolved[ticket.id]
  if (!result) return investigate(ticket, state.memories)
  const lesson = state.memories.find(m => m.articleId === result.articleId)?.lesson
  return {
    article: lesson ? lessonArticle(lesson) : articles.find(a => a.id === result.articleId),
    memory: state.memories.find(m => m.id === result.usedId),
    language: result.language, fix: result.fix, blocked: false,
  }
}
