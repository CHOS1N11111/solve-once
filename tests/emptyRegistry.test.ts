import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import test, { type TestContext } from 'node:test'
import { receipt } from '../src/assist.ts'
import { articles } from '../src/data.ts'
import { localDesk } from '../src/localDesk.ts'
import { fingerprint, memoryApprovalStore, type ApprovalStore } from '../src/registry.ts'
import { day } from '../src/workspace.ts'
import { fileApprovalStore } from '../tools/approvalStore.ts'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const digest = hash('Synthetic approved steps')
const replacement = hash('Synthetic replacement steps')
const datapack = 'empty-registry-test'
const issue = articles[0].id
const keys = ['solve-once:approvals:v1', 'solve-once:revocations:v1', 'solve-once:publications:v1']
const now = Date.UTC(2030, 0, 1)
const record = receipt({ id: 'fix-6001', sourceId: '6001', articleId: issue, agent: 'Theo', language: 'en', fix: articles[0].fix, reviewedAt: now, expiresAt: now + day })

function browserStorage() {
  const values = new Map<string, string>()
  const reads: string[] = []
  return {
    values, reads,
    getItem(key: string) { reads.push(key); return values.get(key) ?? null },
    setItem(key: string, value: string) { values.set(key, value) },
    removeItem(key: string) { values.delete(key) },
  }
}

async function temporaryDirectory(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'solve-once-empty-registry-'))
  t.after(async () => {
    const absolute = resolve(directory)
    const parent = resolve(tmpdir()) + sep
    assert.ok(absolute.startsWith(parent) && absolute.slice(parent.length).startsWith('solve-once-empty-registry-'))
    await rm(absolute, { recursive: true, force: true })
  })
  return directory
}

test('optional probes preserve legacy stores and memory stores isolate active approvals from withdrawal history', async () => {
  const legacy: ApprovalStore = { async read() { return undefined }, async write() {} }
  assert.equal(legacy.isEmpty, undefined)
  const first = memoryApprovalStore()
  const other = memoryApprovalStore()
  assert.equal(await first.isEmpty!(), true)
  await first.write(issue, digest)
  assert.equal(await first.isEmpty!(), false)
  assert.equal(await other.isEmpty!(), true)
  await first.write(issue, replacement)
  await first.withdraw!(issue, digest)
  assert.equal(await first.isEmpty!(), false)
  assert.equal(await first.read(issue), replacement)
  await first.withdraw!(issue, replacement)
  assert.equal(await first.isEmpty!(), true)
  assert.equal(await first.isRevoked!(issue, replacement), true)
  await assert.rejects(first.write(issue, replacement))
  await first.write('other-issue', digest)
  assert.equal(await first.isEmpty!(), false)
  await first.write('other-issue', undefined)
  assert.equal(await first.isEmpty!(), true)
})

test('browser probes only validate existing storage and share withdrawal state across reopened desks', async () => {
  const storage = browserStorage()
  storage.values.set('solve-once:workspace:v1', 'Unrelated synthetic workspace')
  const first = localDesk(storage)
  const before = new Map(storage.values)
  assert.equal(await first.approvals.isEmpty!(), true)
  assert.deepEqual(storage.values, before)
  assert.deepEqual(storage.reads, keys)
  const connection = await first.connect()
  await connection.save('Theo', record)
  assert.equal(await first.approvals.isEmpty!(), true, 'Searchable history alone is not approval.')
  const approved = await fingerprint(record)
  await first.approvals.write(issue, approved)
  const reopened = localDesk(storage)
  assert.equal(await reopened.approvals.isEmpty!(), false)
  assert.equal(await localDesk(browserStorage()).approvals.isEmpty!(), true)
  assert.equal(await localDesk().approvals.isEmpty!(), true)
  await reopened.approvals.withdraw!(issue, digest)
  assert.equal(await first.approvals.isEmpty!(), false, 'Withdrawing another digest preserves the active one.')
  await reopened.approvals.withdraw!(issue, approved)
  const snapshot = new Map(storage.values)
  assert.equal(await localDesk(storage).approvals.isEmpty!(), true)
  assert.deepEqual(storage.values, snapshot)
  assert.equal((await connection.search('Iris', 'CSV export stuck')).memory.length, 1)
  await connection.close()
})

test('browser probes validate all three stores, reject corruption and never infer empty from a read failure', async () => {
  for (const [key, raw] of [
    [keys[0], '{}'], [keys[0], JSON.stringify([[issue, 'bad-digest']])],
    [keys[1], '{invalid'], [keys[1], JSON.stringify([[issue, digest], [issue, digest]])],
    [keys[2], '{}'], [keys[2], JSON.stringify(['invalid-receipt'])],
  ]) {
    const storage = browserStorage()
    storage.values.set(key, raw)
    const snapshot = new Map(storage.values)
    await assert.rejects(localDesk(storage).approvals.isEmpty!(), { message: 'Local publication storage is unavailable or invalid.' })
    assert.deepEqual(storage.values, snapshot)
  }
  for (const key of keys) {
    const storage = browserStorage()
    storage.getItem = name => { if (name === key) throw new Error('Synthetic private read details'); return null }
    await assert.rejects(localDesk(storage).approvals.isEmpty!(), { message: 'Local publication storage is unavailable or invalid.' })
    assert.equal(storage.values.size, 0)
  }
  const stale = browserStorage()
  stale.values.set(keys[0], JSON.stringify([[issue, digest]]))
  assert.equal(await localDesk(stale).approvals.isEmpty!(), false, 'A dangling approval remains conservatively nonempty.')
  stale.values.set(keys[1], JSON.stringify([[issue, digest]]))
  assert.equal(await localDesk(stale).approvals.isEmpty!(), true)
})

test('file probes create no root or scope and isolate datapacks across reopening and withdrawals', async t => {
  const directory = await temporaryDirectory(t)
  const absentRoot = join(directory, 'absent-root')
  assert.equal(await fileApprovalStore(absentRoot, datapack).isEmpty(), true)
  await assert.rejects(lstat(absentRoot), { code: 'ENOENT' })
  const first = fileApprovalStore(directory, datapack)
  assert.equal(await first.isEmpty(), true)
  assert.deepEqual(await readdir(directory), [])
  await first.write(issue, digest)
  const scope = join(directory, hash(datapack))
  const names = await readdir(scope)
  const content = await readFile(join(scope, hash(issue)), 'utf8')
  const stat = await lstat(join(scope, hash(issue)))
  assert.equal(await fileApprovalStore(directory, datapack).isEmpty(), false)
  assert.equal(await fileApprovalStore(directory, 'other-datapack').isEmpty(), true)
  assert.deepEqual(await readdir(scope), names)
  assert.equal(await readFile(join(scope, hash(issue)), 'utf8'), content)
  assert.equal((await lstat(join(scope, hash(issue)))).mtimeMs, stat.mtimeMs)
  await first.write('second-issue', replacement)
  await first.withdraw(issue, digest)
  assert.equal(await first.isEmpty(), false)
  await fileApprovalStore(directory, datapack).write('second-issue', undefined)
  assert.equal(await fileApprovalStore(directory, datapack).isEmpty(), true)
  assert.equal(await first.isRevoked(issue, digest), true)
  await assert.rejects(first.write(issue, digest))
  await writeFile(join(scope, hash(issue)), digest, { mode: 0o600 })
  assert.equal(await first.read(issue), undefined)
  assert.equal(await first.isEmpty(), false, 'A stale digest file may conservatively prevent the shortcut.')
})

test('unknown files, dangling entries, invalid content and non-directory scopes never count as empty', async t => {
  const directory = await temporaryDirectory(t)
  const scope = join(directory, hash(datapack))
  await mkdir(scope, { mode: 0o700 })
  const store = fileApprovalStore(directory, datapack)
  assert.equal(await store.isEmpty(), true)
  const unknown = join(scope, '.interrupted.tmp')
  await writeFile(unknown, 'Synthetic interrupted write', { mode: 0o600 })
  assert.equal(await store.isEmpty(), false)
  assert.equal(await readFile(unknown, 'utf8'), 'Synthetic interrupted write')
  await rm(unknown)
  const path = join(scope, hash(issue))
  for (const value of ['', 'malformed', digest + '\n']) {
    await writeFile(path, value, { mode: 0o600 })
    await assert.rejects(store.isEmpty(), { message: 'Approval storage is unavailable or invalid.' })
    assert.equal(await readFile(path, 'utf8'), value)
  }
  await rm(path)
  await writeFile(path + '.revoked', digest + '\n', { mode: 0o600 })
  await assert.rejects(store.isEmpty(), { message: 'Approval storage is unavailable or invalid.' })
  await rm(path + '.revoked')
  await mkdir(path, { mode: 0o700 })
  await assert.rejects(store.isEmpty(), { message: 'Approval storage is unavailable or invalid.' })
  const blockedRoot = join(directory, 'blocked-root')
  await writeFile(blockedRoot, 'Not a directory')
  await assert.rejects(fileApprovalStore(blockedRoot, datapack).isEmpty(), { message: 'Approval storage is unavailable or invalid.' })
})

test('file read and listing errors stay sanitized instead of enabling the empty shortcut', async t => {
  const directory = await temporaryDirectory(t)
  const store = fileApprovalStore(directory, datapack)
  await store.write(issue, digest)
  for (const method of ['lstat', 'readdir', 'open'] as const) {
    const replacement = t.mock.method(fs, method, async () => { throw new Error('Synthetic private filesystem details') })
    syncBuiltinESMExports()
    try { await assert.rejects(store.isEmpty(), { message: 'Approval storage is unavailable or invalid.' }) }
    finally { replacement.mock.restore(); syncBuiltinESMExports() }
    assert.equal(await store.isEmpty(), false)
  }
  const original = fs.lstat
  const target = join(directory, hash(datapack), hash(issue))
  const vanished = t.mock.method(fs, 'lstat', async (...args: Parameters<typeof fs.lstat>) => {
    if (String(args[0]) === target) throw Object.assign(new Error('Synthetic disappearing entry'), { code: 'ENOENT' })
    return original(...args)
  })
  syncBuiltinESMExports()
  try { assert.equal(await store.isEmpty(), false, 'An entry disappearing after enumeration cannot prove an empty scope.') }
  finally { vanished.mock.restore(); syncBuiltinESMExports() }
})

test('file probes reject symbolic root, scope and digest metadata without following those paths', async t => {
  const directory = await temporaryDirectory(t)
  const store = fileApprovalStore(directory, datapack)
  await store.write(issue, digest)
  const scope = join(directory, hash(datapack))
  for (const linked of [directory, scope, join(scope, hash(issue))]) {
    const original = fs.lstat
    const probe = t.mock.method(fs, 'lstat', async (...args: Parameters<typeof fs.lstat>) => {
      const info = await original(...args)
      return String(args[0]) === linked ? Object.assign(info, { isSymbolicLink: () => true }) : info
    })
    syncBuiltinESMExports()
    try { await assert.rejects(store.isEmpty(), { message: 'Approval storage is unavailable or invalid.' }) }
    finally { probe.mock.restore(); syncBuiltinESMExports() }
  }
  assert.deepEqual(await readdir(scope), [hash(issue)])
  assert.equal(await readFile(join(scope, hash(issue)), 'utf8'), digest)
})

test('file probes preserve POSIX permission checks without repairing unsafe paths', { skip: process.platform === 'win32' }, async t => {
  const directory = await temporaryDirectory(t)
  const store = fileApprovalStore(directory, datapack)
  await store.write(issue, digest)
  for (const path of [directory, join(directory, hash(datapack)), join(directory, hash(datapack), hash(issue))]) {
    const original = (await lstat(path)).mode & 0o777
    await chmod(path, original | 0o044)
    try {
      await assert.rejects(store.isEmpty(), { message: 'Approval storage is unavailable or invalid.' })
      assert.equal((await lstat(path)).mode & 0o777, original | 0o044)
    } finally { await chmod(path, original) }
  }
})
