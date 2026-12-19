import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, tickets, type Ticket } from '../src/data.ts'
import { reuseOpportunities } from '../src/opportunities.ts'
import { boardExample } from '../src/learning.ts'
import {
  approveTranslation, day, emptyWorkspace, markIncorrect, resolveTicket, reviseMemory,
  type Workspace,
} from '../src/workspace.ts'

const now = Date.now()
const source = tickets.find(ticket => ticket.id === '1024')!
const repeat = tickets.find(ticket => ticket.id === '1048')!
const otherAgent = source.agent === 'Theo' ? 'Iris' : 'Theo'

function seeded(): Workspace {
  const state = resolveTicket(emptyWorkspace(), source, articles[0].fix, true, { now })
  return { ...state, escalations: Object.fromEntries(tickets.map(ticket => [ticket.id, 'Specialist review'])) }
}

function pending(id: string, patch: Partial<Ticket> = {}): Ticket {
  return { ...repeat, id, agent: otherAgent, subject: 'CSV export stuck at 99%', message: 'Please help.', ...patch }
}

test('finds built-in and newly created pending cases using the actual active memory', () => {
  const state = seeded()
  delete state.escalations[repeat.id]
  state.extra = [pending('9001')]
  const before = structuredClone(state)
  const result = reuseOpportunities(state, now)
  assert.equal(result.size, 1)
  const found = result.get(state.memories[0].id)!
  assert.deepEqual(new Set(found.map(ticket => ticket.id)), new Set([repeat.id, '9001']))
  assert.equal(found.find(ticket => ticket.id === '9001'), state.extra[0])
  assert.deepEqual(state, before)
})

test('excludes resolved, escalated, ambiguous, unrecognized and source cases', () => {
  let state = seeded()
  const closed = pending('9001')
  state = resolveTicket(state, closed, state.memories[0].fix, false, { now })
  state.extra = [closed, pending('9002'), pending('9003', {
    subject: 'CSV export stuck and Slack notifications missing',
  }), pending('9004', { subject: 'How do I change my avatar?' }), { ...source }]
  state.escalations['9002'] = 'Specialist review'
  delete state.escalations[source.id]
  delete state.resolved[source.id]
  assert.equal(reuseOpportunities(state, now).size, 0)
})

test('sorts by priority, cross-agent handoff, older age and a stable ID tie-break', () => {
  const state = seeded()
  state.extra = [
    pending('9008', { priority: 'Low', age: 100 }),
    pending('9007', { priority: 'Normal', age: 99, agent: source.agent }),
    pending('9006', { priority: 'Normal', age: 2 }),
    pending('9005', { priority: 'High', age: 100, agent: source.agent }),
    pending('9004', { priority: 'High', age: 1 }),
    pending('9003', { priority: 'High', age: 5 }),
    pending('9002', { priority: 'High', age: 5 }),
  ]
  const order = state.extra.map(ticket => ticket.id)
  assert.deepEqual(reuseOpportunities(state, now).get(state.memories[0].id)!.map(ticket => ticket.id),
    ['9002', '9003', '9004', '9005', '9006', '9007', '9008'])
  assert.deepEqual(state.extra.map(ticket => ticket.id), order)
})

test('includes approved translations and holds a custom revision until its translation is reviewed', () => {
  let state = seeded()
  const chinese = pending('9001', { subject: 'CSV \u5bfc\u51fa\u5361\u572899%', message: '\u8bf7\u5e2e\u52a9\u6211\u3002' })
  const spanish = pending('9002', { subject: 'La exportación CSV se atasca al 99%', message: 'Necesito ayuda.' })
  state.extra = [chinese, spanish]
  assert.equal(reuseOpportunities(state, now).get(state.memories[0].id)?.length, 2)
  state = reviseMemory(state, state.memories[0].id, 'Export weekly and check all row counts.', { now })
  assert.equal(reuseOpportunities(state, now).size, 0)
  state = approveTranslation(state, state.memories[0].id, 'zh', '\u6309\u5468\u5bfc\u51fa\uff0c\u5e76\u6838\u5bf9\u6240\u6709\u884c\u6570\u3002', now)
  assert.deepEqual(reuseOpportunities(state, now).get(state.memories[0].id)?.map(ticket => ticket.id), ['9001'])
})

test('excludes expired, retired, incorrect and conflicting memories including the expiry boundary', () => {
  const state = seeded()
  state.extra = [pending('9001')]
  const memory = state.memories[0]
  assert.equal(reuseOpportunities(state, memory.expiresAt - 1).size, 1)
  assert.equal(reuseOpportunities(state, memory.expiresAt).size, 0)
  assert.equal(reuseOpportunities(state, now + 91 * day).size, 0)
  assert.equal(reuseOpportunities({ ...state, memories: [{ ...memory, archived: true }] }, now).size, 0)
  assert.equal(reuseOpportunities(markIncorrect(state, memory.id, 'Needs correction.', now), now).size, 0)
  const conflict = resolveTicket(state, repeat, 'Export monthly with separate validation.', true, { now })
  assert.equal(reuseOpportunities(conflict, now).size, 0)
})

test('groups separately scoped learned issues by their active memory IDs and respects exclusions', () => {
  let state = seeded()
  const taught = pending('9001', { subject: boardExample.subject, message: boardExample.message })
  state = resolveTicket(state, taught, boardExample.fix, true, { now, lesson: boardExample.lesson })
  const boardMemory = state.memories[0]
  const exportMemory = state.memories[1]
  state.extra = [pending('9002'), pending('9003', {
    subject: 'Board freeze', message: boardExample.repeat,
  }), pending('9004', { subject: 'Board freeze', message: boardExample.repeat + ' I am offline.' })]
  const groups = reuseOpportunities(state, now)
  assert.deepEqual(groups.get(exportMemory.id)?.map(ticket => ticket.id), ['9002'])
  assert.deepEqual(groups.get(boardMemory.id)?.map(ticket => ticket.id), ['9003'])
  assert.equal(groups.size, 2)
})

test('duplicate ticket IDs are listed once with the workspace ticket taking precedence', () => {
  const state = seeded()
  delete state.escalations[repeat.id]
  state.extra = [pending(repeat.id, { priority: 'High' })]
  const group = reuseOpportunities(state, now).get(state.memories[0].id)!
  assert.equal(group.length, 1)
  assert.equal(group[0], state.extra[0])
})
