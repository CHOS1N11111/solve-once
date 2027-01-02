import { articles } from './data.ts'

// Track current and withdrawn versions by fingerprint only.
// Without the published text, the registry cannot supply a reply.
export type ApprovalStore = {
  preflight?(): Promise<void>
  isEmpty?(ignored?: ReadonlySet<string>): Promise<boolean>
  specialistVersion?(): Promise<string>
  withdraw?(issue: string, digest: string): Promise<void>
  isRevoked?(issue: string, digest: string): Promise<boolean>
  read(issue: string): Promise<string | undefined>
  write(issue: string, digest: string | undefined): Promise<void>
}

const guides = new Set(articles.map(article => article.id))

export function ignoredGuide(issue: string, ignored?: ReadonlySet<string>) {
  return ignored?.has(issue) === true && guides.has(issue)
}

// A specialist rule can overlap any guide. A change to its approval can
// invalidate a cached answer even when that answer's own digest is unchanged.
export function specialistVersion(current: ReadonlyMap<string, string>) {
  const entries = [...current].filter(([issue]) => !guides.has(issue))
  return fingerprint(JSON.stringify(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))
}

export function memoryApprovalStore(): ApprovalStore {
  const current = new Map<string, string>()
  const revoked = new Map<string, Set<string>>()
  const revoke = (issue: string, digest: string) => {
    const values = revoked.get(issue) ?? new Set<string>()
    values.add(digest)
    revoked.set(issue, values)
  }
  return {
    async isEmpty(ignored) {
      return [...current.keys()].every(issue => ignoredGuide(issue, ignored))
    },
    specialistVersion: () => specialistVersion(current),
    async read(issue) { return current.get(issue) },
    async isRevoked(issue, digest) { return revoked.get(issue)?.has(digest) ?? false },
    async withdraw(issue, digest) {
      revoke(issue, digest)
      if (current.get(issue) === digest) current.delete(issue)
    },
    async write(issue, digest) {
      if (digest !== undefined && revoked.get(issue)?.has(digest)) throw new Error('This review was withdrawn.')
      const previous = current.get(issue)
      if (previous && previous !== digest) revoke(issue, previous)
      if (digest === undefined) current.delete(issue)
      else current.set(issue, digest)
    },
  }
}

export async function fingerprint(record: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(record))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
