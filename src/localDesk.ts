import type { ContextStore } from '../tools/meko.ts'
import { receipt, validAction, type Approved } from './assist.ts'
import { localCandidates } from './benchmark.ts'
import { fingerprint, ignoredGuide, specialistVersion, type ApprovalStore } from './registry.ts'

type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const publicationsKey = 'solve-once:publications:v1'
const approvalsKey = 'solve-once:approvals:v1'
const revocationsKey = 'solve-once:revocations:v1'
const byteLimit = 256 * 1024
const entryLimit = 128
const encoder = new TextEncoder()
const unavailable = () => new Error('Local publication storage is unavailable or invalid.')

function issueName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(value)
}

function recordIssue(text: unknown): string {
  if (typeof text !== 'string' || text.length > 16_000) throw unavailable()
  let value
  try { value = JSON.parse(text) } catch { throw unavailable() }
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.format !== 'solve-once/v1' || !issueName(value.issue) ||
      (value.runId !== undefined && (typeof value.runId !== 'string' || !value.runId.trim() || value.runId.length > 256))) throw unavailable()
  const approved: Approved = {
    id: value.id, sourceId: value.sourceId, articleId: value.issue, agent: value.sourceAgent,
    language: value.language, fix: value.fix, reviewedAt: value.reviewedAt, expiresAt: value.expiresAt,
    ...(value.lesson !== undefined ? { lesson: value.lesson } : {}),
    ...(value.translations !== undefined ? { translations: value.translations } : {}),
  }
  // Expired records remain searchable history. Validate at their review time;
  // the assistant still checks current expiry and authorization before reuse.
  if (!validAction({ action: 'publish', approved }, value.reviewedAt) || receipt(approved, value.runId) !== text) throw unavailable()
  return value.issue
}

export function localDesk(storage?: StoragePort): {
  connect: () => Promise<ContextStore>; approvals: ApprovalStore;
  reset: () => void; publications: () => Promise<Set<string>>;
} {
  const memory = new Map<string, string>()
  let blocked = false
  function read(key: string): unknown {
    if (blocked) throw unavailable()
    try {
      const raw = storage ? storage.getItem(key) : memory.get(key) ?? null
      if (raw === null) return []
      if (raw.length > byteLimit || encoder.encode(raw).length > byteLimit) throw unavailable()
      return JSON.parse(raw)
    } catch { blocked = true; throw unavailable() }
  }
  function write(key: string, value: unknown) {
    if (blocked) throw unavailable()
    try {
      const raw = JSON.stringify(value)
      if (encoder.encode(raw).length > byteLimit) throw unavailable()
      if (storage) storage.setItem(key, raw)
      else memory.set(key, raw)
    } catch { blocked = true; throw unavailable() }
  }
  function records(): string[] {
    try {
      const values = read(publicationsKey)
      if (!Array.isArray(values) || values.length > entryLimit || new Set(values).size !== values.length) throw unavailable()
      for (const value of values) recordIssue(value)
      return values
    } catch { blocked = true; throw unavailable() }
  }
  function registry(): Map<string, string> {
    try {
      const values = read(approvalsKey)
      if (!Array.isArray(values) || values.length > entryLimit) throw unavailable()
      const entries = new Map<string, string>()
      for (const entry of values) {
        if (!Array.isArray(entry) || entry.length !== 2 || !issueName(entry[0]) ||
            typeof entry[1] !== 'string' || !/^[a-f0-9]{64}$/.test(entry[1]) || entries.has(entry[0])) throw unavailable()
        entries.set(entry[0], entry[1])
      }
      return entries
    } catch { blocked = true; throw unavailable() }
  }
  function revocations(): Map<string, Set<string>> {
    try {
      const values = read(revocationsKey)
      if (!Array.isArray(values) || values.length > 2048) throw unavailable()
      const entries = new Map<string, Set<string>>()
      for (const entry of values) {
        if (!Array.isArray(entry) || entry.length !== 2 || !issueName(entry[0]) ||
            typeof entry[1] !== 'string' || !/^[a-f0-9]{64}$/.test(entry[1])) throw unavailable()
        const digests = entries.get(entry[0]) ?? new Set<string>()
        if (digests.has(entry[1])) throw unavailable()
        digests.add(entry[1])
        entries.set(entry[0], digests)
      }
      return entries
    } catch { blocked = true; throw unavailable() }
  }
  function revoke(issue: string, digest: string) {
    const values = revocations()
    const digests = values.get(issue) ?? new Set<string>()
    digests.add(digest)
    values.set(issue, digests)
    const entries = [...values].flatMap(([name, items]) => [...items].map(item => [name, item]))
    if (entries.length > 2048) throw unavailable()
    write(revocationsKey, entries)
  }
  function activeApprovals() {
    const current = registry()
    const revoked = revocations()
    for (const [issue, digest] of current) {
      if (revoked.get(issue)?.has(digest)) current.delete(issue)
    }
    return current
  }
  const approvals: ApprovalStore = {
    async isEmpty(ignored) {
      const current = activeApprovals()
      records()
      return [...current.keys()].every(issue => ignoredGuide(issue, ignored))
    },
    async specialistVersion() { return specialistVersion(activeApprovals()) },
    async read(issue) {
      if (!issueName(issue)) throw unavailable()
      const digest = registry().get(issue)
      return digest && !revocations().get(issue)?.has(digest) ? digest : undefined
    },
    async isRevoked(issue, digest) {
      if (!issueName(issue) || !/^[a-f0-9]{64}$/.test(digest)) throw unavailable()
      return revocations().get(issue)?.has(digest) ?? false
    },
    async withdraw(issue, digest) {
      if (!issueName(issue) || !/^[a-f0-9]{64}$/.test(digest)) throw unavailable()
      const current = registry()
      revoke(issue, digest)
      if (current.get(issue) === digest) current.delete(issue)
      write(approvalsKey, [...current])
    },
    async write(issue, digest) {
      if (!issueName(issue) || (digest !== undefined && (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)))) throw unavailable()
      const current = registry()
      if (digest !== undefined && revocations().get(issue)?.has(digest)) throw unavailable()
      const previous = current.get(issue)
      if (previous && previous !== digest) revoke(issue, previous)
      if (digest === undefined) current.delete(issue)
      else current.set(issue, digest)
      if (current.size > entryLimit) throw unavailable()
      write(approvalsKey, [...current])
    },
  }
  return {
    approvals,
    async connect() {
      records()
      registry()
      revocations()
      let closed = false
      const ensureOpen = () => { if (closed || blocked) throw unavailable() }
      return {
        async search(_agent, query) {
          ensureOpen()
          if (typeof query !== 'string' || !query.trim() || query.length > 5000) throw unavailable()
          return { memory: localCandidates(records(), query), knowledge: [], conversations: [] }
        },
        async save(_agent, text) {
          ensureOpen()
          recordIssue(text)
          const current = records()
          if (current.includes(text)) return
          if (current.length >= entryLimit) throw unavailable()
          write(publicationsKey, [...current, text])
        },
        async close() { closed = true },
      }
    },
    async publications() {
      const current = records()
      const checked = await Promise.all(current.map(async text => ({ text, issue: recordIssue(text), digest: await fingerprint(text) })))
      // Consult one current snapshot after hashing. A withdrawal during hashing
      // must not leave a formerly authorized record in the returned set.
      const authorized = registry()
      const revoked = revocations()
      return new Set(checked.filter(record => authorized.get(record.issue) === record.digest && !revoked.get(record.issue)?.has(record.digest)).map(record => record.text))
    },
    reset() {
      try {
        if (storage) {
          storage.removeItem(publicationsKey)
          storage.removeItem(approvalsKey)
          storage.removeItem(revocationsKey)
        } else { memory.delete(publicationsKey); memory.delete(approvalsKey); memory.delete(revocationsKey) }
        blocked = false
      } catch { blocked = true; throw unavailable() }
    },
  }
}
