import assert from 'node:assert/strict'
import test from 'node:test'
import type { ContextStore } from '../tools/meko.ts'
import { createHandoff, type HandoffAction } from '../src/handoff.ts'
import { articles, tickets } from '../src/data.ts'

const oldTicket = tickets.find(ticket => ticket.id === '1024')!
const newTicket = tickets.find(ticket => ticket.id === '1048')!
const guide = articles[0]
const foreign = 'UNTRUSTED_PROVIDER_PAYLOAD_DO_NOT_DISPLAY'
const empty = () => ({ memory: [] as string[], knowledge: [] as string[], conversations: [] as string[] })

function fixture() {
  let connections = 0
  let closes = 0
  const searches: { agent: string; query: string }[] = []
  const saves: { agent: string; text: string }[] = []
  let retrieved: (saved: string) => string[] = saved => saved ? [saved] : []
  const store: ContextStore = {
    async search(agent, query) {
      searches.push({ agent, query })
      return { memory: retrieved(saves[0]?.text ?? ''), knowledge: [foreign], conversations: [foreign] }
    },
    async save(agent, text) { saves.push({ agent, text }) },
    async close() { closes++ },
  }
  const handoff = createHandoff(async () => { connections++; return store }, 'handoff-test-run')
  return {
    handoff, searches, saves,
    connections: () => connections,
    closes: () => closes,
    retrieve: (value: typeof retrieved) => { retrieved = value },
  }
}

test('ready views and closing an unused handoff never access a service', async () => {
  const fixtureRun = fixture()
  assert.deepEqual(fixtureRun.handoff.view(), { stage: 'ready', searches: 0, writes: 0 })
  fixtureRun.handoff.view()
  assert.equal(fixtureRun.connections(), 0)
  assert.equal(fixtureRun.searches.length, 0)
  assert.equal(fixtureRun.saves.length, 0)
  await fixtureRun.handoff.close()
  assert.equal(fixtureRun.connections(), 0)
})

for (const approval of ['approve-guide', 'approve-revision'] as const) {
  test(`${approval} stores one Theo receipt and Iris recalls the exact approved fix`, async () => {
    const run = fixture()
    const review = await run.handoff.act('search')
    assert.equal(review.stage, 'review')
    assert.equal(review.searches, 1)
    assert.equal(review.writes, 0)
    assert.equal(run.saves.length, 0)
    assert.deepEqual(run.searches, [{ agent: 'Theo', query: `${oldTicket.subject} ${oldTicket.message}` }])

    const approved = await run.handoff.act(approval)
    assert.equal(approved.stage, 'saved')
    assert.equal(approved.searches, 1)
    assert.equal(approved.writes, 1)
    assert.ok(approved.fix)
    if (approval === 'approve-guide') assert.equal(approved.fix, guide.fix)
    else assert.notEqual(approved.fix, guide.fix)
    assert.equal(run.saves.length, 1)
    assert.equal(run.saves[0].agent, 'Theo')
    const receipt = JSON.parse(run.saves[0].text)
    assert.equal(receipt.runId, 'handoff-test-run')
    assert.equal(receipt.issue, guide.id)
    assert.equal(receipt.fix, approved.fix)
    assert.equal(receipt.sourceId, '1024')

    const recalled = await run.handoff.act('recall')
    assert.equal(recalled.stage, 'hit')
    assert.equal(recalled.fix, approved.fix)
    assert.equal(recalled.searches, 2)
    assert.equal(recalled.writes, 1)
    assert.deepEqual(run.searches[1], { agent: 'Iris', query: `${newTicket.subject} ${newTicket.message}` })
    assert.equal(run.connections(), 1)
    assert.ok(!JSON.stringify([review, approved, recalled, run.handoff.view()]).includes(foreign))
    await run.handoff.close()
    assert.equal(run.closes(), 1)
  })
}

test('missing, stale, changed, and unrelated memories never become an approved recall', async () => {
  const variants: Record<string, (saved: string) => string[]> = {
    missing: () => [],
    stale: saved => [saved.replace('handoff-test-run', 'previous-test-run')],
    changed: saved => [saved + ' '],
    unrelated: () => [foreign],
  }
  for (const [name, retrieved] of Object.entries(variants)) {
    const run = fixture()
    await run.handoff.act('search')
    await run.handoff.act('approve-revision')
    run.retrieve(retrieved)
    const recalled = await run.handoff.act('recall')
    assert.equal(recalled.stage, 'miss', name)
    assert.equal(recalled.fix, undefined, name)
    assert.equal(run.saves.length, 1, name)
    assert.ok(!JSON.stringify(recalled).includes(foreign), name)
    await run.handoff.close()
  }
})

test('out-of-order, duplicate, and stale actions reject without additional calls', async () => {
  const run = fixture()
  const calls = () => [run.connections(), run.searches.length, run.saves.length]
  const rejectsWithoutCalls = async (actions: HandoffAction[]) => {
    for (const action of actions) {
      const before = calls()
      await assert.rejects(run.handoff.act(action))
      assert.deepEqual(calls(), before, action)
    }
  }
  await rejectsWithoutCalls(['approve-guide', 'approve-revision', 'recall'])
  await run.handoff.act('search')
  await rejectsWithoutCalls(['search', 'recall'])
  await run.handoff.act('approve-guide')
  await rejectsWithoutCalls(['search', 'approve-guide', 'approve-revision'])
  await run.handoff.act('recall')
  await rejectsWithoutCalls(['search', 'approve-guide', 'approve-revision', 'recall'])
  await run.handoff.close()
})

test('concurrent actions reject while the first service operation remains pending', async () => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let connections = 0
  let searches = 0
  let saves = 0
  const store: ContextStore = {
    async search() { searches++; await gate; return empty() },
    async save() { saves++ },
    async close() {},
  }
  const handoff = createHandoff(async () => { connections++; return store }, 'concurrent-test-run')
  const pending = handoff.act('search')
  try {
    await assert.rejects(handoff.act('search'))
    await assert.rejects(handoff.act('approve-guide'))
    await assert.rejects(handoff.act('recall'))
    assert.equal(connections, 1)
    assert.equal(searches, 1)
    assert.equal(saves, 0)
  } finally { release() }
  assert.equal((await pending).stage, 'review')
  await handoff.close()
})

test('connection, search, save, and recall failures fail closed and cannot retry', async () => {
  for (const failure of ['connect', 'search', 'save', 'recall']) {
    const calls: string[] = []
    let searches = 0
    const store: ContextStore = {
      async search() {
        calls.push('search')
        searches++
        if (failure === 'search' || (failure === 'recall' && searches === 2)) throw new Error(foreign)
        return empty()
      },
      async save() { calls.push('save'); if (failure === 'save') throw new Error(foreign) },
      async close() { calls.push('close') },
    }
    const handoff = createHandoff(async () => {
      calls.push('connect')
      if (failure === 'connect') throw new Error(foreign)
      return store
    }, 'failure-test-run')
    if (failure === 'connect' || failure === 'search') await assert.rejects(handoff.act('search'))
    else {
      await handoff.act('search')
      if (failure === 'save') await assert.rejects(handoff.act('approve-guide'))
      else {
        await handoff.act('approve-guide')
        await assert.rejects(handoff.act('recall'))
      }
    }
    assert.equal(handoff.view().stage, 'failed', failure)
    assert.equal(handoff.view().fix, undefined, failure)
    assert.ok(!JSON.stringify(handoff.view()).includes(foreign), failure)
    const snapshot = [...calls]
    for (const action of ['search', 'approve-guide', 'approve-revision', 'recall'] as const) {
      await assert.rejects(handoff.act(action))
    }
    assert.deepEqual(calls, snapshot, failure)
    await handoff.close()
  }
})
