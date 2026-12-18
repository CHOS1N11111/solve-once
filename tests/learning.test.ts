import assert from 'node:assert/strict'
import test from 'node:test'
import { boardExample, lessonArticle, lessonId, lessonMatches, validLesson, type Lesson } from '../src/learning.ts'
import { tickets, type Ticket } from '../src/data.ts'
import {
  approveTranslation, archiveMemory, day, emptyWorkspace, expireMemory, investigate,
  markIncorrect, resolveConflict, resolveTicket, reviseMemory, type Workspace,
} from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const scope = () => structuredClone(boardExample.lesson)
const text = boardExample.subject + ' ' + boardExample.message
function ticket(id: string, subject = boardExample.subject, message = boardExample.message): Ticket {
  return { ...tickets[0], id, subject, message, agent: id === '9001' ? 'Theo' : 'Iris' }
}
function taught(lesson: Lesson = scope()): Workspace {
  return resolveTicket(emptyWorkspace(), ticket('9001'), boardExample.fix, true, { lesson, now })
}

test('lesson input enforces bounded condition groups, aliases and normalized uniqueness', () => {
  const two: Lesson = { title: 'A scoped review', conditions: ['board', 'pinning'], exclusions: [] }
  assert.equal(validLesson(two), true)
  assert.equal(validLesson({ ...two, conditions: ['board'] }), false)
  assert.equal(validLesson({ ...two, conditions: ['board', 'pinning', 'lane', 'freeze', 'sidebar'] }), true)
  assert.equal(validLesson({ ...two, conditions: ['board', 'pinning', 'lane', 'freeze', 'sidebar', 'project'] }), false)
  assert.equal(validLesson({ ...two, conditions: ['aa | bb | cc | dd | ee | ff', 'pinning'] }), true)
  assert.equal(validLesson({ ...two, conditions: ['aa | bb | cc | dd | ee | ff | gg', 'pinning'] }), false)
  for (const malformed of [
    null, [], {}, { ...two, extra: true }, { ...two, title: ' ' }, { ...two, title: 'x'.repeat(91) },
    { ...two, conditions: ['a', 'pinning'] }, { ...two, conditions: ['x'.repeat(49), 'pinning'] },
    { ...two, conditions: ['board |', 'pinning'] }, { ...two, conditions: ['board', 2] },
    { ...two, conditions: ['board | BOARD', 'pinning'] }, { ...two, conditions: ['Café', 'cafe'] },
    { ...two, conditions: ['board', 'BOARD!'] }, { ...two, exclusions: ['Board'] },
    { ...two, exclusions: ['offline', 'OFFLINE'] }, { ...two, exclusions: ['aa', 'bb', 'cc', 'dd', 'ee', 'ff'] },
    { ...two, conditions: ['board '.repeat(20), 'pinning'] },
  ]) assert.equal(validLesson(malformed), false)
})

test('scope identity ignores alias and condition order, title and exclusions without merging AND groups', () => {
  const original = scope()
  const reordered = {
    title: 'Renamed scope', conditions: original.conditions.map(group => group.split('|').reverse().join(' | ')).reverse(),
    exclusions: ['disconnected'],
  }
  assert.equal(validLesson(reordered), true)
  assert.equal(lessonId(original), lessonId(reordered))
  assert.notEqual(lessonId({ title: 'One', conditions: ['board | kanban', 'pinning'], exclusions: [] }),
    lessonId({ title: 'Two', conditions: ['board', 'kanban | pinning'], exclusions: [] }))
  const article = lessonArticle(original)
  assert.equal(article.id, lessonId(original))
  assert.equal(article.category, 'Specialist')
  assert.equal(article.fix, '')
  assert.match(article.excerpt, /Requires.*Excludes/)
})

test('matching uses AND between groups, OR within aliases, word boundaries and exclusions', () => {
  const lesson = scope()
  assert.equal(lessonMatches(lesson, text), true)
  assert.equal(lessonMatches(lesson, 'KANBAN hangs after a pinned swimlane.'), true)
  for (const miss of [
    'The board freezes on a lane.', 'Pinning a swimlane freezes the display.',
    'The board freezes while pinning.', 'The board works after pinning a lane.',
    'A billboard freezes after pinning a lane.', 'The board freezes on a lane while spinning.',
    'The board has a frozenish lane while pinning.', text + ' This happens offline.', text + ' Already resolved.',
  ]) assert.equal(lessonMatches(lesson, miss), false, miss)
  assert.equal(lessonMatches({ ...lesson, exclusions: ['offline | disconnected'] }, text + ' disconnected'), false)
})

test('negated condition mentions do not teach or retrieve an unrelated pinning solution', () => {
  for (const negated of [
    'Board freezes on a swimlane. No pinning was performed.',
    'The kanban lane hangs and was never pinned.',
    'Board freezes on a lane without pinning it.',
  ]) {
    assert.equal(lessonMatches(scope(), negated), false, negated)
    const request = ticket('9002', negated, 'Please investigate this separate issue.')
    assert.throws(() => resolveTicket(emptyWorkspace(), request, boardExample.fix, true, { lesson: scope(), now }))
    assert.equal(investigate(request, taught().memories, now).memory, undefined)
  }
  assert.equal(lessonMatches(scope(), 'The board freezes after pinning a lane, not when scrolling.'), true)
})

test('Chinese condition words match inside sentences and respect Chinese exclusions', () => {
  const lesson: Lesson = { title: 'A Chinese board scope', conditions: ['\u770b\u677f', '\u56fa\u5b9a', '\u6cf3\u9053', '\u5361\u4f4f'], exclusions: ['\u79bb\u7ebf'] }
  assert.equal(validLesson(lesson), true)
  assert.equal(lessonMatches(lesson, '\u628a\u6cf3\u9053\u56fa\u5b9a\u4ee5\u540e\u770b\u677f\u5c31\u5361\u4f4f\u4e86'), true)
  assert.equal(lessonMatches(lesson, '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u4ee5\u540e\u5361\u4f4f\uff0c\u800c\u4e14\u6b63\u5728\u79bb\u7ebf'), false)
  assert.equal(lessonMatches(lesson, '\u770b\u677f\u5728\u56fa\u5b9a\u4ee5\u540e\u5361\u4f4f\u4e86'), false)
})

test('teaching requires an unmatched ticket, matching scope, sharing and no existing scope identity', () => {
  const empty = emptyWorkspace()
  const nonmatching = { ...scope(), conditions: ['printer', 'offline'] }
  assert.throws(() => resolveTicket(empty, ticket('9001'), boardExample.fix, true, { lesson: nonmatching, now }))
  assert.throws(() => resolveTicket(empty, tickets[0], boardExample.fix, true, { lesson: scope(), now }))
  const ambiguous = ticket('9001', 'CSV export stuck and Slack notifications missing', 'Both issues need review.')
  assert.throws(() => resolveTicket(empty, ambiguous, boardExample.fix, true, {
    lesson: { title: 'Two known issues', conditions: ['csv', 'slack'], exclusions: [] }, now,
  }))
  assert.throws(() => resolveTicket(empty, ticket('9001'), boardExample.fix, false, { lesson: scope(), now }))
  const existing = taught()
  assert.throws(() => resolveTicket(existing, ticket('9002'), boardExample.fix, true, { lesson: scope(), now }))
  const retired = archiveMemory(existing, existing.memories[0].id)
  const excluded = ticket('9002', boardExample.subject, boardExample.message + ' The device is offline.')
  assert.equal(investigate(excluded, retired.memories, now).article, undefined)
  assert.throws(() => resolveTicket(retired, excluded, boardExample.fix, true, {
    lesson: { ...scope(), title: 'Same conditions with revised exclusions', exclusions: [] }, now,
  }))
  assert.deepEqual(empty, emptyWorkspace())
})

test('without explicit teaching an unknown resolution stays private, while an approved lesson supports a different agent', () => {
  const privateReply = resolveTicket(emptyWorkspace(), ticket('9001'), boardExample.fix, true, { now })
  assert.equal(privateReply.resolved['9001'].createdId, undefined)
  assert.equal(privateReply.memories.length, 0)
  assert.equal(investigate(ticket('9002'), privateReply.memories, now).fix, '')
  const lesson = scope()
  const state = taught(lesson)
  lesson.conditions[0] = 'unrelated'
  const request = ticket('9002', 'Another board issue', boardExample.repeat)
  const decision = investigate(request, state.memories, now)
  assert.equal(decision.memory?.sourceId, '9001')
  assert.notEqual(decision.memory?.agent, request.agent)
  assert.equal(decision.fix, boardExample.fix)
  const reused = resolveTicket(state, request, decision.fix, true, { now })
  assert.equal(reused.resolved['9002'].reused, true)
  assert.equal(reused.resolved['9002'].usedId, state.memories[0].id)
  assert.equal(reused.memories.length, 1)
})

test('expiry renewal, conflict selection and correction preserve the taught scope and source history', () => {
  const state = taught()
  const original = state.memories[0]
  const request = ticket('9002', 'A second case', boardExample.repeat)
  const expired = expireMemory(state, original.id, now)
  assert.equal(investigate(request, expired.memories, now).reason, 'expired')
  const renewed = reviseMemory(expired, original.id, original.fix, { now: now + 1, lifetimeDays: 7 })
  assert.deepEqual(renewed.memories[0].lesson, original.lesson)
  assert.equal(renewed.memories[0].articleId, original.articleId)
  assert.equal(renewed.memories[0].expiresAt, now + 1 + 7 * day)
  const correction = 'Switch to List view, unpin the frozen lane, reload and retry pinning once.'
  const competing = resolveTicket(renewed, request, correction, true, { now: now + 2 })
  assert.equal(investigate(ticket('9003'), competing.memories, now + 2).reason, 'conflict')
  assert.ok(competing.memories.filter(memory => !memory.archived).every(memory => lessonId(memory.lesson!) === original.articleId))
  const selected = resolveConflict(competing, competing.memories[0].id, { now: now + 3 })
  assert.equal(investigate(ticket('9003'), selected.memories, now + 3).fix, correction)
  const withdrawn = markIncorrect(selected, selected.memories[0].id, 'This step needs correction.', now + 4)
  const revised = reviseMemory(withdrawn, withdrawn.memories[0].id, correction + ' Confirm the lane responds.', { now: now + 5 })
  assert.deepEqual(revised.memories[0].lesson, original.lesson)
  assert.equal(revised.memories[0].articleId, original.articleId)
  assert.equal(revised.memories[0].sourceId, '9002')
  assert.equal(revised.resolved['9001'].fix, boardExample.fix)
  assert.equal(investigate(ticket('9004', boardExample.subject, boardExample.message + ' offline'), revised.memories, now + 5).memory, undefined)
})

test('custom lessons require separately approved translations and discard them when the remedy changes', () => {
  const lesson: Lesson = {
    title: 'Multilingual board scope', conditions: ['board | \u770b\u677f | tablero', 'pinning | \u56fa\u5b9a | fijar', 'lane | \u6cf3\u9053 | carril', 'freezes | \u5361\u4f4f | bloquea'],
    exclusions: ['offline | \u79bb\u7ebf | desconectado'],
  }
  let state = taught(lesson)
  const id = state.memories[0].id
  const chinese = ticket('9002', '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u5361\u4f4f', '\u8bf7\u5e2e\u5fd9\u6062\u590d\u8fd9\u4e2a\u770b\u677f\u3002')
  const spanish = ticket('9003', 'El tablero se bloquea al fijar un carril.', 'Necesito ayuda con el tablero.')
  for (const request of [chinese, spanish]) {
    const decision = investigate(request, state.memories, now)
    assert.equal(decision.reason, 'translation')
    assert.equal(decision.fix, '')
    assert.equal(decision.memory, undefined)
  }
  const chineseFix = '\u5207\u6362\u5230\u5217\u8868\u89c6\u56fe\uff0c\u53d6\u6d88\u56fa\u5b9a\u6cf3\u9053\u540e\u5237\u65b0\u770b\u677f\uff0c\u518d\u91cd\u65b0\u56fa\u5b9a\u3002'
  state = approveTranslation(state, id, 'zh', chineseFix, now)
  assert.equal(investigate(chinese, state.memories, now).fix, chineseFix)
  assert.equal(investigate(spanish, state.memories, now).reason, 'translation')
  state = resolveTicket(state, chinese, chineseFix, true, { now })
  assert.equal(state.resolved[chinese.id].reused, true)
  assert.equal(state.memories.length, 1)
  state = approveTranslation(state, id, 'es', 'Cambia a Lista, deja de fijar el carril y recarga el tablero.', now)
  assert.equal(investigate(spanish, state.memories, now).memory?.id, id)
  state = reviseMemory(state, id, boardExample.fix + ' Confirm the lane responds.', { now: now + 1 })
  assert.deepEqual(state.memories[0].lesson, lesson)
  assert.deepEqual(state.memories[0].translations, {})
  assert.equal(investigate(chinese, state.memories, now + 1).reason, 'translation')
})
