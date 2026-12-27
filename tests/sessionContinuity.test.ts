import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import test from 'node:test'
import { approvedVersion, createAssistant, receipt } from '../src/assist.ts'
import { tickets } from '../src/data.ts'
import { boardExample } from '../src/learning.ts'
import { fingerprint } from '../src/registry.ts'
import { emptyWorkspace, resolveTicket } from '../src/workspace.ts'
import { fileApprovalStore } from '../tools/approvalStore.ts'
import { createMekoStore, type ContextStore, type MekoTrace, type ToolClient } from '../tools/meko.ts'

type Session = {
  assistant: ReturnType<typeof createAssistant>
  store: ContextStore
  calls: Parameters<ToolClient['callTool']>[0][]
  events: MekoTrace[]
  listings: () => number
  closes: () => number
}

test('fresh MCP sessions recover an approved expert version from disk and honor datapack isolation and withdrawal', async context => {
  context.mock.method(globalThis, 'fetch', async () => { assert.fail('Network access is forbidden.') })
  const directory = await mkdtemp(join(tmpdir(), 'solve-once-continuity-test-'))
  const now = Date.UTC(2030, 0, 1)
  const datapack = 'offline-continuity-pack'
  const records = new Map<string, string[]>()
  const conversations = new Map<string, { datapack_id: string; agent_id: string }>()
  let conversationNumber = 0
  const sessions: Session[] = []
  context.after(async () => {
    for (const entry of sessions) { await entry.assistant.close(); await entry.store.close() }
    const absolute = resolve(directory)
    const parent = resolve(tmpdir()) + sep
    assert.ok(absolute.startsWith(parent))
    assert.ok(absolute.slice(parent.length).startsWith('solve-once-continuity-test-'))
    await rm(absolute, { recursive: true, force: true })
  })
  async function session(pack = datapack): Promise<Session> {
    const calls: Parameters<ToolClient['callTool']>[0][] = []
    const events: MekoTrace[] = []
    let listings = 0
    let closes = 0
    const client: ToolClient = {
      async listTools() {
        listings++
        return { tools: ['conversation_create', 'context_search', 'memory_add'].map(name => ({
          name, inputSchema: { type: 'object', properties: {
            datapack_id: { type: 'string' }, agent_id: { type: 'string' }, conversation_id: { type: 'string' },
            query: { type: 'string' }, text: { type: 'string' }, limit: { type: 'integer' },
          }, required: name === 'conversation_create' ? [] : ['conversation_id'] },
        })) }
      },
      async callTool(call) {
        assert.equal(closes, 0)
        calls.push(call)
        const scope = { datapack_id: String(call.arguments.datapack_id), agent_id: String(call.arguments.agent_id) }
        if (call.name === 'conversation_create') {
          const id = String(++conversationNumber).padStart(32, '0')
          conversations.set(id, scope)
          return { structuredContent: { id, ...scope } }
        }
        assert.deepEqual(conversations.get(String(call.arguments.conversation_id)), scope)
        if (call.name === 'memory_add') {
          const text = String(call.arguments.text)
          records.set(scope.datapack_id, [...(records.get(scope.datapack_id) ?? []), text])
          return { structuredContent: { results: [{ id: 'offline-memory', memory: text, event: 'ADD' }] } }
        }
        assert.equal(call.name, 'context_search')
        return { structuredContent: { memory: records.get(scope.datapack_id) ?? [], knowledge_base: [], conversation: [] } }
      },
      async close() { closes++ },
    }
    const store = await createMekoStore(client, pack, { onTrace: event => { events.push(event) } })
    const assistant = createAssistant({ connect: async () => store, approvals: fileApprovalStore(directory, pack), meko: true, now: () => now })
    const entry = { assistant, store, calls, events, listings: () => listings, closes: () => closes }
    sessions.push(entry)
    return entry
  }
  const source = { ...tickets[0], id: '9101', agent: 'Theo' as const, subject: boardExample.subject, message: boardExample.message }
  const state = resolveTicket(emptyWorkspace(), source, boardExample.fix, true, { now, lesson: boardExample.lesson })
  const memory = state.memories[0]
  const approved = approvedVersion(memory)
  const record = receipt(approved)
  const digest = await fingerprint(record)
  const author = await session()
  const publication = await author.assistant.run({ action: 'publish', approved })
  assert.equal(publication.error, undefined)
  assert.equal(publication.result?.action, 'publish')
  await author.assistant.close()
  assert.equal(author.closes(), 1)
  assert.deepEqual(records.get(datapack), [record])

  const question = { id: '9102', agent: 'Iris' as const, subject: 'Another board issue', message: boardExample.repeat }
  const recall = { action: 'recall' as const, ticket: question }
  const reader = await session()
  assert.equal(await fileApprovalStore(directory, datapack).read(memory.articleId), digest)
  const recovered = await reader.assistant.run(recall)
  assert.equal(recovered.error, undefined)
  assert.equal(recovered.result?.action, 'draft')
  if (recovered.result?.action !== 'draft') assert.fail('The fresh session must recover the reviewed version.')
  assert.equal(recovered.result.source, 'verified')
  assert.equal(recovered.result.independent, true)
  assert.equal(recovered.result.sourceId, source.id)
  assert.equal(recovered.result.sourceAgent, 'Theo')
  assert.equal(recovered.result.versionId, memory.id)
  assert.equal(recovered.result.fix, boardExample.fix)
  assert.equal(recovered.result.generated, false)
  assert.deepEqual(recovered.connection.used, { searches: 1, writes: 0, generations: 0 })
  await reader.assistant.close()

  const otherPack = 'offline-isolated-pack'
  assert.equal(await fileApprovalStore(directory, otherPack).read(memory.articleId), undefined)
  const isolated = await session(otherPack)
  const absent = await isolated.assistant.run(recall)
  assert.equal(absent.error, undefined)
  assert.equal(absent.result?.action, 'miss')
  if (absent.result?.action !== 'miss') assert.fail('Another datapack must not reuse the publication.')
  assert.equal(absent.result.reason, 'missing')
  assert.equal(absent.result.counts.memory, 0)
  await isolated.assistant.close()

  await fileApprovalStore(directory, datapack).withdraw(memory.articleId, digest)
  assert.equal(await fileApprovalStore(directory, datapack).isRevoked(memory.articleId, digest), true)
  const afterWithdrawal = await session()
  const withdrawn = await afterWithdrawal.assistant.run(recall)
  assert.equal(withdrawn.error, undefined)
  assert.equal(withdrawn.result?.action, 'miss')
  if (withdrawn.result?.action !== 'miss') assert.fail('A persisted withdrawal must reject the returned receipt.')
  assert.equal(withdrawn.result.reason, 'unverified')
  assert.equal(withdrawn.result.counts.memory, 1)
  assert.deepEqual(records.get(datapack), [record])
  assert.deepEqual(withdrawn.connection.used, { searches: 1, writes: 0, generations: 0 })

  assert.equal(conversations.size, 4)
  for (const [index, entry] of sessions.entries()) {
    const actor = index === 0 ? 'Theo' : 'Iris'
    const operation = index === 0 ? 'memory_add' : 'context_search'
    assert.equal(entry.listings(), 1)
    assert.deepEqual(entry.events.map(event => [event.operation, event.actor, event.sequence, event.outcome]),
      [['conversation_create', actor, 1, 'ok'], [operation, actor, 2, 'ok']])
    assert.deepEqual(entry.calls.map(call => call.name), ['conversation_create', operation])
    for (const event of entry.events) {
      assert.deepEqual(Object.keys(event).sort(),
        ['operation', 'actor', 'sequence', 'outcome', 'elapsedMs', ...(event.counts ? ['counts'] : [])].sort())
      assert.ok(Number.isFinite(event.elapsedMs) && event.elapsedMs >= 0)
      if (event.operation === 'context_search') assert.deepEqual(event.counts,
        { memory: index === 2 ? 0 : 1, knowledge: 0, conversations: 0 })
      else assert.equal(event.counts, undefined)
    }
    const trace = JSON.stringify(entry.events)
    for (const value of [record, digest, directory, datapack, otherPack, question.message, ...conversations.keys()]) {
      assert.equal(trace.includes(value), false)
    }
    await entry.assistant.close()
    await entry.store.close()
    assert.equal(entry.closes(), 1)
  }
})
