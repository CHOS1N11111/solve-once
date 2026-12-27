import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedVersion, createAssistant, draftAction, receipt } from '../src/assist.ts'
import { tickets } from '../src/data.ts'
import { fingerprint } from '../src/registry.ts'
import { emptyWorkspace, resolveTicket } from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const source = tickets.find(ticket => ticket.id === '1047')!
const next = tickets.find(ticket => ticket.id === '1035')!
const runId = 'approval-lookup-fixture'

for (const outcome of ['current', 'removed', 'replaced', 'withdrawn'] as const) {
  test(`five ordered revisions read the issue approval once and recheck the ${outcome} winner`, async () => {
    const state = resolveTicket(emptyWorkspace(), source, 'Invite Orbit and reconnect the private channel.', true, { now })
    const original = approvedVersion(state.memories[0])
    const versions = Array.from({ length: 5 }, (_, index) => ({
      ...original, id: `revision-${index + 1}`, fix: `Reviewed revision ${index + 1}: invite Orbit, reconnect and test delivery.`,
    }))
    const records = versions.map(version => receipt(version, runId))
    const winner = versions[2]
    const digest = await fingerprint(records[2])
    const reads: string[] = []
    let searches = 0
    let generations = 0
    const assistant = createAssistant({
      connect: async () => ({
        async search() { searches++; return { memory: [...records], knowledge: [], conversations: [] } },
        async save() { assert.fail('Independent recall cannot write.') },
        async close() {},
      }),
      approvals: {
        async read(issue) {
          reads.push(issue)
          return reads.length === 2 && outcome === 'removed' ? undefined
            : reads.length === 2 && outcome === 'replaced' ? 'a'.repeat(64) : digest
        },
        async isRevoked(issue, candidate) {
          assert.equal(issue, winner.articleId)
          return outcome === 'withdrawn' && reads.length === 2 && candidate === digest
        },
        async write() { assert.fail('Independent recall cannot change approvals.') },
      },
      model: { async generate() { generations++; assert.fail('Independent recall cannot generate.') } },
      meko: false, runId, now: () => now,
    })
    try {
      const response = await assistant.run({ action: 'recall', ticket: draftAction(next).ticket })
      assert.equal(response.error, undefined)
      assert.deepEqual(reads, [winner.articleId, winner.articleId])
      assert.equal(searches, 1)
      assert.equal(generations, 0)
      assert.deepEqual(response.result?.action === 'draft' || response.result?.action === 'miss' ? response.result.counts : undefined,
        { memory: 5, knowledge: 0, conversations: 0 })
      if (outcome === 'current') {
        if (response.result?.action !== 'draft') assert.fail('Expected the approved middle revision.')
        assert.equal(response.result.source, 'verified')
        assert.equal(response.result.versionId, winner.id)
        assert.equal(response.result.fix, winner.fix)
        assert.equal(response.result.independent, true)
        assert.equal(response.result.generated, false)
      } else {
        if (response.result?.action !== 'miss') assert.fail('Expected a safe refusal after approval changed.')
        assert.equal(response.result.reason, 'unverified')
        assert.equal(Object.hasOwn(response.result, 'fix'), false)
        assert.equal(JSON.stringify(response).includes(winner.fix), false)
      }
    } finally { await assistant.close() }
  })
}
