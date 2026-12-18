import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  approvedVersion, createAssistant, draftAction, receipt,
  type AssistResponse, type DraftResult, type Miss,
} from '../src/assist.ts'
import { localStore } from '../src/benchmark.ts'
import { articles, tickets, type Ticket } from '../src/data.ts'
import { boardExample, lessonId } from '../src/learning.ts'
import { fingerprint, memoryApprovalStore } from '../src/registry.ts'
import {
  emptyWorkspace, initialWorkspace, investigate, markIncorrect, newTicket,
  resolveTicket, reviseMemory, type Memory,
} from '../src/workspace.ts'
import type { ContextStore } from '../tools/meko.ts'

const now = Date.UTC(2030, 0, 1)
const source = tickets.find(ticket => ticket.id === '1047')!
const next = tickets.find(ticket => ticket.id === '1035')!
const manualFix = 'Invite Orbit again, reconnect the private channel, and verify delivery with a test notification.'

function setup(context: TestContext) {
  const db = localStore()
  const approvals = memoryApprovalStore()
  const clock = { value: now }
  const calls = { searches: 0, writes: 0, generations: 0 }
  const prompts: string[] = []
  const connection: ContextStore = {
    async search(agent, query) { calls.searches++; return db.search(agent, query) },
    async save(agent, text) { calls.writes++; await db.save(agent, text) },
    async close() {},
  }
  const assistants: ReturnType<typeof createAssistant>[] = []
  function assistant(runId = 'independent-test-run') {
    const client = createAssistant({
      connect: async () => connection, approvals, runId, meko: false, now: () => clock.value,
      model: { async generate(instructions, input) { calls.generations++; prompts.push(instructions + '\n' + input); return { text: articles[1].fix } } },
    })
    assistants.push(client)
    return client
  }
  context.after(async () => {
    for (const client of assistants) await client.close()
    await db.close()
  })
  return { db, approvals, clock, calls, prompts, assistant }
}

function asDraft(response: AssistResponse): DraftResult {
  assert.equal(response.error, undefined)
  assert.equal(response.result?.action, 'draft')
  return response.result as DraftResult
}

function asMiss(response: AssistResponse): Miss {
  assert.equal(response.error, undefined)
  assert.equal(response.result?.action, 'miss')
  assert.equal(Object.hasOwn(response.result!, 'fix'), false)
  return response.result as Miss
}

function question(ticket: Ticket) { return draftAction(ticket).ticket }
function recall(ticket: Ticket) { return { action: 'recall' as const, ticket: question(ticket) } }
function request(id: string, subject: string, message = 'Please help with this issue.'): Ticket {
  return { ...next, id, subject, message }
}

function slackState(fix = manualFix) {
  return resolveTicket(initialWorkspace(now), source, fix, true, { now })
}

async function publish(client: ReturnType<typeof createAssistant>, memory: Memory) {
  const result = await client.run({ action: 'publish', approved: approvedVersion(memory) })
  assert.equal(result.error, undefined)
  assert.equal(result.result?.action, 'publish')
}

test('separate assistants recover the real human revision without receiving the source workspace', async context => {
  const h = setup(context)
  const first = h.assistant()
  const second = h.assistant()
  const generated = asDraft(await first.run(draftAction(source)))
  assert.equal(generated.source, 'guide')
  let state = resolveTicket(initialWorkspace(now), source, generated.fix, true, { now })
  await publish(first, state.memories[0])
  state = reviseMemory(state, state.memories[0].id, manualFix, { now })
  const revision = state.memories[0]
  await publish(first, revision)
  assert.notEqual(source.agent, next.agent)
  for (const action of [draftAction(next), recall(next)]) {
    const result = asDraft(await second.run(action))
    assert.equal(result.source, 'verified')
    assert.equal(result.independent, true)
    assert.equal(result.sourceId, '1047')
    assert.equal(result.sourceAgent, source.agent)
    assert.equal(result.fix, manualFix)
    assert.equal(result.generated, false)
  }
  assert.equal(await h.approvals.read(revision.articleId), await fingerprint(receipt(approvedVersion(revision), 'independent-test-run')))
  assert.equal(h.calls.generations, 1)
})

test('an indexed receipt without a matching approval fingerprint cannot authorize an answer', async context => {
  const h = setup(context)
  const memory = slackState().memories[0]
  await h.db.save(memory.agent, receipt(approvedVersion(memory), 'independent-test-run'))
  const result = asMiss(await h.assistant().run(recall(next)))
  assert.equal(result.reason, 'unverified')
  assert.equal(h.calls.generations, 0)
})

test('expired approvals and cached hits are blocked at the exact expiry boundary', async context => {
  const h = setup(context)
  const memory = slackState().memories[0]
  const publisher = h.assistant()
  const reader = h.assistant()
  await publish(publisher, memory)
  asDraft(await reader.run(draftAction(next)))
  const before = { ...h.calls }
  h.clock.value = memory.expiresAt
  const restored = await reader.run({ ...draftAction(next), action: 'restore' })
  assert.ok(restored.error)
  assert.equal(restored.result, undefined)
  assert.deepEqual(h.calls, before)
  asMiss(await reader.run(recall(next)))
  assert.equal(h.calls.generations, 0)
})

test('tampered, malformed, and duplicate unapproved receipts never supply model evidence', async context => {
  const h = setup(context)
  const memory = slackState().memories[0]
  const approved = approvedVersion(memory)
  const original = receipt(approved, 'independent-test-run')
  await h.approvals.write(memory.articleId, await fingerprint(original))
  for (const text of [
    original.replace(manualFix, 'MALICIOUS_RETRIEVED_TEXT'),
    JSON.stringify({ issue: memory.articleId, fix: 'MALICIOUS_RETRIEVED_TEXT' }),
    JSON.stringify({ issue: memory.articleId, fix: 'MALICIOUS_RETRIEVED_TEXT' }),
  ]) await h.db.save(memory.agent, text)
  const reader = h.assistant()
  asMiss(await reader.run(recall(next)))
  const fallback = asDraft(await reader.run(draftAction(next)))
  assert.notEqual(fallback.source, 'verified')
  assert.equal(fallback.sourceId, undefined)
  assert.equal(h.calls.generations, 1)
  assert.ok(h.prompts.every(prompt => !prompt.includes('MALICIOUS_RETRIEVED_TEXT')))
  assert.equal(JSON.parse(h.prompts[0].split('\n').at(-1)!).approvedSteps, articles[1].fix)
})

test('duplicate exact authorized receipts are one candidate rather than an artificial conflict', async context => {
  const h = setup(context)
  const memory = slackState().memories[0]
  await publish(h.assistant(), memory)
  const text = receipt(approvedVersion(memory), 'independent-test-run')
  await h.db.save(memory.agent, text)
  await h.db.save(memory.agent, text)
  const result = asDraft(await h.assistant().run(recall(next)))
  assert.equal(result.fix, manualFix)
  assert.equal(result.independent, true)
  assert.equal(h.calls.generations, 0)
})

test('withdrawal invalidates another assistant cache and prevents independent reuse', async context => {
  const h = setup(context)
  const memory = slackState().memories[0]
  const publisher = h.assistant()
  const reader = h.assistant()
  await publish(publisher, memory)
  asDraft(await reader.run(draftAction(next)))
  const text = receipt(approvedVersion(memory), 'independent-test-run')
  const digest = await fingerprint(text)
  assert.equal((await publisher.run({ action: 'withdraw', issue: memory.articleId, digest })).result?.action, 'withdraw')
  const before = { ...h.calls }
  const restored = await reader.run({ ...draftAction(next), action: 'restore' })
  assert.ok(restored.error)
  assert.deepEqual(h.calls, before)
  asMiss(await reader.run(recall(next)))
  assert.equal(await h.approvals.read(memory.articleId), undefined)
  assert.equal(h.calls.generations, 0)
})

test('withdrawing an older version cannot revoke a newer published revision', async context => {
  const h = setup(context)
  const publisher = h.assistant()
  const reader = h.assistant()
  let state = slackState()
  const old = state.memories[0]
  await publish(publisher, old)
  assert.equal(asDraft(await reader.run(draftAction(next))).fix, old.fix)
  state = reviseMemory(state, old.id, 'Invite Orbit to the private channel again and verify delivery after reconnecting.', { now })
  const latest = state.memories[0]
  await publish(publisher, latest)
  assert.equal(asDraft(await reader.run(draftAction(next))).fix, latest.fix)
  const digest = await fingerprint(receipt(approvedVersion(old), 'independent-test-run'))
  assert.equal((await publisher.run({ action: 'withdraw', issue: old.articleId, digest })).result?.action, 'withdraw')
  const before = { ...h.calls }
  const result = asDraft(await reader.run({ ...draftAction(next), action: 'restore' }))
  assert.equal(result.fix, latest.fix)
  assert.deepEqual(h.calls, before)
  assert.equal(await h.approvals.read(latest.articleId), await fingerprint(receipt(approvedVersion(latest), 'independent-test-run')))
})

test('unapproved cross-language recall returns a translation hold instead of the source-language fix', async context => {
  const h = setup(context)
  await publish(h.assistant(), slackState().memories[0])
  const reader = h.assistant()
  for (const ticket of [
    request('2001', 'Slack \u79c1\u6709\u9891\u9053\u6536\u4e0d\u5230\u901a\u77e5', '\u901a\u77e5\u505c\u6b62\u4e86\u3002'),
    request('2002', 'No llegan notificaciones de Slack', 'Las alertas dejaron de llegar al canal privado.'),
  ]) assert.equal(asMiss(await reader.run(recall(ticket))).reason, 'translation')
  assert.equal(h.calls.generations, 0)
})

test('a different run cannot reuse receipts even when it shares the approval registry', async context => {
  const h = setup(context)
  await publish(h.assistant('earlier-run'), slackState().memories[0])
  asMiss(await h.assistant('later-run').run(recall(next)))
  assert.equal(h.calls.generations, 0)
})

test('an approval for a different issue cannot answer a supported but incompatible request', async context => {
  const h = setup(context)
  await publish(h.assistant(), slackState().memories[0])
  asMiss(await h.assistant().run(recall(tickets[0])))
  assert.equal(h.calls.generations, 0)
})

test('new board lessons are approved and retrieved for original and synonymous cases but not exclusions', async context => {
  const h = setup(context)
  let state = emptyWorkspace()
  const first = newTicket(state, boardExample.subject, boardExample.message)
  state = { ...state, extra: [first] }
  assert.equal(investigate(first, state.memories, now).article, undefined)
  state = resolveTicket(state, first, boardExample.fix, true, { now, lesson: boardExample.lesson })
  const memory = state.memories[0]
  assert.equal(memory.articleId, lessonId(boardExample.lesson))
  await publish(h.assistant(), memory)
  const reader = h.assistant()
  for (const ticket of [first, request('2101', 'A frozen kanban after pinning a lane', boardExample.repeat)]) {
    const result = asDraft(await reader.run(recall(ticket)))
    assert.equal(result.fix, boardExample.fix)
    assert.equal(result.sourceId, first.id)
    assert.equal(result.independent, true)
  }
  for (const ticket of [
    request('2102', boardExample.subject, boardExample.message + ' I am offline.'),
    request('2103', boardExample.subject, boardExample.message + ' The issue is resolved.'),
    request('2104', 'The board freezes when opening a menu', 'No pinning or lane change was performed.'),
    request('2105', 'A dashboard chart will not open', 'Please help with the report.'),
  ]) {
    const response = await reader.run(recall(ticket))
    assert.equal(response.result?.action, 'miss', ticket.subject + ' ' + ticket.message)
    asMiss(response)
  }
  assert.equal(h.calls.generations, 0)
})

test('board lesson corrections replace the authorized version and withdrawal stops reuse', async context => {
  const h = setup(context)
  const first = request('2200', boardExample.subject, boardExample.message)
  let state = resolveTicket(emptyWorkspace(), first, boardExample.fix, true, { now, lesson: boardExample.lesson })
  const publisher = h.assistant()
  const reader = h.assistant()
  await publish(publisher, state.memories[0])
  const fixed = 'Switch the board to List view, unpin the frozen lane, reload, then restore the lane.'
  state = reviseMemory(state, state.memories[0].id, fixed, { now })
  const latest = state.memories[0]
  await publish(publisher, latest)
  const repeat = request('2201', 'Board hangs after pinning a swimlane', boardExample.repeat)
  assert.equal(asDraft(await reader.run(recall(repeat))).fix, fixed)
  state = markIncorrect(state, latest.id, 'This board workaround is no longer correct.', now)
  assert.throws(() => approvedVersion(state.memories[0]))
  const digest = await fingerprint(receipt(approvedVersion(latest), 'independent-test-run'))
  assert.equal((await publisher.run({ action: 'withdraw', issue: latest.articleId, digest })).result?.action, 'withdraw')
  asMiss(await reader.run(recall(repeat)))
})

test('overlapping independently approved lessons produce an ambiguity hold', async context => {
  const h = setup(context)
  const publisher = h.assistant()
  const first = request('2300', boardExample.subject, boardExample.message)
  const state = resolveTicket(emptyWorkspace(), first, boardExample.fix, true, { now, lesson: boardExample.lesson })
  await publish(publisher, state.memories[0])
  const overlapping = { ...boardExample.lesson, title: 'Team board freeze after pinning a lane', conditions: [...boardExample.lesson.conditions, 'team | view'] }
  const other = request('2301', boardExample.subject, boardExample.message)
  const second = resolveTicket(emptyWorkspace(), other, 'Use another approved board workaround.', true, { now, lesson: overlapping })
  await publish(publisher, second.memories[0])
  const result = asMiss(await h.assistant().run(recall(request('2302', 'Board freezes after pinning a lane', 'The team view hangs when I pin a swimlane.'))))
  assert.equal(result.reason, 'ambiguous')
  assert.equal(h.calls.generations, 0)
})

test('restore returns a verified cached draft with zero additional context requests or model calls', async context => {
  const h = setup(context)
  const memory = slackState().memories[0]
  await publish(h.assistant(), memory)
  const reader = h.assistant()
  const action = draftAction(next)
  const checked = asDraft(await reader.run(action))
  const before = { ...h.calls }
  const restored = asDraft(await reader.run({ ...action, action: 'restore' }))
  assert.deepEqual(restored, checked)
  assert.deepEqual(h.calls, before)
  const absent = await h.assistant().run({ ...action, action: 'restore' })
  assert.ok(absent.error?.includes('No request was sent'))
  assert.deepEqual(h.calls, before)
})

test('a missing indexed answer is cached briefly but a new approval is discovered at thirty seconds', async context => {
  const h = setup(context)
  const reader = h.assistant()
  const action = draftAction(next)
  const first = asDraft(await reader.run(action))
  assert.equal(first.source, 'guide')
  await publish(h.assistant(), slackState().memories[0])
  const before = { ...h.calls }
  h.clock.value = now + 29_999
  assert.equal(asDraft(await reader.run(action)).source, 'guide')
  assert.deepEqual(h.calls, before)
  h.clock.value = now + 30_000
  const refreshed = asDraft(await reader.run(action))
  assert.equal(refreshed.source, 'verified')
  assert.equal(refreshed.fix, manualFix)
  assert.equal(h.calls.searches, before.searches + 1)
  assert.equal(h.calls.generations, before.generations)
})

test('a failed approval preflight prevents even the first connection or write attempt', async () => {
  let attempts = 0
  const desk = createAssistant({
    meko: true,
    now: () => now,
    approvals: { ...memoryApprovalStore(), async preflight() { throw new Error('PRIVATE_DISK_DETAIL') } },
    connect: async () => { attempts++; return localStore() },
  })
  const result = await desk.run({ action: 'publish', approved: approvedVersion(slackState().memories[0]) })
  assert.ok(result.error?.includes('Approval check failed'))
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_DISK_DETAIL/)
  assert.equal(result.connection.used.writes, 0)
  assert.equal(result.connection.stopped, true)
  assert.equal(attempts, 0)
  await desk.close()
})

test('a final independent lookup can be restored until withdrawal without using another search', async context => {
  const h = setup(context)
  const first = request('2400', boardExample.subject, boardExample.message)
  const state = resolveTicket(emptyWorkspace(), first, boardExample.fix, true, { now, lesson: boardExample.lesson })
  const published = state.memories[0]
  const publisher = h.assistant()
  await publish(publisher, published)
  const reader = createAssistant({
    connect: async () => ({ ...h.db, async close() {} }), approvals: h.approvals,
    meko: false, now: () => now, limits: { searches: 1, writes: 0, generations: 0 }, runId: 'independent-test-run',
  })
  const ticket = request('2401', 'Board freezes', boardExample.repeat)
  const result = asDraft(await reader.run(recall(ticket)))
  assert.equal(result.versionId, published.id)
  const restore = { action: 'restore', ticket: question(ticket) }
  assert.deepEqual(asDraft(await reader.run(restore)), result)
  assert.ok((await reader.run(recall(ticket))).error?.includes('limit reached'))
  const digest = await fingerprint(receipt(approvedVersion(published), 'independent-test-run'))
  await publisher.run({ action: 'withdraw', issue: published.articleId, digest })
  assert.equal((await reader.run(restore)).result, undefined)
  assert.deepEqual(reader.status().used, { searches: 1, writes: 0, generations: 0 })
  await reader.close()
})

test('a mixed request holds even when one of the matches is a specialist lesson', async context => {
  const h = setup(context)
  const author = h.assistant()
  const reader = h.assistant()
  const first = request('2500', boardExample.subject, boardExample.message)
  const state = resolveTicket(emptyWorkspace(), first, boardExample.fix, true, { now, lesson: boardExample.lesson })
  await publish(author, state.memories[0])
  await publish(author, slackState().memories[0])
  const mixed = request('2501', next.subject, next.message + ' ' + boardExample.repeat)
  assert.equal(asMiss(await reader.run(recall(mixed))).reason, 'ambiguous')
  const twoKnown = request('2502', source.subject, source.message + ' CSV export stuck at 99%.')
  assert.equal(asMiss(await reader.run(recall(twoKnown))).reason, 'ambiguous')
  assert.equal(h.calls.searches, 1)
  assert.equal(h.calls.generations, 0)
})
