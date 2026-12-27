import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedVersion, createAssistant, receipt } from '../src/assist.ts'
import { localCandidates, localStore } from '../src/benchmark.ts'
import { articles, tickets, type Ticket } from '../src/data.ts'
import { boardExample } from '../src/learning.ts'
import { localDesk } from '../src/localDesk.ts'
import { memoryApprovalStore } from '../src/registry.ts'
import { emptyWorkspace, investigate, resolveTicket, reviseMemory } from '../src/workspace.ts'

const query = 'CSV export stuck at 99%'
const record = (index: number) => JSON.stringify({ issue: articles[0].id, index })

test('duplicate records do not consume the five most recent candidate slots', () => {
  const records = [0, 1, 2, 3, 4, 5].map(record)
  records.push(record(0), record(5), record(5), record(5), record(5))
  const snapshot = [...records]
  assert.deepEqual(localCandidates(records, query), [5, 0, 4, 3, 2].map(record))
  assert.deepEqual(records, snapshot)
})

test('complete records are deduplicated before parsing', context => {
  const parse = JSON.parse
  const parsed: string[] = []
  context.mock.method(JSON, 'parse', (text: string) => { parsed.push(text); return parse(text) })
  const original = record(0)
  assert.deepEqual(localCandidates([original, 'invalid JSON', original, 'invalid JSON'], query), [original])
  assert.equal(parsed.length, 2)
  assert.deepEqual(new Set(parsed), new Set([original, 'invalid JSON']))
})

test('deduplication preserves different content and versions with the same identity', () => {
  const original = JSON.stringify({ issue: articles[0].id, id: 'fix-8001', fix: 'Original fix.' })
  const changed = JSON.stringify({ issue: articles[0].id, id: 'fix-8001', fix: 'Conflicting fix.' })
  const revision = JSON.stringify({ issue: articles[0].id, id: 'revision-1', fix: 'Original fix.' })
  const reformatted = JSON.stringify(JSON.parse(original), null, 2)
  assert.deepEqual(localCandidates([original, changed, revision, reformatted, original], query),
    [original, reformatted, revision, changed])
})

test('candidate limits retain another issue while preserving the selected records in recency order', () => {
  const older = JSON.stringify({ issue: articles[1].id, fix: 'Another approved issue.' })
  const versions = [0, 1, 2, 3, 4, 5].map(record)
  const records = [older, ...versions]
  const snapshot = [...records]
  assert.deepEqual(localCandidates(records, query + '. Slack notifications stopped.'),
    [record(5), record(4), record(3), record(2), older])
  assert.deepEqual(records, snapshot)
})

test('lesson candidates without a recognized issue remain separate when applying the limit', () => {
  const unknown = [undefined, undefined, null, 42, ''].map((issue, index) =>
    JSON.stringify({ issue, lesson: boardExample.lesson, index }))
  const newest = JSON.stringify({ lesson: boardExample.lesson, index: 5 })
  assert.deepEqual(localCandidates([...unknown, newest], boardExample.subject + ' ' + boardExample.message),
    [newest, ...unknown.slice(1).reverse()])
})

test('duplicate approved receipts cannot hide an independently approved overlapping lesson', async context => {
  const now = Date.UTC(2030, 0, 1)
  const runId = 'candidate-dedup-test'
  const ticket = (id: string): Ticket => ({
    ...tickets[0], id, subject: boardExample.subject, message: boardExample.message,
  })
  const first = resolveTicket(emptyWorkspace(), ticket('8001'), boardExample.fix, true,
    { now, lesson: boardExample.lesson }).memories[0]
  const overlap = {
    ...boardExample.lesson, title: 'Team board freeze',
    conditions: [...boardExample.lesson.conditions, 'team | view'],
  }
  const second = resolveTicket(emptyWorkspace(), ticket('8002'), 'Use the separately approved workaround.', true,
    { now, lesson: overlap }).memories[0]
  const target = ticket('8003')
  assert.equal(investigate(target, [first, second], now).reason, 'ambiguous')
  const db = localStore()
  const approvals = memoryApprovalStore()
  const clients: ReturnType<typeof createAssistant>[] = []
  const fresh = () => {
    const client = createAssistant({
      connect: async () => ({ ...db, async close() {} }), approvals, now: () => now, runId, meko: false,
    })
    clients.push(client)
    return client
  }
  context.after(async () => {
    for (const client of clients) await client.close()
    await db.close()
  })
  const publisher = fresh()
  for (const memory of [first, second]) {
    const result = await publisher.run({ action: 'publish', approved: approvedVersion(memory) })
    assert.equal(result.error, undefined)
    assert.equal(result.result?.action, 'publish')
  }
  const check = async () => {
    const { id, subject, message, agent } = target
    const response = await fresh().run({ action: 'recall', ticket: { id, subject, message, agent } })
    assert.equal(response.error, undefined)
    assert.equal(response.result?.action, 'miss')
    if (response.result?.action !== 'miss') assert.fail('Overlapping approvals must hold.')
    assert.equal(response.result.reason, 'ambiguous')
    assert.equal(response.result.counts.memory, 2)
    assert.equal(response.connection.used.generations, 0)
  }
  await check()
  for (let index = 0; index < 4; index++) await db.save(second.agent, receipt(approvedVersion(second), runId))
  await check()
})

test('local desk revision history cannot hide an independently approved overlapping lesson', async context => {
  const now = Date.UTC(2030, 0, 1)
  const ticket = (id: string): Ticket => ({
    ...tickets[0], id, subject: boardExample.subject, message: boardExample.message,
  })
  const first = resolveTicket(emptyWorkspace(), ticket('8101'), boardExample.fix, true,
    { now, lesson: boardExample.lesson }).memories[0]
  const overlap = {
    ...boardExample.lesson, title: 'Team board freeze with revisions',
    conditions: [...boardExample.lesson.conditions, 'team | view'],
  }
  let state = resolveTicket(emptyWorkspace(), ticket('8102'), 'Use the initial board workaround.', true,
    { now, lesson: overlap })
  const desk = localDesk()
  const clients: ReturnType<typeof createAssistant>[] = []
  const fresh = () => {
    const client = createAssistant({ ...desk, meko: false, now: () => now })
    clients.push(client)
    return client
  }
  context.after(async () => {
    for (const client of clients) await client.close()
  })
  const publisher = fresh()
  const publish = async (memory: typeof first) => {
    const response = await publisher.run({ action: 'publish', approved: approvedVersion(memory) })
    assert.equal(response.error, undefined)
    assert.equal(response.result?.action, 'publish')
  }
  await publish(first)
  await publish(state.memories[0])
  const target = ticket('8103')
  const check = async () => {
    const { id, subject, message, agent } = target
    const response = await fresh().run({ action: 'recall', ticket: { id, subject, message, agent } })
    assert.equal(response.error, undefined)
    assert.equal(response.result?.action, 'miss')
    if (response.result?.action !== 'miss') assert.fail('Overlapping approvals must hold.')
    assert.equal(response.result.reason, 'ambiguous')
    assert.equal(response.connection.used.generations, 0)
  }
  await check()
  for (let index = 1; index <= 5; index++) {
    state = reviseMemory(state, state.memories[0].id, `Use approved board workaround revision ${index}.`, { now })
    await publish(state.memories[0])
  }
  assert.equal((await desk.publications()).size, 2)
  assert.equal(investigate(target, [first, state.memories[0]], now).reason, 'ambiguous')
  await check()
})
