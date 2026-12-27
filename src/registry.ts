// Track current and withdrawn versions by fingerprint only.
// Without the published text, the registry cannot supply a reply.
export type ApprovalStore = {
  preflight?(): Promise<void>
  isEmpty?(): Promise<boolean>
  withdraw?(issue: string, digest: string): Promise<void>
  isRevoked?(issue: string, digest: string): Promise<boolean>
  read(issue: string): Promise<string | undefined>
  write(issue: string, digest: string | undefined): Promise<void>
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
    async isEmpty() { return current.size === 0 },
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
