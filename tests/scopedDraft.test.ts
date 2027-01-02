import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedVersion, createAssistant, draftAction, type Approved, type AssistResponse } from '../src/assist.ts'
import { localStore } from '../src/benchmark.ts'
import { articles, expected, tickets, type Ticket } from '../src/data.ts'
import { boardExample, lessonId, type Lesson } from '../src/learning.ts'
import { memoryApprovalStore } from '../src/registry.ts'
import { day, emptyWorkspace, resolveTicket } from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const slack = tickets.find(ticket => ticket.id === '1047')!
const exportTicket = tickets.find(ticket => ticket.id === '1048')!
const usage = { inputTokens: 80, outputTokens: 20, totalTokens: 100 }

function draft(response: AssistResponse) {
  assert.equal(response.error, undefined)
  if (response.result?.action !== 'draft') assert.fail('Expected a draft.')
  return response.result
}

function guideApproval(ticket: Ticket) {
  const article = articles.find(item => item.id === expected[ticket.id])!
  const state = resolveTicket(emptyWorkspace(), ticket, article.fix, true, { now })
  return approvedVersion(state.memories[0])
}

function harness() {
  const approvals = memoryApprovalStore()
  const index = localStore()
  const calls = { searches: 0, writes: 0, generations: 0 }
  const sessions: ReturnType<typeof createAssistant>[] = []
  const create = (options: { skipEmptySearch?: boolean } = {}) => {
    const session = createAssistant({
      approvals, ...options, meko: false, now: () => now,
      limits: { searches: 36, writes: 12, generations: 36 },
      async connect() {
        return {
          async search(agent, query) { calls.searches++; return index.search(agent, query) },
          async save(agent, text) { calls.writes++; return index.save(agent, text) },
          async close() {},
        }
      },
      model: {
        async generate(_instructions, input) {
          calls.generations++
          return { text: JSON.parse(input).approvedSteps as string, usage }
        },
      },
    })
    sessions.push(session)
    return session
  }
  return {
    approvals, calls, create,
    async close() {
      for (const session of sessions) await session.close()
      await index.close()
    },
  }
}

for (const skip of [true, false]) {
  test(`all 36 independent drafts ${skip ? 'skip 12 unrelated searches when opted in' : 'retain 36 searches by default'}`, async context => {
    const h = harness()
    context.after(() => h.close())
    const session = h.create(skip ? { skipEmptySearch: true } : {})
    const published = new Map<string, Approved>()
    let first = 0
    let skipped = 0
    let repeats = 0
    let crossAgent = 0
    for (const ticket of [...tickets].reverse()) {
      const issue = expected[ticket.id]
      const source = published.get(issue)
      const action = draftAction(ticket)
      assert.equal(Object.hasOwn(action, 'approved'), false)
      const result = draft(await session.run(action))
      assert.equal(result.fix, articles.find(article => article.id === issue)!.fix)
      if (!source) {
        first++
        if (published.size) assert.equal(await h.approvals.isEmpty!(), false)
        assert.equal(result.source, 'guide')
        assert.equal(result.generated, true)
        assert.equal(result.searchSkipped, skip ? 'empty' : undefined)
        if (result.searchSkipped) {
          skipped++
          assert.equal(result.searchMs, 0)
          assert.deepEqual(result.counts, { memory: 0, knowledge: 0, conversations: 0 })
        }
        const approved = guideApproval(ticket)
        const saved = await session.run({ action: 'publish', approved })
        assert.equal(saved.error, undefined)
        assert.equal(saved.result?.action, 'publish')
        published.set(issue, approved)
      } else {
        repeats++
        crossAgent += Number(source.agent !== ticket.agent)
        assert.equal(result.source, 'verified')
        assert.equal(result.independent, true)
        assert.equal(result.sourceId, source.sourceId)
        assert.equal(result.sourceAgent, source.agent)
        assert.equal(result.generated, false)
        assert.equal(result.searchSkipped, undefined)
      }
    }
    assert.deepEqual({ first, skipped, repeats, crossAgent }, { first: 12, skipped: skip ? 12 : 0, repeats: 24, crossAgent: 12 })
    const used = { searches: skip ? 24 : 36, writes: 12, generations: 12 }
    assert.deepEqual(session.status().used, used)
    assert.deepEqual(h.calls, used)
  })
}

for (const overlap of [false, true]) {
  test(`a valid ${overlap ? 'overlapping' : 'unrelated'} custom lesson prevents a scoped skip alongside an unrelated guide`, async context => {
    const h = harness()
    context.after(() => h.close())
    const writer = h.create()
    assert.equal((await writer.run({ action: 'publish', approved: guideApproval(slack) })).result?.action, 'publish')
    const lesson: Lesson = overlap
      ? { title: 'Specialist CSV export handling', conditions: ['csv', 'export'], exclusions: [] }
      : boardExample.lesson
    const approved: Approved = {
      id: 'fix-9001', sourceId: '9001', articleId: lessonId(lesson), agent: 'Theo', language: 'en',
      fix: overlap ? 'Use the specialist export procedure.' : boardExample.fix,
      reviewedAt: now, expiresAt: now + 30 * day, lesson,
    }
    const published = await writer.run({ action: 'publish', approved })
    assert.equal(published.error, undefined)
    assert.equal(published.result?.action, 'publish')
    const reader = h.create({ skipEmptySearch: true })
    const response = await reader.run(draftAction(exportTicket))
    assert.equal(response.error, undefined)
    if (overlap) {
      assert.equal(response.result?.action, 'miss')
      if (response.result?.action !== 'miss') assert.fail('Expected a conflict to require review.')
      assert.equal(response.result.reason, 'ambiguous')
    } else {
      assert.equal(draft(response).searchSkipped, undefined)
      assert.equal(draft(response).source, 'guide')
    }
    assert.deepEqual(reader.status().used, { searches: 1, writes: 0, generations: overlap ? 0 : 1 })
    assert.deepEqual(h.calls, { searches: 1, writes: 2, generations: overlap ? 0 : 1 })
  })
}

test('a new approval for a skipped guide invalidates restore even with an unrelated guide already published', async context => {
  const h = harness()
  context.after(() => h.close())
  const writer = h.create()
  assert.equal((await writer.run({ action: 'publish', approved: guideApproval(slack) })).result?.action, 'publish')
  assert.equal(await h.approvals.isEmpty!(), false)
  const reader = h.create({ skipEmptySearch: true })
  const action = draftAction(exportTicket)
  const original = draft(await reader.run(action))
  assert.equal(original.searchSkipped, 'empty')
  assert.deepEqual(draft(await reader.run({ ...action, action: 'restore' })), original)
  assert.deepEqual(h.calls, { searches: 0, writes: 1, generations: 1 })
  const approved = guideApproval(exportTicket)
  assert.equal((await writer.run({ action: 'publish', approved })).result?.action, 'publish')
  const restored = await reader.run({ ...action, action: 'restore' })
  assert.equal(restored.result, undefined)
  assert.match(restored.error ?? '', /no current check/i)
  assert.deepEqual(h.calls, { searches: 0, writes: 2, generations: 1 })
  const current = draft(await reader.run(action))
  assert.equal(current.source, 'verified')
  assert.equal(current.sourceId, exportTicket.id)
  assert.equal(current.generated, false)
  assert.equal(current.searchSkipped, undefined)
  assert.deepEqual(h.calls, { searches: 1, writes: 2, generations: 1 })
})

test('a new conflicting expert invalidates verified restore without searching, including when another expert already exists', async context => {
  for (const existingExpert of [false, true]) {
    const h = harness()
    context.after(() => h.close())
    const writer = h.create()
    const publishLesson = async (sourceId: string, lesson: Lesson) => {
      const approved: Approved = {
        id: 'fix-' + sourceId, sourceId, articleId: lessonId(lesson), agent: 'Theo', language: 'en',
        fix: 'Follow the reviewed specialist procedure.', reviewedAt: now, expiresAt: now + 30 * day, lesson,
      }
      assert.equal((await writer.run({ action: 'publish', approved })).result?.action, 'publish')
    }
    assert.equal((await writer.run({ action: 'publish', approved: guideApproval(slack) })).result?.action, 'publish')
    if (existingExpert) await publishLesson('9001', boardExample.lesson)
    const reader = h.create({ skipEmptySearch: true })
    const action = draftAction(slack)
    assert.equal(draft(await reader.run(action)).source, 'verified')
    await publishLesson('9002', { title: 'Private channel delivery', conditions: ['channel', 'private'], exclusions: [] })
    const restored = await reader.run({ ...action, action: 'restore' })
    assert.equal(restored.result, undefined)
    assert.match(restored.error ?? '', /no current check/i)
    assert.equal(h.calls.searches, 1)
    const checked = await reader.run(action)
    assert.equal(checked.error, undefined)
    if (checked.result?.action !== 'miss') assert.fail('Expected the new expert conflict to require review.')
    assert.equal(checked.result.reason, 'ambiguous')
    assert.deepEqual(h.calls, { searches: 2, writes: existingExpert ? 3 : 2, generations: 0 })
  }
})

test('publishing an unrelated built-in guide preserves a verified cached draft', async context => {
  const h = harness()
  context.after(() => h.close())
  const writer = h.create()
  assert.equal((await writer.run({ action: 'publish', approved: guideApproval(slack) })).result?.action, 'publish')
  const reader = h.create({ skipEmptySearch: true })
  const action = draftAction(slack)
  const original = draft(await reader.run(action))
  assert.equal(original.source, 'verified')
  assert.equal((await writer.run({ action: 'publish', approved: guideApproval(exportTicket) })).result?.action, 'publish')
  assert.deepEqual(draft(await reader.run({ ...action, action: 'restore' })), original)
  assert.deepEqual(h.calls, { searches: 1, writes: 2, generations: 0 })
})

test('an expert approval added during generation discards a searched draft and leaves nothing to restore', async context => {
  const approvals = memoryApprovalStore()
  const index = localStore()
  const session = createAssistant({
    approvals, meko: false, now: () => now, connect: async () => index,
    model: { async generate(_instructions, input) {
      await approvals.write('lesson:test', 'a'.repeat(64))
      return { text: JSON.parse(input).approvedSteps as string, usage }
    } },
  })
  context.after(() => session.close())
  const action = draftAction(slack)
  const response = await session.run(action)
  assert.equal(response.result, undefined)
  assert.match(response.error ?? '', /published fixes changed/i)
  assert.deepEqual(session.status().used, { searches: 1, writes: 0, generations: 1 })
  const restored = await session.run({ ...action, action: 'restore' })
  assert.equal(restored.result, undefined)
  assert.match(restored.error ?? '', /no current check/i)
  assert.deepEqual(session.status().used, { searches: 1, writes: 0, generations: 1 })
})
