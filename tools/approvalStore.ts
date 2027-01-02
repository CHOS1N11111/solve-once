import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { articles } from '../src/data.ts';
import type { ApprovalStore } from '../src/registry.ts';

const validDigest = /^[a-f0-9]{64}$/;
const hash = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const guideHashes = new Set(articles.map(article => hash(article.id)));
const unavailable = () => new Error('Approval storage is unavailable or invalid.');
const missing = (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT';
const queues = new Map<string, Promise<void>>();

// All instances in this process share the same per-file queue. Other issues
// remain independent while a comparison and removal are in progress.
async function serial<T>(path: string, operation: () => Promise<T>): Promise<T> {
  const key = process.platform === 'win32' ? path.toLowerCase() : path;
  const previous = queues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  queues.set(key, current);
  await previous;
  try { return await operation(); }
  finally {
    release();
    if (queues.get(key) === current) queues.delete(key);
  }
}

type FileApprovalStore = ApprovalStore & {
  preflight(): Promise<void>;
  isEmpty(ignored?: ReadonlySet<string>): Promise<boolean>;
  specialistVersion(): Promise<string>;
  withdraw(issue: string, digest: string): Promise<void>;
  isRevoked(issue: string, digest: string): Promise<boolean>;
};

export function fileApprovalStore(directory: string, datapackId: string): FileApprovalStore {
  if (typeof directory !== 'string' || !directory.trim() || typeof datapackId !== 'string' || !datapackId.trim()) throw unavailable();
  let root: string;
  let scope: string;
  try { root = resolve(directory); scope = join(root, hash(datapackId)); }
  catch { throw unavailable(); }

  function privateMode(mode: number) {
    // Windows uses the directory's inherited ACL. POSIX modes are enforced directly.
    if (process.platform !== 'win32' && (mode & 0o077) !== 0) throw unavailable();
  }
  async function directoryReady(create: boolean): Promise<boolean> {
    for (const path of [root, scope]) {
      let info;
      try { info = await lstat(path); }
      catch (error) {
        if (!missing(error)) throw error;
        if (!create) return false;
        await mkdir(path, { recursive: true, mode: 0o700 });
        info = await lstat(path);
      }
      if (info.isSymbolicLink() || !info.isDirectory()) throw unavailable();
      privateMode(info.mode);
    }
    return true;
  }
  function pathFor(issue: string): string {
    if (typeof issue !== 'string' || !issue.trim()) throw unavailable();
    return join(scope, hash(issue));
  }
  async function readContent(target: string, maximum: number): Promise<string | undefined> {
    let info;
    try { info = await lstat(target); }
    catch (error) { if (missing(error)) return undefined; throw error; }
    if (info.isSymbolicLink() || !info.isFile() || info.size < 1 || info.size > maximum) throw unavailable();
    privateMode(info.mode);
    const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const opened = await file.stat();
      if (!opened.isFile() || opened.size !== info.size || opened.dev !== info.dev || opened.ino !== info.ino) throw unavailable();
      return await file.readFile({ encoding: 'utf8' });
    } finally { await file.close(); }
  }
  async function readDigest(target: string): Promise<string | undefined> {
    const digest = await readContent(target, 64);
    if (digest !== undefined && !validDigest.test(digest)) throw unavailable();
    return digest;
  }
  async function revokedDigests(target: string): Promise<Set<string>> {
    const content = await readContent(target + '.revoked', 2048 * 65);
    if (content === undefined) return new Set();
    const digests = content.split('\n');
    if (digests.length > 2048 || digests.some(value => !validDigest.test(value)) || new Set(digests).size !== digests.length) throw unavailable();
    return new Set(digests);
  }
  async function remove(target: string) {
    try { await unlink(target); }
    catch (error) { if (!missing(error)) throw error; }
  }
  async function replace(target: string, content: string) {
    const temporary = target + '.' + randomUUID() + '.tmp';
    let created = false;
    try {
      const file = await open(temporary, 'wx', 0o600);
      created = true;
      try {
        await file.writeFile(content, { encoding: 'utf8' });
        await file.sync();
      } finally { await file.close(); }
      await rename(temporary, target);
    } finally {
      if (created) await remove(temporary);
    }
  }
  async function revoke(target: string, digest: string) {
    const digests = await revokedDigests(target);
    if (digests.has(digest)) return;
    digests.add(digest);
    if (digests.size > 2048) throw unavailable();
    await replace(target + '.revoked', [...digests].join('\n'));
  }
  return {
    async specialistVersion() {
      try {
        const current: string[] = [];
        if (!await directoryReady(false)) return hash('');
        for (const name of (await readdir(scope)).sort()) {
          if (/^[a-f0-9]{64}\.revoked$/.test(name)) continue;
          if (!validDigest.test(name)) throw unavailable();
          if (guideHashes.has(name)) continue;
          const target = join(scope, name);
          const digest = await serial(target, async () => {
            const value = await readDigest(target);
            const revoked = await revokedDigests(target);
            if (value === undefined) throw unavailable();
            return revoked.has(value) ? undefined : value;
          });
          if (digest !== undefined) current.push(name + ':' + digest);
        }
        return hash(current.join('\n'));
      } catch { throw unavailable(); }
    },
    async isEmpty(ignored?: ReadonlySet<string>) {
      try {
        const ignoredPaths = new Set(articles.filter(article => ignored?.has(article.id)).map(article => pathFor(article.id)));
        if (!await directoryReady(false)) return true;
        for (const name of await readdir(scope)) {
          const approval = validDigest.test(name);
          if (!approval && !/^[a-f0-9]{64}\.revoked$/.test(name)) return false;
          const target = join(scope, approval ? name : name.slice(0, -8));
          const empty = await serial(target, async () => {
            const digest = await readDigest(target);
            const revoked = await revokedDigests(target);
            // A listed digest that vanished during inspection remains uncertain.
            // Historical revocations alone do not authorize an answer.
            if ((approval && digest === undefined) || (!approval && revoked.size === 0)) return false;
            // Only a valid, current approval for an explicitly unrelated issue
            // can be excluded. Revoked digest remnants remain uncertain.
            if (digest !== undefined && ignoredPaths.has(target) && !revoked.has(digest)) return true;
            return !approval && digest === undefined && revoked.size > 0;
          });
          if (!empty) return false;
        }
        return true;
      } catch { throw unavailable(); }
    },
    async read(issue) {
      try {
        const target = pathFor(issue);
        return await serial(target, async () => {
          if (!await directoryReady(false)) return undefined;
          const digest = await readDigest(target);
          const revoked = await revokedDigests(target);
          return digest && !revoked.has(digest) ? digest : undefined;
        });
      } catch { throw unavailable(); }
    },
    async isRevoked(issue, digest) {
      try {
        const target = pathFor(issue);
        if (typeof digest !== 'string' || !validDigest.test(digest)) throw unavailable();
        return await serial(target, async () => await directoryReady(false) && (await revokedDigests(target)).has(digest));
      } catch { throw unavailable(); }
    },
    async write(issue, digest) {
      try {
        const target = pathFor(issue);
        if (digest !== undefined && (typeof digest !== 'string' || !validDigest.test(digest))) throw unavailable();
        await serial(target, async () => {
          if (digest === undefined) {
            if (await directoryReady(false)) {
              const previous = await readDigest(target);
              if (previous) await revoke(target, previous);
              await remove(target);
            }
            return;
          }
          await directoryReady(true);
          if ((await revokedDigests(target)).has(digest)) throw unavailable();
          const previous = await readDigest(target);
          if (previous && previous !== digest) await revoke(target, previous);
          await replace(target, digest);
        });
      } catch { throw unavailable(); }
    },
    async withdraw(issue, digest) {
      try {
        const target = pathFor(issue);
        if (typeof digest !== 'string' || !validDigest.test(digest)) throw unavailable();
        await serial(target, async () => {
          await directoryReady(true);
          const current = await readDigest(target);
          await revoke(target, digest);
          if (current === digest) await remove(target);
        });
      } catch { throw unavailable(); }
    },
    async preflight() {
      const owned = new Set<string>();
      try {
        await directoryReady(true);
        // Existing approvals are inspected read-only. Unknown temporary names
        // from interrupted runs are neither authorization nor cleanup targets.
        for (const name of await readdir(scope)) {
          if (validDigest.test(name)) {
            const target = join(scope, name);
            await serial(target, () => readDigest(target));
          } else if (/^[a-f0-9]{64}\.revoked$/.test(name)) {
            const target = join(scope, name.slice(0, -8));
            await serial(target, () => revokedDigests(target));
          }
        }
        const source = join(scope, '.preflight-' + randomUUID() + '.tmp');
        const target = join(scope, '.preflight-' + randomUUID() + '.probe');
        const file = await open(source, 'wx', 0o600);
        owned.add(source);
        try {
          await file.writeFile(hash(randomUUID()), { encoding: 'utf8' });
          await file.sync();
        } finally { await file.close(); }
        // Reserve the destination too, so rename only replaces our own file.
        const destination = await open(target, 'wx', 0o600);
        owned.add(target);
        await destination.close();
        await rename(source, target);
        if (!await readDigest(target)) throw unavailable();
        await remove(target);
        owned.delete(target);
        owned.delete(source);
      } catch { throw unavailable(); }
      finally {
        let cleanupFailed = false;
        for (const path of owned) {
          try { await remove(path); } catch { cleanupFailed = true; }
        }
        if (cleanupFailed) throw unavailable();
      }
    },
  };
}
