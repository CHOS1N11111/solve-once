import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, tickets } from '../src/data.ts'
import {
  approveTranslation, day, emptyWorkspace, investigate, markIncorrect, memoryStatus,
  newTicket, resolveTicket, reviseMemory,
} from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const chinese = '\u6309\u5468\u7b5b\u9009\u4efb\u52a1\u65e5\u671f\u5e76\u5206\u522b\u5bfc\u51fa\uff0c\u5408\u5e76 CSV \u65f6\u53ea\u4fdd\u7559\u4e00\u884c\u8868\u5934\u3002'
const spanish = 'Filtra las tareas por semanas, exporta cada intervalo y combina los CSV con una sola fila de encabezados.'

function seed(fix = articles[0].fix) {
  return resolveTicket(emptyWorkspace(), tickets[0], fix, true, { now, lifetimeDays: 30 })
}

test('correcting an existing translation creates one revision and preserves the source text and expiry', () => {
  const before = seed()
  const snapshot = structuredClone(before)
  const original = before.memories[0]
  const state = approveTranslation(before, original.id, 'zh', chinese, now + day)
  const revised = state.memories[0]
  assert.notEqual(revised.id, original.id)
  assert.equal(revised.replaces, original.id)
  assert.equal(revised.fix, original.fix)
  assert.equal(revised.language, 'en')
  assert.equal(revised.articleId, original.articleId)
  assert.equal(revised.sourceId, original.sourceId)
  assert.equal(revised.agent, original.agent)
  assert.equal(revised.expiresAt, original.expiresAt)
  assert.equal(revised.reviewedAt, now + day)
  assert.equal(revised.reviewedBy, 'alex')
  assert.equal(revised.translations.zh, chinese)
  assert.equal(revised.translations.es, original.translations.es)
  assert.equal(Object.hasOwn(revised.translations, 'en'), false)
  assert.equal(state.memories.length, 2)
  assert.equal(state.memories.filter(memory => !memory.archived).length, 1)
  assert.equal(state.memories.find(memory => memory.id === original.id)?.archived, true)
  assert.deepEqual(before, snapshot)
})

test('later Chinese tickets use the corrected version while English and Spanish answers remain intact', () => {
  const before = seed()
  const original = before.memories[0]
  const state = approveTranslation(before, original.id, 'zh', chinese, now + day)
  for (const [subject, message, language, expected] of [
    ['CSV \u5bfc\u51fa\u5361\u5728 99%', '\u5bfc\u51fa\u5361\u4f4f\u4e86\u3002', 'zh', chinese],
    ['CSV export stuck at 99%', 'The export cannot finish.', 'en', original.fix],
    ['Error al exportar CSV', 'La exportaci\u00f3n se detiene al 99%.', 'es', original.translations.es],
  ] as const) {
    const ticket = newTicket(state, subject, message)
    const result = investigate(ticket, state.memories, now + day)
    assert.equal(result.blocked, false)
    assert.equal(result.language, language)
    assert.equal(result.memory?.id, state.memories[0].id)
    assert.equal(result.fix, expected)
  }
})

test('translation corrections preserve earlier approved replies and their original version references', () => {
  let state = seed()
  const original = state.memories[0]
  const ticket = newTicket(state, 'CSV \u5bfc\u51fa\u5361\u4f4f', '\u5361\u5728 99%\u3002')
  state = { ...state, extra: [...state.extra, ticket] }
  state = resolveTicket(state, ticket, original.translations.zh!, true, { now })
  const history = structuredClone(state.resolved)
  const revised = approveTranslation(state, original.id, 'zh', chinese, now + day)
  assert.deepEqual(revised.resolved, history)
  assert.equal(revised.resolved[ticket.id].usedId, original.id)
  assert.equal(revised.resolved[ticket.id].fix, original.translations.zh)
  assert.equal(revised.resolved[ticket.id].reused, true)
})

test('adding a missing translation retains the existing version and review dates', () => {
  const before = seed('Export one week at a time and verify row counts before merging.')
  const original = before.memories[0]
  assert.deepEqual(original.translations, {})
  const state = approveTranslation(before, original.id, 'zh', chinese, now + day)
  assert.equal(state.memories.length, 1)
  assert.equal(state.memories[0].id, original.id)
  assert.equal(state.memories[0].archived, false)
  assert.equal(state.memories[0].reviewedAt, original.reviewedAt)
  assert.equal(state.memories[0].expiresAt, original.expiresAt)
  assert.equal(state.memories[0].translations.zh, chinese)
  assert.deepEqual(original.translations, {})
})

test('successive corrections keep other languages and do not extend the original deadline', () => {
  let state = seed()
  const deadline = state.memories[0].expiresAt
  state = approveTranslation(state, state.memories[0].id, 'es', spanish, now + day)
  state = approveTranslation(state, state.memories[0].id, 'zh', chinese, now + 2 * day)
  const latest = state.memories[0]
  assert.equal(state.memories.length, 3)
  assert.equal(state.memories.filter(memory => memoryStatus(memory, now + 2 * day) === 'active').length, 1)
  assert.equal(latest.translations.es, spanish)
  assert.equal(latest.translations.zh, chinese)
  assert.equal(latest.expiresAt, deadline)
  assert.equal(memoryStatus(latest, deadline - 1), 'active')
  assert.equal(memoryStatus(latest, deadline), 'expired')
})

test('rejects source-language replacement, duplicate text, empty text, and oversized translations', () => {
  const state = seed()
  const memory = state.memories[0]
  const snapshot = structuredClone(state)
  assert.throws(() => approveTranslation(state, memory.id, 'en', 'A changed English answer.', now))
  assert.throws(() => approveTranslation(state, memory.id, 'zh', memory.translations.zh!, now))
  assert.throws(() => approveTranslation(state, memory.id, 'zh', ' ' + memory.translations.zh! + ' ', now))
  assert.throws(() => approveTranslation(state, memory.id, 'zh', ' ', now))
  assert.throws(() => approveTranslation(state, memory.id, 'zh', 'x'.repeat(2001), now))
  assert.deepEqual(state, snapshot)
})

test('rejects changes to expired, withdrawn, retired, and conflicting versions', () => {
  const state = seed()
  const memory = state.memories[0]
  assert.throws(() => approveTranslation(state, memory.id, 'zh', chinese, memory.expiresAt))
  for (const patch of [{ archived: true }, { flag: 'incorrect' as const }, { flag: 'conflict' as const }]) {
    const blocked = { ...state, memories: [{ ...memory, ...patch }] }
    assert.throws(() => approveTranslation(blocked, memory.id, 'zh', chinese, now))
  }
  const revised = approveTranslation(state, memory.id, 'zh', chinese, now)
  assert.throws(() => approveTranslation(revised, memory.id, 'es', spanish, now))
})

test('cannot restore withdrawn text through a new translation or a replacement translation', () => {
  let state = seed()
  const original = state.memories[0]
  const withdrawnText = original.translations.zh!
  state = markIncorrect(state, original.id, 'The old answer and its translations are incorrect.', now)
  state = reviseMemory(state, original.id, 'Export weekly and verify the row count before combining the files.', { now })
  assert.throws(() => approveTranslation(state, state.memories[0].id, 'zh', withdrawnText, now), /reported mistake/)
  state = approveTranslation(state, state.memories[0].id, 'zh', chinese, now)
  assert.throws(() => approveTranslation(state, state.memories[0].id, 'zh', withdrawnText, now), /reported mistake/)
})

test('translation revisions preserve the learned title, conditions, and exclusions', () => {
  const state = seed()
  const lesson = {
    title: 'Export stalled project history in date batches',
    conditions: ['The task CSV export stalls near completion.'],
    exclusions: ['Attachment uploads fail for an unrelated reason.'],
  }
  const withLesson = { ...state, memories: [{ ...state.memories[0], lesson }] }
  const revised = approveTranslation(withLesson, withLesson.memories[0].id, 'zh', chinese, now + day)
  assert.deepEqual(revised.memories[0].lesson, lesson)
  assert.deepEqual(revised.memories[1].lesson, lesson)
})
