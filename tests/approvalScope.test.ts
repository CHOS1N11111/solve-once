import assert from 'node:assert/strict'
import test from 'node:test'
import { receipt } from '../src/assist.ts'
import { articles } from '../src/data.ts'
import { lessonId } from '../src/learning.ts'
import { localDesk } from '../src/localDesk.ts'
import { memoryApprovalStore } from '../src/registry.ts'

const issue = articles[0].id
const other = articles[1].id
const digest = 'a'.repeat(64)
const replacement = 'b'.repeat(64)
const keys = ['solve-once:approvals:v1', 'solve-once:revocations:v1', 'solve-once:publications:v1']
const lesson = {
  title: 'Board freezes after pinning a lane',
  conditions: ['board | kanban', 'pin | pinned | pinning', 'lane | swimlane', 'freeze | freezes | frozen'],
  exclusions: ['offline'],
}
const expert = lessonId(lesson)

function browserStorage() {
  const values = new Map<string, string>()
  return {
    values,
    getItem(key: string) { return values.get(key) ?? null },
    setItem(key: string, value: string) { values.set(key, value) },
    removeItem(key: string) { values.delete(key) },
  }
}

for (const [name, create] of [
  ['memory', () => memoryApprovalStore()],
  ['browser', () => localDesk(browserStorage()).approvals],
] as const) {
  test(`${name} scopes ignore only named built-in issues and preserve the unscoped probe`, async () => {
    const store = create()
    const ignored = new Set([other])
    assert.equal(await store.isEmpty!(ignored), true)
    await store.write(other, digest)
    assert.equal(await store.isEmpty!(), false)
    assert.equal(await store.isEmpty!(new Set()), false)
    assert.equal(await store.isEmpty!(ignored), true)
    await store.write(issue, replacement)
    assert.equal(await store.isEmpty!(ignored), false)
    await store.write(issue, undefined)
    assert.equal(await store.isEmpty!(ignored), true)
    assert.equal(await store.read(other), digest)
    assert.deepEqual(ignored, new Set([other]))
  })

  test(`${name} never scopes away expert lessons or unknown approvals`, async () => {
    const store = create()
    const ignored = new Set([...articles.map(article => article.id), expert, 'unknown-issue'])
    await store.write(other, digest)
    assert.equal(await store.isEmpty!(ignored), true)
    await store.write(expert, replacement)
    assert.equal(await store.isEmpty!(ignored), false)
    await store.write(expert, undefined)
    await store.write('unknown-issue', replacement)
    assert.equal(await store.isEmpty!(ignored), false)
    await store.write('unknown-issue', undefined)
    assert.equal(await store.isEmpty!(ignored), true)
  })

  test(`${name} scope probes leave withdrawal and supersession protections intact`, async () => {
    const store = create()
    const ignored = new Set([other])
    await store.write(issue, digest)
    await store.write(other, digest)
    await store.write(issue, replacement)
    await store.withdraw!(issue, digest)
    assert.equal(await store.isEmpty!(ignored), false)
    assert.equal(await store.read(issue), replacement)
    assert.equal(await store.isRevoked!(issue, digest), true)
    await assert.rejects(store.write(issue, digest))
    await store.withdraw!(issue, replacement)
    assert.equal(await store.isEmpty!(ignored), true)
    assert.equal(await store.isEmpty!(), false)
    assert.equal(await store.isRevoked!(issue, replacement), true)
    await assert.rejects(store.write(issue, replacement))
    assert.equal(await store.read(other), digest)
  })

  test(`${name} specialist versions track custom approvals independently of built-in guides`, async () => {
    const store = create()
    const initial = await store.specialistVersion!()
    await store.write(issue, digest)
    assert.equal(await store.specialistVersion!(), initial)
    await store.write(issue, replacement)
    assert.equal(await store.specialistVersion!(), initial)
    await store.withdraw!(issue, replacement)
    assert.equal(await store.specialistVersion!(), initial)
    for (const custom of [expert, 'unknown-issue']) {
      await store.write(custom, digest)
      const added = await store.specialistVersion!()
      assert.notEqual(added, initial)
      await store.write(custom, replacement)
      const replaced = await store.specialistVersion!()
      assert.notEqual(replaced, added)
      await store.withdraw!(custom, replacement)
      const withdrawn = await store.specialistVersion!()
      assert.notEqual(withdrawn, replaced)
      assert.equal(withdrawn, initial)
    }
  })
}

test('browser scope probes share current approvals and never write browser storage', async () => {
  const storage = browserStorage()
  const writer = localDesk(storage)
  const reader = localDesk(storage)
  const ignored = new Set([other])
  await writer.approvals.write(other, digest)
  const before = new Map(storage.values)
  assert.equal(await reader.approvals.isEmpty!(ignored), true)
  assert.equal(await localDesk(storage).approvals.isEmpty!(), false)
  assert.deepEqual(storage.values, before)
  await writer.approvals.write(expert, replacement)
  assert.equal(await reader.approvals.isEmpty!(ignored), false)
  await writer.approvals.withdraw!(expert, replacement)
  assert.equal(await reader.approvals.isEmpty!(ignored), true)
})

test('browser scope probes validate expired publication history without treating relevant approval as empty', async () => {
  const storage = browserStorage()
  const desk = localDesk(storage)
  const reviewedAt = Date.UTC(2000, 0, 1)
  const text = receipt({
    id: 'fix-6001', sourceId: '6001', articleId: issue, agent: 'Theo', language: 'en',
    fix: articles[0].fix, reviewedAt, expiresAt: reviewedAt + 86_400_000,
  })
  const connection = await desk.connect()
  await connection.save('Theo', text)
  assert.equal(await desk.approvals.isEmpty!(new Set([other])), true)
  await desk.approvals.write(issue, digest)
  assert.equal(await desk.approvals.isEmpty!(new Set([other])), false)
  assert.equal(await desk.approvals.isEmpty!(new Set([issue])), true)
  assert.equal(await desk.approvals.isEmpty!(), false)
  await connection.close()
})

test('browser scope probes honor withdrawal history even when a stale approval remains stored', async () => {
  const storage = browserStorage()
  storage.values.set(keys[0], JSON.stringify([[issue, digest], [other, replacement]]))
  storage.values.set(keys[1], JSON.stringify([[issue, digest]]))
  const before = new Map(storage.values)
  const store = localDesk(storage).approvals
  assert.equal(await store.isEmpty!(new Set([other])), true)
  assert.equal(await store.isEmpty!(), false)
  assert.equal(await store.read(issue), undefined)
  assert.equal(await store.isRevoked!(issue, digest), true)
  await assert.rejects(store.write(issue, digest))
  assert.deepEqual(storage.values, before)
})

test('scoped browser probes validate every storage format before ignoring approvals', async () => {
  const ignored = new Set(articles.map(article => article.id))
  for (const [key, raw] of [
    [keys[0], '{}'],
    [keys[0], JSON.stringify([[other, 'invalid-digest']])],
    [keys[0], JSON.stringify([[other, digest], [other, digest]])],
    [keys[1], '{invalid'],
    [keys[1], JSON.stringify([[other, digest], [other, digest]])],
    [keys[2], '{}'],
    [keys[2], JSON.stringify(['invalid-receipt'])],
  ]) {
    const storage = browserStorage()
    storage.values.set(keys[0], JSON.stringify([[other, digest]]))
    storage.values.set(key, raw)
    const before = new Map(storage.values)
    const desk = localDesk(storage)
    await assert.rejects(desk.approvals.isEmpty!(ignored), { message: 'Local publication storage is unavailable or invalid.' })
    storage.values.delete(key)
    await assert.rejects(desk.approvals.isEmpty!(ignored), { message: 'Local publication storage is unavailable or invalid.' })
    storage.values.set(key, raw)
    assert.deepEqual(storage.values, before)
  }
})

test('scoped browser probes reject storage exceptions without exposing private details', async () => {
  for (const key of keys) {
    const storage = browserStorage()
    storage.values.set(keys[0], JSON.stringify([[other, digest]]))
    const originalRead = storage.getItem
    storage.getItem = name => {
      if (name === key) throw new Error('PRIVATE_STORAGE_DETAIL')
      return originalRead(name)
    }
    const before = new Map(storage.values)
    await assert.rejects(localDesk(storage).approvals.isEmpty!(new Set([other])), {
      message: 'Local publication storage is unavailable or invalid.',
    })
    assert.deepEqual(storage.values, before)
  }
})
