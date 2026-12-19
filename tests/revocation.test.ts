import assert from 'node:assert/strict'
import test from 'node:test'
import { memoryApprovalStore } from '../src/registry.ts'
import { approvedVersion, createAssistant, draftAction, withdrawals } from '../src/assist.ts'
import { localDesk } from '../src/localDesk.ts'
import { articles, tickets } from '../src/data.ts'
import { emptyWorkspace, markIncorrect, resolveTicket } from '../src/workspace.ts'

test('memory approvals keep withdrawn and superseded digests blocked for the lifetime of the shared store', async () => {
  const store = memoryApprovalStore()
  const old = '0'.repeat(64)
  const next = '1'.repeat(64)
  await store.write('issue', old)
  await store.write('issue', next)
  assert.equal(await store.isRevoked!('issue', old), true)
  await assert.rejects(store.write('issue', old))
  await store.withdraw!('issue', old)
  assert.equal(await store.read('issue'), next)
  await store.withdraw!('issue', next)
  await assert.rejects(store.write('issue', next))
  assert.equal(await store.read('issue'), undefined)
  await store.write('other-issue', next)
  assert.equal(await store.read('other-issue'), next)
  await store.write('other-issue', undefined)
  assert.equal(await store.isRevoked!('other-issue', next), true)
  await assert.rejects(store.write('other-issue', next))
})

test('a fresh assistant cannot republish a withdrawn workspace snapshot or restore it for another agent', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const values = new Map<string, string>()
  const storage = {
    getItem(key: string) { return values.get(key) ?? null },
    setItem(key: string, value: string) { values.set(key, value) },
    removeItem(key: string) { values.delete(key) },
  }
  const now = Date.now()
  const source = tickets.find(ticket => ticket.id === '1024')!
  const target = tickets.find(ticket => ticket.id === '1048')!
  const state = resolveTicket(emptyWorkspace(), source, articles[0].fix, true, { now })
  const snapshot = approvedVersion(state.memories[0])
  const publisher = createAssistant({ ...localDesk(storage), meko: false })
  assert.equal((await publisher.run({ action: 'publish', approved: snapshot })).result?.action, 'publish')
  const withdrawn = markIncorrect(state, snapshot.id, 'Incorrect guidance.', now)
  for (const action of await withdrawals(state.memories, withdrawn.memories)) {
    assert.equal((await publisher.run(action)).result?.action, 'withdraw')
  }
  await publisher.close()
  const stale = createAssistant({ ...localDesk(storage), meko: false })
  const reader = createAssistant({ ...localDesk(storage), meko: false })
  const retry = await stale.run({ action: 'publish', approved: snapshot })
  assert.ok(retry.error)
  assert.notEqual(retry.result?.action, 'publish')
  const result = await reader.run({ action: 'recall', ticket: draftAction(target).ticket })
  assert.equal(result.result?.action, 'miss')
  assert.equal(await localDesk(storage).approvals.read(snapshot.articleId), undefined)
  await stale.close()
  await reader.close()
})

test('withdrawal in a shared registry takes precedence over a pending memory write', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const { localStore } = await import('../src/benchmark.ts')
  const { fingerprint } = await import('../src/registry.ts')
  const { receipt } = await import('../src/assist.ts')
  const now = Date.now()
  const source = tickets.find(ticket => ticket.id === '1024')!
  const target = tickets.find(ticket => ticket.id === '1048')!
  const state = resolveTicket(emptyWorkspace(), source, articles[0].fix, true, { now })
  const approved = approvedVersion(state.memories[0])
  const digest = await fingerprint(receipt(approved))
  const approvals = memoryApprovalStore()
  const store = localStore()
  let release!: () => void
  let entered!: () => void
  const saving = new Promise<void>(resolve => { entered = resolve })
  const paused = new Promise<void>(resolve => { release = resolve })
  const first = createAssistant({
    meko: false, approvals,
    connect: async () => ({ ...store,
      async save(agent, text) { entered(); await paused; await store.save(agent, text) },
      async close() {},
    }),
  })
  const reviewer = createAssistant({ meko: false, approvals, connect: async () => ({ ...store, async close() {} }) })
  const reader = createAssistant({ meko: false, approvals, connect: async () => ({ ...store, async close() {} }) })
  t.after(async () => {
    release()
    await Promise.all([first.close(), reviewer.close(), reader.close()])
    await store.close()
  })
  const publishing = first.run({ action: 'publish', approved })
  await saving
  assert.equal((await reviewer.run({ action: 'withdraw', issue: approved.articleId, digest })).result?.action, 'withdraw')
  release()
  const published = await publishing
  assert.ok(published.error)
  assert.notEqual(published.result?.action, 'publish')
  assert.equal(await approvals.read(approved.articleId), undefined)
  assert.equal(await approvals.isRevoked!(approved.articleId, digest), true)
  const recalled = await reader.run({ action: 'recall', ticket: draftAction(target).ticket })
  assert.equal(recalled.result?.action, 'miss')
  assert.equal(Object.hasOwn(recalled.result!, 'fix'), false)
  assert.deepEqual(first.status().publishedDigests ?? [], [])
  assert.equal(JSON.stringify(first.status()).includes(approved.fix), false)
})

test('a withdrawal by another assistant invalidates cached workspace drafts without further model calls', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const { localStore } = await import('../src/benchmark.ts')
  const { fingerprint } = await import('../src/registry.ts')
  const { receipt } = await import('../src/assist.ts')
  const now = Date.now()
  const source = tickets.find(ticket => ticket.id === '1024')!
  const target = tickets.find(ticket => ticket.id === '1048')!
  const state = resolveTicket(emptyWorkspace(), source, articles[0].fix, true, { now })
  const memory = state.memories[0]
  const approved = approvedVersion(memory)
  const digest = await fingerprint(receipt(approved))
  const approvals = memoryApprovalStore()
  const store = localStore()
  const calls = { searches: 0, generations: 0 }
  const first = createAssistant({
    meko: false, approvals,
    connect: async () => ({ ...store,
      async search(agent, query) { calls.searches++; return store.search(agent, query) },
      async close() {},
    }),
    model: { async generate() { calls.generations++; return { text: approved.fix } } },
  })
  const reviewer = createAssistant({ meko: false, approvals, connect: async () => ({ ...store, async close() {} }) })
  t.after(async () => { await Promise.all([first.close(), reviewer.close()]); await store.close() })
  const action = draftAction(target, memory)
  const snapshot = structuredClone(action)
  const checked = await first.run(action)
  assert.equal(checked.result?.action, 'draft')
  assert.equal(checked.result?.action === 'draft' ? checked.result.source : undefined, 'workspace')
  assert.deepEqual(calls, { searches: 1, generations: 1 })
  assert.equal((await reviewer.run({ action: 'publish', approved })).result?.action, 'publish')
  const publishedStatus = reviewer.status()
  assert.deepEqual(publishedStatus.publishedDigests, [digest])
  assert.ok(publishedStatus.publishedDigests!.every(value => /^[a-f0-9]{64}$/.test(value)))
  const serializedStatus = JSON.stringify(publishedStatus)
  assert.equal(serializedStatus.includes(approved.fix), false)
  assert.equal(serializedStatus.includes(source.message), false)
  assert.equal(serializedStatus.includes(receipt(approved)), false)
  assert.equal((await reviewer.run({ action: 'withdraw', issue: approved.articleId, digest })).result?.action, 'withdraw')
  assert.deepEqual(reviewer.status().publishedDigests ?? [], [])
  assert.equal(JSON.stringify(reviewer.status()).includes(approved.fix), false)
  for (const request of [{ ...action, action: 'restore' as const }, action]) {
    const response = await first.run(request)
    assert.ok(response.error)
    assert.equal(response.result, undefined)
    assert.deepEqual(calls, { searches: 1, generations: 1 })
  }
  assert.deepEqual(action, snapshot)
  assert.equal(await approvals.read(approved.articleId), undefined)
})

test('refreshStatus clears a publication withdrawn by another assistant using only the approval registry', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const { fingerprint } = await import('../src/registry.ts')
  const { receipt } = await import('../src/assist.ts')
  const now = Date.now()
  const source = tickets.find(ticket => ticket.id === '1024')!
  const state = resolveTicket(emptyWorkspace(), source, articles[0].fix, true, { now })
  const approved = approvedVersion(state.memories[0])
  const digest = await fingerprint(receipt(approved))
  const approvals = memoryApprovalStore()
  const calls = { connections: 0, searches: 0, writes: 0, generations: 0 }
  const connect = async () => {
    calls.connections++
    return {
      async search() { calls.searches++; throw new Error('Unexpected search backend read.') },
      async save() { calls.writes++ },
      async close() {},
    }
  }
  const first = createAssistant({
    meko: false, approvals, connect,
    model: { async generate() { calls.generations++; throw new Error('Unexpected model call.') } },
  })
  const reviewer = createAssistant({ meko: false, approvals, connect })
  t.after(async () => { await Promise.all([first.close(), reviewer.close()]) })
  assert.equal((await first.run({ action: 'publish', approved })).result?.action, 'publish')
  assert.deepEqual(first.status().publishedDigests, [digest])
  assert.deepEqual(calls, { connections: 1, searches: 0, writes: 1, generations: 0 })
  const before = structuredClone(calls)
  const used = structuredClone({ first: first.status().used, reviewer: reviewer.status().used })
  assert.equal((await reviewer.run({ action: 'withdraw', issue: approved.articleId, digest })).result?.action, 'withdraw')
  assert.equal(await approvals.read(approved.articleId), undefined)
  const refreshed = await first.refreshStatus()
  assert.deepEqual(refreshed.publishedDigests ?? [], [])
  assert.deepEqual(first.status().publishedDigests ?? [], [])
  assert.equal(JSON.stringify(refreshed).includes(approved.fix), false)
  assert.deepEqual(calls, before)
  assert.deepEqual({ first: first.status().used, reviewer: reviewer.status().used }, used)
})
