import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, tickets } from '../src/data.ts'
import { inboxStats } from '../src/reports.ts'
import {
  emptyWorkspace, initialWorkspace, investigate, markIncorrect, newTicket, resolveTicket,
} from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const zero = { reviewed: 0, offered: 0, unchanged: 0, edited: 0, crossAgent: 0, crossLanguage: 0 }
const english = tickets.find(ticket => ticket.id === '1048')!

test('starts at zero and excludes all preloaded sample approvals', () => {
  assert.deepEqual(inboxStats(emptyWorkspace()), zero)
  const state = initialWorkspace(now)
  assert.ok(Object.values(state.resolved).length > 0)
  assert.ok(Object.values(state.resolved).every(resolution => resolution.reviewedBy === 'sample'))
  assert.deepEqual(inboxStats(state), zero)
})

test('counts an unchanged English answer on ticket 1048 as cross-agent reuse', () => {
  const before = initialWorkspace(now)
  const decision = investigate(english, before.memories, now)
  assert.equal(decision.memory?.sourceId, '1024')
  assert.notEqual(decision.memory?.agent, english.agent)
  const state = resolveTicket(before, english, decision.fix, true, { now })
  assert.deepEqual(inboxStats(state), {
    reviewed: 1, offered: 1, unchanged: 1, edited: 0, crossAgent: 1, crossLanguage: 0,
  })
  assert.deepEqual(inboxStats(before), zero)
})

test('counts same-agent unchanged reuse without inflating cross-agent totals', () => {
  let before = initialWorkspace(now)
  const ticket = newTicket(before, 'CSV export stuck at 99%', '')
  before = { ...before, extra: [...before.extra, ticket] }
  const decision = investigate(ticket, before.memories, now)
  assert.equal(decision.memory?.agent, ticket.agent)
  const state = resolveTicket(before, ticket, decision.fix, true, { now })
  assert.deepEqual(inboxStats(state), {
    reviewed: 1, offered: 1, unchanged: 1, edited: 0, crossAgent: 0, crossLanguage: 0,
  })
})

test('counts edited sourced answers as offered and edited without counting reuse', () => {
  const before = initialWorkspace(now)
  const state = resolveTicket(before, english,
    'Export one calendar month at a time and verify each row count before merging.', false, { now })
  assert.ok(state.resolved['1048'].usedId)
  assert.equal(state.resolved['1048'].reused, false)
  assert.deepEqual(inboxStats(state), {
    reviewed: 1, offered: 1, unchanged: 0, edited: 1, crossAgent: 0, crossLanguage: 0,
  })
})

test('counts an approved answer without a source as reviewed only', () => {
  const state = resolveTicket(emptyWorkspace(), english, articles[0].fix, false, { now })
  assert.equal(state.resolved['1048'].usedId, undefined)
  assert.deepEqual(inboxStats(state), { ...zero, reviewed: 1 })
})

test('includes added Chinese and Spanish tickets and counts their unchanged translations', () => {
  let state = initialWorkspace(now)
  const chinese = newTicket(state, 'CSV \u5bfc\u51fa\u5361\u5728 99%', '\u5bfc\u51fa\u6574\u4e2a\u9879\u76ee\u5361\u4f4f\u4e86\u3002')
  state = { ...state, extra: [...state.extra, chinese] }
  const first = investigate(chinese, state.memories, now)
  assert.equal(first.language, 'zh')
  assert.equal(first.memory?.language, 'en')
  assert.equal(first.memory?.agent, chinese.agent)
  state = resolveTicket(state, chinese, first.fix, true, { now })
  assert.deepEqual(inboxStats(state), {
    reviewed: 1, offered: 1, unchanged: 1, edited: 0, crossAgent: 0, crossLanguage: 1,
  })

  const spanish = newTicket(state, 'Error al exportar CSV', 'La exportaci\u00f3n se detiene al 99%.')
  state = { ...state, extra: [...state.extra, spanish] }
  const second = investigate(spanish, state.memories, now)
  assert.equal(second.language, 'es')
  assert.notEqual(second.memory?.agent, spanish.agent)
  state = resolveTicket(state, spanish, second.fix, true, { now })
  assert.deepEqual(inboxStats(state), {
    reviewed: 2, offered: 2, unchanged: 2, edited: 0, crossAgent: 1, crossLanguage: 2,
  })
})

test('does not count an edited cross-language answer as cross-language reuse', () => {
  let state = initialWorkspace(now)
  const ticket = newTicket(state, 'CSV \u5bfc\u51fa\u5361\u5728 99%', '')
  state = { ...state, extra: [...state.extra, ticket] }
  state = resolveTicket(state, ticket, '\u8bf7\u6bcf\u6b21\u5bfc\u51fa\u4e00\u5468\u7684\u4efb\u52a1\uff0c\u5408\u5e76\u524d\u6838\u5bf9\u884c\u6570\u3002', false, { now })
  assert.deepEqual(inboxStats(state), {
    reviewed: 1, offered: 1, unchanged: 0, edited: 1, crossAgent: 0, crossLanguage: 0,
  })
})

test('preserves historical reuse totals after the source is marked incorrect', () => {
  let state = initialWorkspace(now)
  const decision = investigate(english, state.memories, now)
  state = resolveTicket(state, english, decision.fix, true, { now })
  const chinese = newTicket(state, '\u5bfc\u51fa CSV \u5361\u5728 99%', '')
  state = { ...state, extra: [...state.extra, chinese] }
  const translated = investigate(chinese, state.memories, now)
  state = resolveTicket(state, chinese, translated.fix, true, { now })
  const before = inboxStats(state)
  const resolutionHistory = structuredClone(state.resolved)
  const withdrawn = markIncorrect(state, decision.memory!.id, 'The approved source needs correction.', now)
  assert.deepEqual(inboxStats(withdrawn), before)
  assert.deepEqual(withdrawn.resolved, resolutionHistory)
  assert.equal(before.unchanged, 2)
  assert.equal(before.crossLanguage, 1)
})
