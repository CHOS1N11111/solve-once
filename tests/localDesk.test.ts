import assert from 'node:assert/strict'
import test from 'node:test'
import { localDesk } from '../src/localDesk.ts'
import { approvedVersion, createAssistant, draftAction, receipt } from '../src/assist.ts'
import { articles, tickets } from '../src/data.ts'
import { fingerprint } from '../src/registry.ts'
import { day, emptyWorkspace, investigate, resolveTicket } from '../src/workspace.ts'

const keys = ['solve-once:publications:v1', 'solve-once:approvals:v1', 'solve-once:revocations:v1']
const now = Date.now()
const first = tickets.find(ticket => ticket.id === '1024')!
const repeat = tickets.find(ticket => ticket.id === '1048')!

class FakeStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  values = new Map<string, string>()
  touched: string[] = []
  fail: 'read' | 'write' | 'remove' | undefined
  getItem(key: string) {
    this.touched.push(key)
    if (this.fail === 'read') throw new Error('PRIVATE_STORAGE_DETAIL')
    return this.values.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.touched.push(key)
    if (this.fail === 'write') throw new Error('PRIVATE_STORAGE_DETAIL')
    this.values.set(key, value)
  }
  removeItem(key: string) {
    this.touched.push(key)
    if (this.fail === 'remove') throw new Error('PRIVATE_STORAGE_DETAIL')
    this.values.delete(key)
  }
}

function approval(index = 0, fix = articles[0].fix) {
  return {
    id: index ? `revision-${index}` : 'fix-1024', sourceId: '1024', articleId: articles[0].id,
    agent: first.agent, language: 'en' as const, fix, reviewedAt: now, expiresAt: now + day,
  }
}

test('multiple desks and fresh instances share search candidates and independent approval fingerprints', async () => {
  const storage = new FakeStorage()
  const firstDesk = localDesk(storage)
  const otherDesk = localDesk(storage)
  const connection = await firstDesk.connect()
  const text = receipt(approval())
  await connection.save(first.agent, text)
  assert.deepEqual(await otherDesk.publications(), new Set())
  const digest = await fingerprint(text)
  await firstDesk.approvals.write(articles[0].id, digest)
  await connection.close()
  await assert.rejects(connection.search(first.agent, 'CSV export stuck'))
  const reloaded = localDesk(storage)
  assert.equal(await reloaded.approvals.read(articles[0].id), digest)
  assert.deepEqual(await reloaded.publications(), new Set([text]))
  const reopened = await reloaded.connect()
  assert.deepEqual((await reopened.search(repeat.agent, repeat.subject + ' ' + repeat.message)).memory, [text])
  await otherDesk.approvals.write(articles[0].id, undefined)
  assert.deepEqual(await reloaded.publications(), new Set())
  assert.deepEqual((await reopened.search(repeat.agent, 'CSV export stuck')).memory, [text])
  assert.ok(storage.touched.every(key => keys.includes(key)))
  await reopened.close()
})

test('a withdrawal leaves searchable history while preventing independent assistant verification', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const storage = new FakeStorage()
  const publisher = localDesk(storage)
  const session = createAssistant({ ...publisher, meko: false, now: () => now })
  const state = resolveTicket(emptyWorkspace(), first, articles[0].fix, true, { now })
  const approved = approvedVersion(investigate(repeat, state.memories, now).memory!)
  assert.equal((await session.run({ action: 'publish', approved })).result?.action, 'publish')
  await session.close()
  const restored = localDesk(storage)
  const reader = createAssistant({ ...restored, meko: false, now: () => now })
  const hit = await reader.run(draftAction(repeat))
  assert.equal(hit.result?.action === 'draft' && hit.result.source, 'verified')
  await publisher.approvals.write(approved.articleId, undefined)
  const withdrawn = await reader.run(draftAction(repeat))
  assert.equal(withdrawn.error, undefined)
  assert.notEqual(withdrawn.result?.action === 'draft' && withdrawn.result.source, 'verified')
  const candidates = await restored.connect()
  assert.equal((await candidates.search(repeat.agent, repeat.subject + ' ' + repeat.message)).memory.length, 1)
  assert.deepEqual(await restored.publications(), new Set())
  await candidates.close()
  await reader.close()
})

test('separate storage ports and memory-only desks have isolated indexes and approvals', async () => {
  const one = localDesk(new FakeStorage())
  const two = localDesk(new FakeStorage())
  const memory = localDesk()
  const otherMemory = localDesk()
  const text = receipt(approval())
  for (const desk of [one, memory]) {
    const connection = await desk.connect()
    await connection.save(first.agent, text)
    await desk.approvals.write(articles[0].id, await fingerprint(text))
    await connection.close()
    assert.deepEqual(await desk.publications(), new Set([text]))
  }
  for (const desk of [two, otherMemory]) {
    assert.deepEqual(await desk.publications(), new Set())
    assert.equal(await desk.approvals.read(articles[0].id), undefined)
  }
})

test('publications require the exact current digest and return defensive sets', async () => {
  const desk = localDesk()
  const connection = await desk.connect()
  const old = receipt(approval())
  const next = receipt(approval(1, 'Export a week at a time and keep a single header.'))
  await connection.save(first.agent, old)
  await connection.save(first.agent, old)
  await connection.save(first.agent, next)
  await desk.approvals.write(articles[0].id, await fingerprint(next))
  const published = await desk.publications()
  assert.deepEqual(published, new Set([next]))
  published.clear()
  assert.deepEqual(await desk.publications(), new Set([next]))
  await desk.approvals.write(articles[0].id, '0'.repeat(64))
  assert.deepEqual(await desk.publications(), new Set())
  await connection.close()
})

test('corrupt indexes or fingerprints fail closed with sanitized errors until reset', async () => {
  const badValues = [
    [keys[0], '{PRIVATE_BROKEN_RECORD'], [keys[0], '{}'], [keys[0], JSON.stringify(['not JSON'])],
    [keys[0], JSON.stringify([receipt(approval()) + ' extra'])],
    [keys[0], JSON.stringify([receipt(approval()), receipt(approval())])],
    [keys[0], JSON.stringify([JSON.stringify({ ...JSON.parse(receipt(approval())), privateText: 'private' })])],
    [keys[1], '{}'], [keys[1], JSON.stringify([[articles[0].id, 'invalid']])],
    [keys[1], JSON.stringify([[articles[0].id, '0'.repeat(64)], [articles[0].id, '1'.repeat(64)]])],
    [keys[1], JSON.stringify([['', '0'.repeat(64)]])],
    [keys[2], '{}'], [keys[2], JSON.stringify([[articles[0].id, 'invalid']])],
    [keys[2], JSON.stringify([[articles[0].id, '0'.repeat(64)], [articles[0].id, '0'.repeat(64)]])],
  ]
  for (const [key, raw] of badValues) {
    const storage = new FakeStorage()
    storage.values.set(key, raw)
    const desk = localDesk(storage)
    await assert.rejects(desk.connect(), { message: 'Local publication storage is unavailable or invalid.' })
    await assert.rejects(desk.publications(), { message: 'Local publication storage is unavailable or invalid.' })
    desk.reset()
    assert.deepEqual(await desk.publications(), new Set())
  }
})

test('storage read, write and removal failures never grant in-memory authorization', async () => {
  for (const failure of ['read', 'write', 'remove'] as const) {
    const storage = new FakeStorage()
    const desk = localDesk(storage)
    const connection = await desk.connect()
    storage.fail = failure
    if (failure === 'read') await assert.rejects(desk.publications(), { message: 'Local publication storage is unavailable or invalid.' })
    if (failure === 'write') await assert.rejects(desk.approvals.write(articles[0].id, '0'.repeat(64)), { message: 'Local publication storage is unavailable or invalid.' })
    if (failure === 'remove') assert.throws(() => desk.reset(), { message: 'Local publication storage is unavailable or invalid.' })
    storage.fail = undefined
    await assert.rejects(connection.search(first.agent, 'CSV export stuck'))
    await assert.rejects(desk.approvals.read(articles[0].id))
    desk.reset()
    assert.equal(await desk.approvals.read(articles[0].id), undefined)
    await connection.close()
  }
})

test('reset clears only publications and approval keys while preserving workspace data', async () => {
  const storage = new FakeStorage()
  storage.values.set('solve-once:workspace:v1', 'untouched workspace')
  const desk = localDesk(storage)
  const connection = await desk.connect()
  const text = receipt(approval())
  await connection.save(first.agent, text)
  await desk.approvals.write(articles[0].id, await fingerprint(text))
  desk.reset()
  assert.equal(storage.values.get('solve-once:workspace:v1'), 'untouched workspace')
  assert.ok(storage.touched.every(key => keys.includes(key)))
  assert.deepEqual(await localDesk(storage).publications(), new Set())
  assert.deepEqual((await connection.search(first.agent, 'CSV export stuck')).memory, [])
  await connection.close()
})

test('bounded persistence rejects oversized records, indexes, registries and invalid digests', async () => {
  const desk = localDesk()
  const connection = await desk.connect()
  await assert.rejects(connection.save(first.agent, 'x'.repeat(16_001)))
  await assert.rejects(desk.approvals.write('x'.repeat(1001), '0'.repeat(64)))
  await assert.rejects(desk.approvals.write(articles[0].id, 'A'.repeat(64)))
  for (let index = 1; index <= 128; index++) await connection.save(first.agent, receipt(approval(index)))
  await assert.rejects(connection.save(first.agent, receipt(approval(129))))
  await connection.close()
  const registry = localDesk()
  for (let index = 0; index < 128; index++) await registry.approvals.write(`issue-${index}`, '0'.repeat(64))
  await assert.rejects(registry.approvals.write('issue-129', '0'.repeat(64)))
  for (const raw of [' '.repeat(256 * 1024 + 1), JSON.stringify(['€'.repeat(90_000)])]) {
    const storage = new FakeStorage()
    storage.values.set(keys[0], raw)
    await assert.rejects(localDesk(storage).publications())
  }
})

test('withdrawn and superseded browser approvals cannot be restored by another desk or a reload', async () => {
  const storage = new FakeStorage()
  const desk = localDesk(storage)
  const issue = articles[0].id
  const old = '0'.repeat(64)
  const next = '1'.repeat(64)
  await desk.approvals.write(issue, old)
  await desk.approvals.write(issue, next)
  const reloaded = localDesk(storage)
  assert.equal(await reloaded.approvals.isRevoked!(issue, old), true)
  await assert.rejects(reloaded.approvals.write(issue, old))
  assert.equal(await desk.approvals.read(issue), next)
  await desk.approvals.withdraw!(issue, old)
  assert.equal(await reloaded.approvals.read(issue), next)
  await reloaded.approvals.withdraw!(issue, next)
  await assert.rejects(localDesk(storage).approvals.write(issue, next))
  assert.equal(await localDesk(storage).approvals.read(issue), undefined)
  await desk.approvals.write('other-issue', old)
  assert.equal(await desk.approvals.read('other-issue'), old)
  // A stale approval key cannot override the separate withdrawal history.
  storage.values.set(keys[1], JSON.stringify([[issue, old]]))
  assert.equal(await localDesk(storage).approvals.read(issue), undefined)
  desk.reset()
  assert.equal(await localDesk(storage).approvals.isRevoked!(issue, old), false)
  await desk.approvals.write(issue, old)
  assert.equal(await desk.approvals.read(issue), old)
})
