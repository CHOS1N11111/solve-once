import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileApprovalStore } from '../tools/approvalStore.ts';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const firstDigest = hash('Synthetic approved content');
const nextDigest = hash('Synthetic corrected content');
const datapack = 'sample-private-datapack';
const issue = 'sample-private-issue';

async function temporaryDirectory(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'solve-once-approval-test-'));
  t.after(async () => {
    const absolute = resolve(directory);
    const parent = resolve(tmpdir()) + sep;
    assert.ok(absolute.startsWith(parent));
    assert.ok(absolute.slice(parent.length).startsWith('solve-once-approval-test-'));
    await rm(absolute, { recursive: true, force: true });
  });
  return directory;
}

test('approvals persist across independent store instances and missing entries are unauthorized', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  assert.equal(await store.read(issue), undefined);
  await store.write(issue, firstDigest);
  assert.equal(await store.read(issue), firstDigest);
  const restored = fileApprovalStore(directory, datapack);
  assert.equal(await restored.read(issue), firstDigest);
  await restored.write(issue, nextDigest);
  assert.equal(await store.read(issue), nextDigest);
  assert.deepEqual((await readdir(join(directory, hash(datapack)))).sort(), [hash(issue), hash(issue) + '.revoked'].sort());
});

test('datapack and issue identities are isolated through hashes rather than path segments', async t => {
  const directory = await temporaryDirectory(t);
  const first = fileApprovalStore(directory, datapack);
  const other = fileApprovalStore(directory, 'another-private-datapack');
  const unusualIssue = '../../private-issue/path';
  await first.write(issue, firstDigest);
  await first.write(unusualIssue, nextDigest);
  assert.equal(await other.read(issue), undefined);
  assert.equal(await first.read('different-issue'), undefined);
  await other.write(issue, nextDigest);
  assert.equal(await first.read(issue), firstDigest);
  assert.equal(await first.read(unusualIssue), nextDigest);
  assert.equal(await other.read(issue), nextDigest);
  assert.deepEqual((await readdir(join(directory, hash(datapack)))).sort(), [hash(issue), hash(unusualIssue)].sort());
});

test('revocation atomically removes only its approval and is idempotent across reloads', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  await store.write('other-issue', nextDigest);
  await store.write(issue, undefined);
  assert.equal(await fileApprovalStore(directory, datapack).read(issue), undefined);
  assert.equal(await store.read('other-issue'), nextDigest);
  await store.write(issue, undefined);
  await store.write(issue, nextDigest);
  assert.equal(await store.read(issue), nextDigest);
  const absent = fileApprovalStore(join(directory, 'not-created'), datapack);
  await absent.write(issue, undefined);
  assert.equal(await absent.read(issue), undefined);
});

test('stored paths and content contain only hashed identities and valid digests', async t => {
  const directory = await temporaryDirectory(t);
  await fileApprovalStore(directory, datapack).write(issue, firstDigest);
  const scopes = await readdir(directory);
  assert.deepEqual(scopes, [hash(datapack)]);
  const names = await readdir(join(directory, scopes[0]));
  assert.deepEqual(names, [hash(issue)]);
  const content = await readFile(join(directory, scopes[0], names[0]), 'utf8');
  assert.equal(content, firstDigest);
  assert.match(content, /^[a-f0-9]{64}$/);
  const stored = [...scopes, ...names, content].join('\n');
  for (const privateValue of [datapack, issue, 'Synthetic approved content']) assert.equal(stored.includes(privateValue), false);
  if (process.platform !== 'win32') {
    assert.equal((await lstat(directory)).mode & 0o077, 0);
    assert.equal((await lstat(join(directory, scopes[0]))).mode & 0o077, 0);
    assert.equal((await lstat(join(directory, scopes[0], names[0]))).mode & 0o077, 0);
  }
});

test('invalid digests are rejected without altering an existing valid approval or leaking values', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  for (const digest of ['', 'A'.repeat(64), 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), firstDigest + '\n', 'private-raw-content']) {
    await assert.rejects(store.write(issue, digest), error => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'Approval storage is unavailable or invalid.');
      assert.equal(error.message.includes(directory), false);
      assert.equal(error.message.includes(datapack), false);
      assert.equal(error.message.includes(issue), false);
      assert.equal(error.message.includes('private-raw-content'), false);
      return true;
    });
    assert.equal(await store.read(issue), firstDigest);
  }
});

test('damaged stored content is rejected rather than silently treated as an absent approval', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  const path = join(directory, hash(datapack), hash(issue));
  for (const invalid of ['', 'private-content', 'A'.repeat(64), 'g'.repeat(64), firstDigest + '\n']) {
    await writeFile(path, invalid, { mode: 0o600 });
    await assert.rejects(store.read(issue), { message: 'Approval storage is unavailable or invalid.' });
  }
});

test('filesystem failures are sanitized and failed replacements leave no temporary files', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  const scope = join(directory, hash(datapack));
  const obstructedIssue = 'private-obstructed-issue';
  await mkdir(join(scope, hash(obstructedIssue)));
  await assert.rejects(store.write(obstructedIssue, nextDigest), { message: 'Approval storage is unavailable or invalid.' });
  await assert.rejects(store.read(obstructedIssue), { message: 'Approval storage is unavailable or invalid.' });
  assert.ok((await readdir(scope)).every(name => /^[a-f0-9]{64}$/.test(name)));
  assert.equal(await store.read(issue), firstDigest);
  const blockedRoot = join(directory, 'private-blocked-root');
  await writeFile(blockedRoot, 'not a directory');
  await assert.rejects(fileApprovalStore(blockedRoot, datapack).write(issue, firstDigest), { message: 'Approval storage is unavailable or invalid.' });
});

test('unsafe POSIX permissions fail closed on reads', { skip: process.platform === 'win32' }, async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  const path = join(directory, hash(datapack), hash(issue));
  await chmod(path, 0o644);
  await assert.rejects(store.read(issue), { message: 'Approval storage is unavailable or invalid.' });
});

test('invalid store identities are rejected with fixed configuration errors', async t => {
  const directory = await temporaryDirectory(t);
  assert.throws(() => fileApprovalStore('', datapack), { message: 'Approval storage is unavailable or invalid.' });
  assert.throws(() => fileApprovalStore(directory, ' '), { message: 'Approval storage is unavailable or invalid.' });
  const store = fileApprovalStore(directory, datapack);
  await assert.rejects(store.read(''), { message: 'Approval storage is unavailable or invalid.' });
  await assert.rejects(store.write(' ', firstDigest), { message: 'Approval storage is unavailable or invalid.' });
});

test('preflight creates a usable scope and leaves existing approvals and unrelated temporary files unchanged', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.preflight();
  const scope = join(directory, hash(datapack));
  assert.deepEqual(await readdir(scope), []);
  await store.write(issue, firstDigest);
  await store.write('other-issue', nextDigest);
  const stale = join(scope, '.preflight-existing.tmp');
  await writeFile(stale, 'Synthetic interrupted probe', { mode: 0o600 });
  const names = (await readdir(scope)).sort();
  const snapshots = await Promise.all(names.map(async name => ({ name, content: await readFile(join(scope, name)), stat: await lstat(join(scope, name)) })));
  await fileApprovalStore(directory, datapack).preflight();
  assert.deepEqual((await readdir(scope)).sort(), names);
  for (const snapshot of snapshots) {
    assert.deepEqual(await readFile(join(scope, snapshot.name)), snapshot.content);
    const current = await lstat(join(scope, snapshot.name));
    assert.equal(current.ino, snapshot.stat.ino);
    assert.equal(current.mtimeMs, snapshot.stat.mtimeMs);
  }
  assert.equal(await store.read(issue), firstDigest);
});

test('preflight rejects damaged approvals and non-directory storage without modifying them', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  const scope = join(directory, hash(datapack));
  const target = join(scope, hash(issue));
  await writeFile(target, 'invalid-private-content', { mode: 0o600 });
  await assert.rejects(store.preflight(), { message: 'Approval storage is unavailable or invalid.' });
  assert.equal(await readFile(target, 'utf8'), 'invalid-private-content');
  assert.deepEqual(await readdir(scope), [hash(issue)]);
  const blocked = join(directory, 'private-blocked-store');
  await writeFile(blocked, 'not a directory');
  await assert.rejects(fileApprovalStore(blocked, datapack).preflight(), { message: 'Approval storage is unavailable or invalid.' });
  assert.equal(await readFile(blocked, 'utf8'), 'not a directory');
  const blockedScope = fileApprovalStore(directory, 'blocked-scope');
  await writeFile(join(directory, hash('blocked-scope')), 'not a directory');
  await assert.rejects(blockedScope.preflight(), { message: 'Approval storage is unavailable or invalid.' });
});

test('preflight refuses unsafe existing directory permissions instead of changing them', { skip: process.platform === 'win32' }, async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.preflight();
  for (const path of [directory, join(directory, hash(datapack))]) {
    await chmod(path, 0o755);
    try {
      await assert.rejects(store.preflight(), { message: 'Approval storage is unavailable or invalid.' });
      assert.equal((await lstat(path)).mode & 0o777, 0o755);
    } finally { await chmod(path, 0o700); }
  }
});

for (const stage of ['open', 'write', 'sync', 'rename', 'cleanup'] as const) {
  test(`preflight sanitizes ${stage} failures and cleans only its newly created probe files`, async t => {
    const directory = await temporaryDirectory(t);
    const store = fileApprovalStore(directory, datapack);
    await store.write(issue, firstDigest);
    const scope = join(directory, hash(datapack));
    const restore: (() => void)[] = [];
    let failures = 0;
    if (stage === 'open' || stage === 'write' || stage === 'sync') {
      const original = fs.open;
      const replacement = t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
        const probe = String(args[0]).includes('.preflight-');
        if (probe && stage === 'open') { failures++; throw new Error('private-open-details'); }
        const handle = await original(...args);
        if (probe && stage === 'write') t.mock.method(handle, 'writeFile', async () => { failures++; throw new Error('private-write-details'); });
        if (probe && stage === 'sync') t.mock.method(handle, 'sync', async () => { failures++; throw new Error('private-sync-details'); });
        return handle;
      });
      restore.push(() => replacement.mock.restore());
    } else if (stage === 'rename') {
      const replacement = t.mock.method(fs, 'rename', async () => { failures++; throw new Error('private-rename-details'); });
      restore.push(() => replacement.mock.restore());
    } else {
      const original = fs.unlink;
      const replacement = t.mock.method(fs, 'unlink', async (...args: Parameters<typeof fs.unlink>) => {
        if (String(args[0]).endsWith('.probe') && failures === 0) { failures++; throw new Error('private-unlink-details'); }
        return original(...args);
      });
      restore.push(() => replacement.mock.restore());
    }
    syncBuiltinESMExports();
    try {
      await assert.rejects(store.preflight(), { message: 'Approval storage is unavailable or invalid.' });
    } finally {
      restore.reverse().forEach(reset => reset());
      syncBuiltinESMExports();
    }
    assert.equal(failures, 1);
    assert.deepEqual(await readdir(scope), [hash(issue)]);
    assert.equal(await store.read(issue), firstDigest);
    await store.preflight();
  });
}

test('a preflight destination collision never overwrites or removes the existing destination', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  const original = fs.open;
  let collision = '';
  const replacement = t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
    if (String(args[0]).endsWith('.probe')) {
      collision = String(args[0]);
      await writeFile(collision, nextDigest, { flag: 'wx', mode: 0o600 });
      throw Object.assign(new Error('private-collision-details'), { code: 'EEXIST' });
    }
    return original(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.preflight(), { message: 'Approval storage is unavailable or invalid.' });
  } finally { replacement.mock.restore(); syncBuiltinESMExports(); }
  assert.ok(collision);
  assert.equal(await readFile(collision, 'utf8'), nextDigest);
  assert.equal(await store.read(issue), firstDigest);
  assert.equal((await readdir(join(directory, hash(datapack)))).length, 2);
});

test('conditional withdrawal removes matching approvals and preserves newer or unrelated approvals', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  const other = fileApprovalStore(directory, 'other-datapack');
  await store.write(issue, firstDigest);
  await store.write('other-issue', nextDigest);
  await other.write(issue, firstDigest);
  await store.withdraw(issue, nextDigest);
  assert.equal(await store.read(issue), firstDigest);
  await store.withdraw(issue, firstDigest);
  assert.equal(await store.read(issue), undefined);
  await store.withdraw(issue, firstDigest);
  assert.equal(await store.read('other-issue'), nextDigest);
  assert.equal(await other.read(issue), firstDigest);
  await assert.rejects(store.withdraw(issue, 'private-invalid-digest'), { message: 'Approval storage is unavailable or invalid.' });
});

test('writes and conditional withdrawal serialize across instances without blocking another issue', async t => {
  const directory = await temporaryDirectory(t);
  const first = fileApprovalStore(directory, datapack);
  const second = fileApprovalStore(resolve(directory, '.'), datapack);
  await first.write(issue, firstDigest);
  const target = join(directory, hash(datapack), hash(issue));
  let entered!: () => void;
  let release!: () => void;
  const reachedUnlink = new Promise<void>(resolve => { entered = resolve; });
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const original = fs.unlink;
  const replacement = t.mock.method(fs, 'unlink', async (...args: Parameters<typeof fs.unlink>) => {
    if (String(args[0]) === target) { entered(); await barrier; }
    return original(...args);
  });
  syncBuiltinESMExports();
  const withdrawing = first.withdraw(issue, firstDigest);
  let writing: Promise<void> | undefined;
  let wrote = false;
  try {
    await reachedUnlink;
    writing = second.write(issue, nextDigest).then(() => { wrote = true; });
    await second.write('unrelated-issue', nextDigest);
    assert.equal(await first.read('unrelated-issue'), nextDigest);
    assert.equal(wrote, false, 'The same issue must stay queued while the comparison and removal are in progress.');
  } finally {
    release();
    await withdrawing;
    await writing;
    replacement.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(await first.read(issue), nextDigest);
  await first.withdraw(issue, firstDigest);
  assert.equal(await second.read(issue), nextDigest);
});

test('a queued stale withdrawal cannot remove a preceding new write and failed operations do not poison queues', async t => {
  const directory = await temporaryDirectory(t);
  const first = fileApprovalStore(directory, datapack);
  const second = fileApprovalStore(directory, datapack);
  await first.write(issue, firstDigest);
  await Promise.all([first.write(issue, nextDigest), second.withdraw(issue, firstDigest)]);
  assert.equal(await first.read(issue), nextDigest);
  const blockedIssue = 'blocked-queued-issue';
  const blockedPath = join(directory, hash(datapack), hash(blockedIssue));
  await mkdir(blockedPath);
  const failed = await Promise.allSettled([first.write(blockedIssue, firstDigest), second.withdraw(blockedIssue, firstDigest)]);
  assert.ok(failed.every(result => result.status === 'rejected'));
  await rmdir(blockedPath);
  await second.write(blockedIssue, nextDigest);
  assert.equal(await first.read(blockedIssue), nextDigest);
});

test('withdrawal history persists independently of approvals and blocks stale writes across store instances', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  await store.write(issue, nextDigest);
  const restored = fileApprovalStore(directory, datapack);
  assert.equal(await restored.isRevoked(issue, firstDigest), true);
  await assert.rejects(restored.write(issue, firstDigest));
  assert.equal(await store.read(issue), nextDigest);
  await store.withdraw(issue, firstDigest);
  assert.equal(await restored.read(issue), nextDigest);
  await restored.withdraw(issue, nextDigest);
  await assert.rejects(fileApprovalStore(directory, datapack).write(issue, nextDigest));
  assert.equal(await store.read(issue), undefined);
  assert.equal(await fileApprovalStore(directory, 'other-datapack').isRevoked(issue, nextDigest), false);
  await store.write('other-issue', nextDigest);
  assert.equal(await store.read('other-issue'), nextDigest);
  const scope = join(directory, hash(datapack));
  const content = await readFile(join(scope, hash(issue) + '.revoked'), 'utf8');
  assert.deepEqual(content.split('\n'), [firstDigest, nextDigest]);
  await writeFile(join(scope, hash(issue)), firstDigest, { mode: 0o600 });
  assert.equal(await fileApprovalStore(directory, datapack).read(issue), undefined);
  await restored.preflight();
});

test('malformed withdrawal history fails closed without modifying approvals', async t => {
  const directory = await temporaryDirectory(t);
  const store = fileApprovalStore(directory, datapack);
  await store.write(issue, firstDigest);
  const path = join(directory, hash(datapack), hash(issue) + '.revoked');
  for (const content of ['', 'private-invalid-content', firstDigest + '\n', firstDigest + '\n' + firstDigest]) {
    await writeFile(path, content, { mode: 0o600 });
    await assert.rejects(store.read(issue));
    await assert.rejects(store.write(issue, nextDigest));
    await assert.rejects(store.isRevoked(issue, firstDigest));
    await assert.rejects(store.preflight());
    assert.equal(await readFile(join(directory, hash(datapack), hash(issue)), 'utf8'), firstDigest);
  }
});
