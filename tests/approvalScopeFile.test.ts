import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { chmod, lstat, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import { articles } from '../src/data.ts';
import { fileApprovalStore } from '../tools/approvalStore.ts';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const datapack = 'approval-scope-fixture';
const [unrelated, other, relevant] = articles.map(article => article.id);
const digest = hash('Synthetic current procedure');
const replacement = hash('Synthetic revised procedure');
const unavailable = { message: 'Approval storage is unavailable or invalid.' };

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'solve-once-approval-scope-'));
  t.after(async () => {
    const absolute = resolve(directory);
    const parent = resolve(tmpdir()) + sep;
    assert.ok(absolute.startsWith(parent));
    assert.ok(absolute.slice(parent.length).startsWith('solve-once-approval-scope-'));
    await rm(absolute, { recursive: true, force: true });
  });
  const scope = join(directory, hash(datapack));
  return { directory, scope, store: fileApprovalStore(directory, datapack), target: join(scope, hash(unrelated)) };
}

test('scoped emptiness preserves missing storage and the default nonempty contract', async t => {
  const { directory, store } = await fixture(t);
  const ignored = new Set([unrelated]);
  assert.equal(await store.isEmpty(ignored), true);
  assert.deepEqual(await readdir(directory), []);
  const absent = join(directory, 'absent');
  assert.equal(await fileApprovalStore(absent, datapack).isEmpty(ignored), true);
  await assert.rejects(lstat(absent), { code: 'ENOENT' });
  await store.write(unrelated, digest);
  assert.equal(await store.isEmpty(), false);
  assert.equal(await store.isEmpty(new Set()), false);
  assert.equal(await store.isEmpty(ignored), true);
});

test('multiple unrelated current approvals and their valid history are inspected without changes', async t => {
  const { directory, scope, store } = await fixture(t);
  await store.write(unrelated, digest);
  await store.write(unrelated, replacement);
  await store.write(other, digest);
  const names = (await readdir(scope)).sort();
  const before = await Promise.all(names.map(async name => ({ name, text: await readFile(join(scope, name), 'utf8'), info: await lstat(join(scope, name)) })));
  assert.equal(await fileApprovalStore(directory, datapack).isEmpty(new Set([unrelated, other])), true);
  for (const { name, text, info } of before) {
    assert.equal(await readFile(join(scope, name), 'utf8'), text);
    const after = await lstat(join(scope, name));
    assert.equal(after.ino, info.ino);
    assert.equal(after.mtimeMs, info.mtimeMs);
  }
  assert.deepEqual((await readdir(scope)).sort(), names);
  assert.equal(await store.isEmpty(), false);
});

test('a related built-in approval prevents the shortcut until it is withdrawn', async t => {
  const { store } = await fixture(t);
  await store.write(unrelated, digest);
  await store.write(relevant, replacement);
  const ignored = new Set([unrelated, other]);
  assert.equal(await store.isEmpty(ignored), false);
  await store.withdraw(relevant, replacement);
  assert.equal(await store.isEmpty(ignored), true);
  assert.equal(await store.isRevoked(relevant, replacement), true);
});

for (const issue of ['lesson:new-expert-rule', 'unclassified-valid-issue']) {
  test(`an unknown approval cannot be ignored even if requested: ${issue}`, async t => {
    const { store } = await fixture(t);
    await store.write(unrelated, digest);
    await store.write(issue, replacement);
    assert.equal(await store.isEmpty(new Set([unrelated, issue])), false);
    assert.equal(await store.read(issue), replacement);
  });
}

test('revocation history alone is empty but a revoked current-file remnant is uncertain', async t => {
  const { store, target } = await fixture(t);
  const ignored = new Set([unrelated]);
  await store.write(unrelated, digest);
  await store.withdraw(unrelated, digest);
  assert.equal(await store.isEmpty(ignored), true);
  assert.equal(await store.isEmpty(), true);
  await writeFile(target, digest, { mode: 0o600 });
  assert.equal(await store.read(unrelated), undefined);
  assert.equal(await store.isEmpty(ignored), false);
  assert.equal(await readFile(target, 'utf8'), digest);
});

test('interrupted unknown files prevent scoped emptiness without being removed', async t => {
  const { store, scope } = await fixture(t);
  await store.write(unrelated, digest);
  const stale = join(scope, '.interrupted.tmp');
  await writeFile(stale, 'Synthetic interrupted operation', { mode: 0o600 });
  assert.equal(await store.isEmpty(new Set([unrelated])), false);
  assert.equal(await readFile(stale, 'utf8'), 'Synthetic interrupted operation');
});

test('ignored approvals still reject malformed digests and revocation histories', async t => {
  const { store, target } = await fixture(t);
  const ignored = new Set([unrelated]);
  await store.write(unrelated, digest);
  for (const content of ['', 'invalid', digest + '\n']) {
    await writeFile(target, content, { mode: 0o600 });
    await assert.rejects(store.isEmpty(ignored), unavailable);
  }
  await writeFile(target, digest, { mode: 0o600 });
  for (const content of ['', 'invalid', replacement + '\n', replacement + '\n' + replacement]) {
    await writeFile(target + '.revoked', content, { mode: 0o600 });
    await assert.rejects(store.isEmpty(ignored), unavailable);
    assert.equal(await readFile(target, 'utf8'), digest);
  }
});

test('ignored entries disappearing after enumeration remain uncertain', async t => {
  const { store, target } = await fixture(t);
  await store.write(unrelated, digest);
  await store.write(unrelated, replacement);
  for (const vanished of [target, target + '.revoked']) {
    const original = fs.lstat;
    const mock = t.mock.method(fs, 'lstat', async (...args: Parameters<typeof fs.lstat>) => {
      if (String(args[0]) === vanished) throw Object.assign(new Error('Synthetic missing entry'), { code: 'ENOENT' });
      return original(...args);
    });
    syncBuiltinESMExports();
    try { assert.equal(await store.isEmpty(new Set([unrelated])), false); }
    finally { mock.mock.restore(); syncBuiltinESMExports(); }
  }
});

test('scoped probes retain sanitized listing and read failures', async t => {
  const { store } = await fixture(t);
  await store.write(unrelated, digest);
  for (const method of ['lstat', 'readdir', 'open'] as const) {
    const mock = t.mock.method(fs, method, async () => { throw new Error('Synthetic private failure'); });
    syncBuiltinESMExports();
    try { await assert.rejects(store.isEmpty(new Set([unrelated])), unavailable); }
    finally { mock.mock.restore(); syncBuiltinESMExports(); }
  }
});

test('scoped probes reject symbolic root, scope, approval and history metadata', async t => {
  const { directory, scope, store, target } = await fixture(t);
  await store.write(unrelated, digest);
  await store.write(unrelated, replacement);
  for (const linked of [directory, scope, target, target + '.revoked']) {
    const original = fs.lstat;
    const mock = t.mock.method(fs, 'lstat', async (...args: Parameters<typeof fs.lstat>) => {
      const info = await original(...args);
      return String(args[0]) === linked ? Object.assign(info, { isSymbolicLink: () => true }) : info;
    });
    syncBuiltinESMExports();
    try { await assert.rejects(store.isEmpty(new Set([unrelated])), unavailable); }
    finally { mock.mock.restore(); syncBuiltinESMExports(); }
  }
});

test('scoped probes preserve POSIX permission checks', { skip: process.platform === 'win32' }, async t => {
  const { directory, scope, store, target } = await fixture(t);
  await store.write(unrelated, digest);
  await store.write(unrelated, replacement);
  for (const path of [directory, scope, target, target + '.revoked']) {
    const mode = (await lstat(path)).mode & 0o777;
    await chmod(path, mode | 0o044);
    try { await assert.rejects(store.isEmpty(new Set([unrelated])), unavailable); }
    finally { await chmod(path, mode); }
  }
});

test('specialist versions follow additions, replacements and withdrawals across reopened stores', async t => {
  const { directory, scope, store } = await fixture(t);
  const restored = () => fileApprovalStore(directory, datapack);
  const empty = await store.specialistVersion();
  assert.deepEqual(await readdir(directory), []);
  await store.write('lesson:specialist-a', digest);
  const first = await restored().specialistVersion();
  assert.notEqual(first, empty);
  await store.write('lesson:specialist-a', replacement);
  const revised = await restored().specialistVersion();
  assert.notEqual(revised, first);
  await store.write('unclassified-specialist', digest);
  const both = await restored().specialistVersion();
  assert.notEqual(both, revised);
  const names = (await readdir(scope)).sort();
  const original = fs.readdir;
  const mock = t.mock.method(fs, 'readdir', async (...args: Parameters<typeof fs.readdir>) => {
    const entries = await original(...args);
    return String(args[0]) === scope ? entries.reverse() : entries;
  });
  syncBuiltinESMExports();
  try { assert.equal(await restored().specialistVersion(), both); }
  finally { mock.mock.restore(); syncBuiltinESMExports(); }
  assert.deepEqual((await readdir(scope)).sort(), names);
  await store.withdraw('lesson:specialist-a', replacement);
  assert.notEqual(await restored().specialistVersion(), both);
  await store.withdraw('unclassified-specialist', digest);
  assert.equal(await restored().specialistVersion(), empty);
});

test('specialist versions skip built-in reads and omit historical or revoked approvals', async t => {
  const { store, target, scope } = await fixture(t);
  const empty = await store.specialistVersion();
  await store.write(unrelated, digest);
  await store.write(unrelated, replacement);
  await store.write('lesson:current-specialist', digest);
  const active = await store.specialistVersion();
  const original = fs.open;
  const opened: string[] = [];
  const mock = t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
    opened.push(String(args[0]));
    assert.ok(!String(args[0]).startsWith(target), 'Built-in approvals and their history must not be opened.');
    return original(...args);
  });
  syncBuiltinESMExports();
  try { assert.equal(await store.specialistVersion(), active); }
  finally { mock.mock.restore(); syncBuiltinESMExports(); }
  assert.ok(opened.length > 0);
  await store.withdraw('lesson:historical-specialist', replacement);
  assert.equal(await store.specialistVersion(), active);
  await store.withdraw('lesson:current-specialist', digest);
  assert.equal(await store.specialistVersion(), empty);
  await writeFile(join(scope, hash('lesson:current-specialist')), digest, { mode: 0o600 });
  assert.equal(await store.specialistVersion(), empty, 'A digest in its revocation history cannot authorize a specialist.');
});

test('specialist versions reject damaged, missing and linked current entries with fixed errors', async t => {
  const { store, scope } = await fixture(t);
  const issue = 'lesson:checked-specialist';
  await store.write(issue, digest);
  const target = join(scope, hash(issue));
  await writeFile(target, 'invalid', { mode: 0o600 });
  await assert.rejects(store.specialistVersion(), unavailable);
  await writeFile(target, digest, { mode: 0o600 });
  await writeFile(target + '.revoked', 'invalid', { mode: 0o600 });
  await assert.rejects(store.specialistVersion(), unavailable);
  await rm(target + '.revoked');
  for (const failure of ['missing', 'linked', 'unreadable'] as const) {
    const original = fs.lstat;
    const mock = t.mock.method(fs, 'lstat', async (...args: Parameters<typeof fs.lstat>) => {
      if (String(args[0]) !== target) return original(...args);
      if (failure === 'missing') throw Object.assign(new Error('Synthetic private failure'), { code: 'ENOENT' });
      if (failure === 'unreadable') throw Object.assign(new Error('Synthetic private failure'), { code: 'EACCES' });
      return Object.assign(await original(...args), { isSymbolicLink: () => true });
    });
    syncBuiltinESMExports();
    try { await assert.rejects(store.specialistVersion(), unavailable); }
    finally { mock.mock.restore(); syncBuiltinESMExports(); }
  }
  const stale = join(scope, '.interrupted.tmp');
  await writeFile(stale, 'Synthetic interrupted operation', { mode: 0o600 });
  await assert.rejects(store.specialistVersion(), unavailable);
  assert.equal(await readFile(stale, 'utf8'), 'Synthetic interrupted operation');
});
