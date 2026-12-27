import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedVersion, createAssistant, draftAction, type AssistResponse, type Operations } from '../src/assist.ts'
import { localStore } from '../src/benchmark.ts'
import { articles, tickets } from '../src/data.ts'
import { memoryApprovalStore, type ApprovalStore } from '../src/registry.ts'
import { emptyWorkspace, resolveTicket } from '../src/workspace.ts'
import type { ModelClient } from '../tools/model.ts'

const now = Date.UTC(2030, 0, 1)
const first = tickets.find(ticket => ticket.id === '1047')!
const repeat = tickets.find(ticket => ticket.id === '1035')!
const usage = { inputTokens: 80, outputTokens: 20, totalTokens: 100 }
const reviewedFix = 'Invite the Orbit app to the private Slack channel, reconnect it in Settings, then confirm a test notification arrives.'

function approval() {
  const workspace = emptyWorkspace()
  assert.equal(workspace.memories.length, 0)
  const reviewed = resolveTicket(workspace, first, reviewedFix, true, { now })
  return approvedVersion(reviewed.memories[0])
}

function draft(response: AssistResponse) {
  assert.equal(response.error, undefined)
  if (response.result?.action !== 'draft') assert.fail('Expected a draft.')
  return response.result
}

function harness() {
  const approvals = memoryApprovalStore()
  const index = localStore()
  const calls = { connects: 0, searches: 0, writes: 0, generations: 0 }
  const create = (options: {
    skipEmptySearch?: boolean; approvals?: ApprovalStore | null; model?: boolean
    generate?: ModelClient['generate']; limits?: Operations
  } = {}) => createAssistant({
    connect: async () => { calls.connects++; return {
      async search(actor, query) { calls.searches++; return index.search(actor, query) },
      async save(actor, text) { calls.writes++; return index.save(actor, text) },
      close: () => index.close(),
    } },
    approvals: options.approvals === null ? undefined : options.approvals ?? approvals,
    model: options.model === false ? undefined : { async generate(instructions, input) {
      calls.generations++
      return options.generate ? options.generate(instructions, input) : { text: articles[1].fix, usage }
    } },
    skipEmptySearch: options.skipEmptySearch, limits: options.limits ?? { searches: 3, writes: 1, generations: 3 },
    meko: false, now: () => now,
  })
  return { create, approvals, calls }
}

test('an opted-in guide draft skips connection and search only for an explicitly empty registry', async () => {
  const h = harness()
  assert.equal(await h.approvals.isEmpty!(), true)
  const session = h.create({ skipEmptySearch: true, limits: { searches: 0, writes: 0, generations: 1 } })
  const result = draft(await session.run(draftAction(first)))
  assert.equal(result.searchSkipped, 'empty')
  assert.equal(result.searchMs, 0)
  assert.deepEqual(result.counts, { memory: 0, knowledge: 0, conversations: 0 })
  assert.equal(result.source, 'guide')
  assert.equal(result.generated, true)
  assert.deepEqual(result.usage, usage)
  assert.deepEqual(session.status().used, { searches: 0, writes: 0, generations: 1 })
  assert.deepEqual(h.calls, { connects: 0, searches: 0, writes: 0, generations: 1 })
  const blocked = await session.run(draftAction(repeat))
  assert.match(blocked.error ?? '', /model limit/i)
  assert.equal(blocked.result, undefined)
  assert.equal(h.calls.generations, 1)
  const lookup = await session.run({ action: 'recall', ticket: draftAction(first).ticket })
  assert.match(lookup.error ?? '', /limit reached/i)
  assert.equal(h.calls.connects, 0)
  await session.close()
})

test('skipping an empty search does not bypass the model generation allowance', async () => {
  const h = harness()
  const session = h.create({ skipEmptySearch: true, limits: { searches: 1, writes: 0, generations: 0 } })
  const result = await session.run(draftAction(first))
  assert.match(result.error ?? '', /model limit/i)
  assert.equal(result.result, undefined)
  assert.deepEqual(h.calls, { connects: 0, searches: 0, writes: 0, generations: 0 })
  await session.close()
})

test('a model-free cold start returns the guide without inventing search or model timing', async () => {
  const h = harness()
  const session = h.create({ skipEmptySearch: true, model: false })
  const result = draft(await session.run(draftAction(first)))
  assert.equal(result.fix, articles[1].fix)
  assert.equal(result.searchSkipped, 'empty')
  assert.equal(result.searchMs, 0)
  assert.equal(result.modelMs, undefined)
  assert.equal(result.usage, undefined)
  assert.equal(result.generated, false)
  assert.deepEqual(h.calls, { connects: 0, searches: 0, writes: 0, generations: 0 })
  await session.close()
})

test('default comparison behavior and independent recall still perform an actual local search', async () => {
  for (const action of ['draft', 'recall'] as const) {
    const h = harness()
    const session = h.create({ model: false, ...(action === 'recall' && { skipEmptySearch: true }) })
    const request = draftAction(first)
    const response = await session.run({ ...request, action })
    if (action === 'draft') assert.equal(draft(response).searchSkipped, undefined)
    else assert.equal(response.result?.action, 'miss')
    assert.deepEqual(h.calls, { connects: 1, searches: 1, writes: 0, generations: 0 })
    assert.equal(session.status().used.searches, 1)
    await session.close()
  }
})

test('an approved workspace draft searches even when the shared registry is empty', async () => {
  const h = harness()
  const session = h.create({ skipEmptySearch: true, model: false })
  const result = draft(await session.run({ ...draftAction(first), approved: approval() }))
  assert.equal(result.source, 'workspace')
  assert.equal(result.searchSkipped, undefined)
  assert.deepEqual(h.calls, { connects: 1, searches: 1, writes: 0, generations: 0 })
  await session.close()
})

test('missing explicit registry, missing emptiness capability and nonempty registries fall back to search', async () => {
  for (const kind of ['implicit', 'legacy', 'nonempty'] as const) {
    const h = harness()
    const { isEmpty: _isEmpty, ...legacy } = h.approvals
    if (kind === 'nonempty') await h.approvals.write('unrelated-fixture-issue', 'a'.repeat(64))
    const session = h.create({ skipEmptySearch: true, model: false,
      approvals: kind === 'implicit' ? null : kind === 'legacy' ? legacy : h.approvals,
    })
    assert.equal(draft(await session.run(draftAction(first))).searchSkipped, undefined)
    assert.deepEqual(h.calls, { connects: 1, searches: 1, writes: 0, generations: 0 })
    await session.close()
  }
})

test('a fresh publication makes another agent search and retrieve the actual localStore receipt', async () => {
  const h = harness()
  const writer = h.create({ model: false })
  assert.equal((await writer.run({ action: 'publish', approved: approval() })).result?.action, 'publish')
  assert.equal(await h.approvals.isEmpty!(), false)
  const reader = h.create({ skipEmptySearch: true, model: false })
  const result = draft(await reader.run(draftAction(repeat)))
  assert.equal(result.source, 'verified')
  assert.equal(result.sourceAgent, first.agent)
  assert.notEqual(repeat.agent, first.agent)
  assert.equal(result.fix, reviewedFix)
  assert.equal(result.sourceId, first.id)
  assert.equal(result.searchSkipped, undefined)
  assert.equal(result.generated, false)
  assert.deepEqual(reader.status().used, { searches: 1, writes: 0, generations: 0 })
  assert.deepEqual(h.calls, { connects: 2, searches: 1, writes: 1, generations: 0 })
  await reader.close()
  await writer.close()
})

test('another author publication invalidates both same-ticket cold cache and restore', async () => {
  const h = harness()
  const reader = h.create({ skipEmptySearch: true, model: false })
  const restoring = h.create({ skipEmptySearch: true, model: false })
  const action = draftAction(repeat)
  const original = draft(await reader.run(action))
  assert.equal(original.searchSkipped, 'empty')
  assert.deepEqual(draft(await reader.run(action)), original)
  draft(await restoring.run(action))
  assert.equal(draft(await restoring.run({ ...action, action: 'restore' })).searchSkipped, 'empty')
  assert.equal(h.calls.connects, 0)
  const writer = h.create({ model: false })
  assert.equal((await writer.run({ action: 'publish', approved: approval() })).result?.action, 'publish')
  const restored = await restoring.run({ ...action, action: 'restore' })
  assert.equal(restored.result, undefined)
  assert.match(restored.error ?? '', /no current check/i)
  assert.equal(h.calls.searches, 0)
  for (const session of [reader, restoring]) {
    const current = draft(await session.run(action))
    assert.equal(current.source, 'verified')
    assert.equal(current.fix, reviewedFix)
    assert.equal(current.searchSkipped, undefined)
    assert.equal(session.status().used.searches, 1)
  }
  assert.deepEqual(h.calls, { connects: 3, searches: 2, writes: 1, generations: 0 })
  await reader.close()
  await restoring.close()
  await writer.close()
})

test('a publication during generation discards the draft and leaves no restorable cold cache', async () => {
  const h = harness()
  let release!: (value: { text: string }) => void
  let started!: () => void
  const generating = new Promise<void>(resolve => { started = resolve })
  const reader = h.create({ skipEmptySearch: true, generate: () => {
    started()
    return new Promise(resolve => { release = resolve })
  } })
  const action = draftAction(repeat)
  const pending = reader.run(action)
  await generating
  const writer = h.create({ model: false })
  assert.equal((await writer.run({ action: 'publish', approved: approval() })).result?.action, 'publish')
  release({ text: 'PRIVATE_IN_FLIGHT_DRAFT' })
  const response = await pending
  assert.equal(response.result, undefined)
  assert.match(response.error ?? '', /published fixes changed/i)
  assert.equal(JSON.stringify(response).includes('PRIVATE_IN_FLIGHT_DRAFT'), false)
  assert.deepEqual(reader.status().used, { searches: 0, writes: 0, generations: 1 })
  assert.equal((await reader.run({ ...action, action: 'restore' })).result, undefined)
  assert.deepEqual(h.calls, { connects: 1, searches: 0, writes: 1, generations: 1 })
  await reader.close()
  await writer.close()
})

test('emptiness probe failures stop conservatively before search, cache restoration or returning a generated answer', async () => {
  for (const stage of ['initial', 'cache', 'after generation'] as const) {
    const h = harness()
    let fail = stage === 'initial'
    const approvals = { ...h.approvals, async isEmpty() {
      if (fail) throw new Error('PRIVATE_REGISTRY_FAILURE')
      return true
    } }
    const session = h.create({ skipEmptySearch: true, approvals, model: stage === 'after generation',
      generate: async () => { fail = true; return { text: 'PRIVATE_GENERATED_DRAFT' } },
    })
    const action = draftAction(first)
    if (stage === 'cache') {
      draft(await session.run(action))
      fail = true
    }
    const response = await session.run(stage === 'cache' ? { ...action, action: 'restore' } : action)
    assert.equal(response.result, undefined)
    assert.match(response.error ?? '', /stopped without retry/i)
    assert.equal(JSON.stringify(response).includes('PRIVATE_'), false)
    assert.equal(session.status().stopped, true)
    assert.deepEqual(h.calls, { connects: 0, searches: 0, writes: 0, generations: stage === 'after generation' ? 1 : 0 })
    await session.run(action)
    assert.equal(h.calls.connects, 0)
    await session.close()
  }
})
