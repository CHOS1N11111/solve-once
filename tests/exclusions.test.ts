import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, tickets, type Ticket } from '../src/data.ts'
import { boardExample, lessonId } from '../src/learning.ts'
import { approvedVersion, receipt, withdrawals } from '../src/assist.ts'
import { fingerprint } from '../src/registry.ts'
import {
  approveTranslation, emptyWorkspace, investigate, markIncorrect, memoryStatus,
  resolveTicket, reviseExclusions, type Workspace,
} from '../src/workspace.ts'

const now = Date.now()
const boardSource: Ticket = {
  ...tickets[0], id: '9001', subject: boardExample.subject, message: boardExample.message,
}

function taught(): Workspace {
  const base = { ...emptyWorkspace(), extra: [boardSource] }
  return resolveTicket(base, boardSource, boardExample.fix, true, { now, lesson: boardExample.lesson })
}

function boardTicket(message: string): Ticket {
  return { ...boardSource, id: '9002', subject: 'Board freeze after pinning', message: boardExample.repeat + ' ' + message }
}

test('narrowing exclusions pauses affected repeats while retaining the original issue and source case', () => {
  const state = taught()
  const original = state.memories[0]
  const before = structuredClone(state)
  const repeat = boardTicket('This happens on mobile.')
  assert.equal(investigate(repeat, state.memories, now).memory?.id, original.id)
  const next = reviseExclusions(state, original.id, [' offline ', '', 'resolved', '  mobile  '], now + 1)
  const revision = next.memories[0]
  assert.equal(revision.articleId, original.articleId)
  assert.equal(lessonId(revision.lesson!), original.articleId)
  assert.deepEqual(revision.lesson!.conditions, original.lesson!.conditions)
  assert.deepEqual(revision.lesson!.exclusions, ['offline', 'resolved', 'mobile'])
  assert.equal(investigate(repeat, next.memories, now + 1).memory, undefined)
  assert.equal(investigate(boardSource, next.memories, now + 1).memory?.id, revision.id)
  assert.deepEqual(state, before)
})

test('removing an exclusion widens the scope without reviving an archived version', () => {
  const state = taught()
  const original = state.memories[0]
  const repeat = boardTicket('This happens while offline.')
  assert.equal(investigate(repeat, state.memories, now).memory, undefined)
  const next = reviseExclusions(state, original.id, ['resolved'], now + 1)
  assert.equal(investigate(repeat, next.memories, now + 1).memory?.id, next.memories[0].id)
  assert.equal(memoryStatus(next.memories[1], now + 1), 'retired')
  assert.throws(() => reviseExclusions(next, original.id, [], now + 2), /no longer available/)
})

test('scope revisions preserve replies, translations, source and expiry while creating a withdrawal for the old receipt', async () => {
  let state = taught()
  state = approveTranslation(state, state.memories[0].id, 'zh', '\u5148\u5207\u6362\u5217\u8868\u89c6\u56fe\uff0c\u518d\u53d6\u6d88\u56fa\u5b9a\u6cf3\u9053\u3002', now)
  state = resolveTicket(state, boardTicket(''), boardExample.fix, true, { now })
  const original = state.memories[0]
  const history = structuredClone(state.resolved)
  const next = reviseExclusions(state, original.id, [], now + 1)
  const revision = next.memories[0]
  assert.notEqual(revision.id, original.id)
  assert.equal(revision.replaces, original.id)
  for (const key of ['fix', 'sourceId', 'agent', 'articleId', 'language', 'expiresAt'] as const) {
    assert.equal(revision[key], original[key])
  }
  assert.deepEqual(revision.translations, original.translations)
  assert.equal(revision.reviewedAt, now + 1)
  assert.equal(revision.reviewedBy, 'alex')
  assert.deepEqual(next.resolved, history)
  assert.deepEqual(state.resolved, history)
  const actions = await withdrawals(state.memories, next.memories)
  const digest = await fingerprint(receipt(approvedVersion(original)))
  assert.ok(actions.some(action => action.issue === original.articleId && action.digest === digest))
})

test('rejects disabled, conflict, ordinary-guide and missing versions without mutating state', () => {
  const state = taught()
  const original = state.memories[0]
  const states: Workspace[] = [
    { ...state, memories: [{ ...original, archived: true }] },
    { ...state, memories: [{ ...original, expiresAt: now }] },
    { ...state, memories: [{ ...original, flag: 'conflict' }] },
    markIncorrect(state, original.id, 'Incorrect procedure.', now),
  ]
  for (const blocked of states) {
    const before = structuredClone(blocked)
    assert.throws(() => reviseExclusions(blocked, original.id, [], now))
    assert.deepEqual(blocked, before)
  }
  const guide = resolveTicket(emptyWorkspace(), tickets.find(ticket => ticket.id === '1024')!, articles[0].fix, true, { now })
  assert.throws(() => reviseExclusions(guide, guide.memories[0].id, [], now), /Only a taught/)
  assert.throws(() => reviseExclusions(state, 'missing', [], now), /no longer available/)
  const competing = { ...state, memories: [original, { ...original, id: 'revision-2' }] }
  assert.throws(() => reviseExclusions(competing, original.id, [], now), /current version/)
})

test('rejects malformed, excessive, repeated and unchanged exclusions', () => {
  const state = taught()
  const id = state.memories[0].id
  for (const exclusions of [
    ['OFFLINE', '  resolved  '], [' resolved ', 'offline'], ['offline', '', 'resolved'],
    ['xx', 'yy', 'zz', 'aa', 'bb', 'cc'], ['x'], ['mobile', 'MOBILE'],
    ['board'], ['x'.repeat(101)], ['mobile\nresolved'], ['mobile\0'],
    ['mobile |'], [123] as unknown as string[], null as unknown as string[],
  ]) {
    const before = structuredClone(state)
    assert.throws(() => reviseExclusions(state, id, exclusions, now + 1))
    assert.deepEqual(state, before)
  }
  const next = reviseExclusions(state, id, ['mobile | tablet'], now + 1)
  assert.throws(() => reviseExclusions(next, next.memories[0].id, ['TABLET |  mobile'], now + 2), /Change the exclusions/)
})

test('requires the source ticket to exist and remain eligible, including built-in source lookup', () => {
  const state = taught()
  const original = state.memories[0]
  assert.throws(() => reviseExclusions({ ...state, extra: [] }, original.id, [], now), /source ticket is unavailable/)
  assert.throws(() => reviseExclusions(state, original.id, ['team'], now), /source ticket must remain/)
  // Model an existing specialist review whose original ticket is a bundled case.
  const source = tickets.find(ticket => ticket.id === '1024')!
  const lesson = { title: 'CSV stalls', conditions: ['csv | export', '99 | stuck | stalls'], exclusions: ['offline'] }
  const memory = { ...original, lesson, articleId: lessonId(lesson), sourceId: source.id }
  const bundled = { ...state, extra: [], memories: [memory] }
  assert.equal(reviseExclusions(bundled, memory.id, [], now + 1).memories[0].sourceId, source.id)
})

test('scope-only changes cannot reuse historically withdrawn procedure text', () => {
  const state = taught()
  const original = state.memories[0]
  const history = { ...original, id: 'revision-0', archived: true, flag: 'incorrect' as const }
  const contaminated = { ...state, memories: [original, history] }
  assert.throws(() => reviseExclusions(contaminated, original.id, [], now + 1), /reported mistake/)
})
