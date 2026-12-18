// Keep only a fingerprint of the currently authorized version per issue.
// Without the published text, the registry cannot supply a reply.
export type ApprovalStore = {
  preflight?(): Promise<void>
  withdraw?(issue: string, digest: string): Promise<void>
  read(issue: string): Promise<string | undefined>
  write(issue: string, digest: string | undefined): Promise<void>
}

export function memoryApprovalStore(): ApprovalStore {
  const current = new Map<string, string>()
  return {
    async read(issue) { return current.get(issue) },
    async withdraw(issue, digest) {
      if (current.get(issue) === digest) current.delete(issue)
    },
    async write(issue, digest) {
      if (digest === undefined) current.delete(issue)
      else current.set(issue, digest)
    },
  }
}

export async function fingerprint(record: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(record))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
