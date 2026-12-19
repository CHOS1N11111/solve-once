import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  approvedVersion, createAssistant, draftAction, receipt, validAction, withdrawals,
  type Approved, type AssistResponse, type DraftResult,
} from '../src/assist.ts'
import { localStore } from '../src/benchmark.ts'
import { articles, tickets, type Ticket } from '../src/data.ts'
import { boardExample } from '../src/learning.ts'
import { fingerprint, memoryApprovalStore } from '../src/registry.ts'
import { inboxStats } from '../src/reports.ts'
import {
  approveTranslation, emptyWorkspace, markIncorrect, resolveTicket, type Memory,
} from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const source = tickets.find(ticket => ticket.id === '1024')!
const chinese = '\u6309\u5468\u5bfc\u51fa\u4efb\u52a1\uff0c\u5408\u5e76 CSV \u65f6\u53ea\u4fdd\u7559\u4e00\u884c\u8868\u5934\u3002'
const correctedChinese = '\u6309\u6708\u7b5b\u9009\u4efb\u52a1\u65e5\u671f\u5e76\u5206\u522b\u5bfc\u51fa\uff0c\u5408\u5e76 CSV \u65f6\u53ea\u4fdd\u7559\u4e00\u884c\u8868\u5934\u3002'
const manual = 'Export one week at a time, check the row totals, and merge the files with one header.'

function question(language: 'en' | 'zh' | 'es', id = '3101'): Ticket {
  const [subject, message] = language === 'zh'
    ? ['CSV \u5bfc\u51fa\u5361\u5728 99%', '\u6574\u4e2a\u9879\u76ee\u5bfc\u51fa\u5361\u4f4f\u4e86\u3002']
    : language === 'es' ? ['Error al exportar CSV', 'La exportaci\u00f3n se detiene al 99%.']
      : ['CSV export stuck at 99%', 'The project export cannot finish.']
  return { ...source, id, agent: source.agent === 'Theo' ? 'Iris' : 'Theo', subject, message }
}
function recall(ticket: Ticket) { return { action: 'recall' as const, ticket: draftAction(ticket).ticket } }
function draft(response: AssistResponse): DraftResult {
  assert.equal(response.error, undefined)
  assert.equal(response.result?.action, 'draft')
  return response.result as DraftResult
}
function setup(t: TestContext) {
  const db = localStore()
  const approvals = memoryApprovalStore()
  const calls = { searches: 0, writes: 0, generations: 0 }
  const clients: ReturnType<typeof createAssistant>[] = []
  const client = () => {
    const session = createAssistant({
      meko: false, approvals, now: () => now,
      connect: async () => ({
        async search(agent, query) { calls.searches++; return db.search(agent, query) },
        async save(agent, text) { calls.writes++; await db.save(agent, text) },
        async close() {},
      }),
      model: { async generate() { calls.generations++; throw new Error('No model is needed for published recall.') } },
    })
    clients.push(session)
    return session
  }
  t.after(async () => { for (const session of clients) await session.close(); await db.close() })
  const publish = async (memory: Memory) => {
    const result = await client().run({ action: 'publish', approved: approvedVersion(memory) })
    assert.equal(result.error, undefined)
    assert.equal(result.result?.action, 'publish')
  }
  return { db, approvals, calls, client, publish }
}
function seed(fix = articles[0].fix) {
  return resolveTicket(emptyWorkspace(), source, fix, true, { now })
}

test('approved guide translations cross independent sessions in English, Chinese, and Spanish without a workspace or model', async t => {
  const h = setup(t)
  const memory = seed().memories[0]
  await h.publish(memory)
  for (const language of ['en', 'zh', 'es'] as const) {
    const request = recall(question(language))
    assert.deepEqual(Object.keys(request), ['action', 'ticket'])
    const result = draft(await h.client().run(request))
    assert.equal(result.fix, language === memory.language ? memory.fix : memory.translations[language])
    assert.equal(result.language, language)
    assert.equal(result.sourceLanguage, 'en')
    assert.equal(result.sourceAgent, memory.agent)
    assert.equal(result.sourceId, memory.sourceId)
    assert.equal(result.versionId, memory.id)
    assert.equal(result.source, 'verified')
    assert.equal(result.independent, true)
    assert.equal(result.generated, false)
  }
  assert.deepEqual(h.calls, { searches: 3, writes: 1, generations: 0 })
})

test('a manual solution authorizes only its source language and explicitly approved translations', async t => {
  const h = setup(t)
  let state = seed(manual)
  assert.deepEqual(state.memories[0].translations, {})
  await h.publish(state.memories[0])
  assert.equal(draft(await h.client().run(recall(question('en')))).fix, manual)
  assert.equal((await h.client().run(recall(question('zh')))).result?.action, 'miss')
  state = approveTranslation(state, state.memories[0].id, 'zh', chinese, now)
  await h.publish(state.memories[0])
  assert.deepEqual(approvedVersion(state.memories[0]).translations, { zh: chinese })
  assert.equal(draft(await h.client().run(recall(question('zh')))).fix, chinese)
  const spanish = await h.client().run(recall(question('es')))
  assert.equal(spanish.result?.action, 'miss')
  if (spanish.result?.action === 'miss') assert.equal(spanish.result.reason, 'translation')
  assert.equal(h.calls.generations, 0)
})

test('a forged translated receipt cannot borrow the approval of the original monolingual record', async t => {
  const h = setup(t)
  const memory = seed(manual).memories[0]
  const original = approvedVersion(memory)
  await h.approvals.write(memory.articleId, await fingerprint(receipt(original)))
  await h.db.save(memory.agent, receipt({ ...original, translations: { zh: chinese } }))
  const result = await h.client().run(recall(question('zh')))
  assert.equal(result.error, undefined)
  assert.equal(result.result?.action, 'miss')
  assert.equal(result.result && Object.hasOwn(result.result, 'fix'), false)
  assert.equal(h.calls.generations, 0)
})

test('invalid translation structures, unsupported languages, and oversized content are rejected before any connection', async () => {
  const approved = approvedVersion(seed(manual).memories[0])
  let connections = 0
  const session = createAssistant({ meko: false, now: () => now, connect: async () => { connections++; return localStore() } })
  try {
    for (const translations of [
      {}, [], 'untrusted', null, { en: manual }, { fr: 'Not approved' }, { zh: '' },
      { zh: 'x'.repeat(2001) }, { zh: chinese, privateText: 'not a language' },
      { zh: chinese + '\0' }, { zh: 42 }, { zh: { fix: chinese } },
    ]) {
      const action = { action: 'publish', approved: { ...approved, translations } }
      assert.equal(validAction(action, now), false)
      const response = await session.run(action)
      assert.ok(response.error)
      assert.equal(response.result, undefined)
    }
    const translated = { ...approved, translations: { zh: chinese } }
    const request = { ...draftAction(question('zh')), approved: translated, translation: correctedChinese }
    assert.equal(validAction(request, now), false)
    assert.ok((await session.run(request)).error)
    assert.equal(connections, 0)
    assert.deepEqual(session.status().used, { searches: 0, writes: 0, generations: 0 })
  } finally { await session.close() }
})

test('malformed indexed translations remain ineligible even if their exact text has an approval digest', async t => {
  for (const patch of [
    { translations: [chinese] },
    { translations: { zh: 'x'.repeat(2001) } },
    { translations: { zh: { text: chinese } } },
    { translations: { zh: chinese, en: manual } },
    { translations: { zh: chinese }, privateText: 'Unexpected receipt field' },
  ]) {
    const h = setup(t)
    const memory = seed(manual).memories[0]
    const text = JSON.stringify({ ...JSON.parse(receipt(approvedVersion(memory))), ...patch })
    await h.db.save(memory.agent, text)
    await h.approvals.write(memory.articleId, await fingerprint(text))
    const result = await h.client().run(recall(question('zh')))
    assert.equal(result.error, undefined)
    assert.equal(result.result?.action, 'miss')
    assert.equal(result.result && Object.hasOwn(result.result, 'fix'), false)
    assert.equal(h.calls.generations, 0)
  }
})

test('legacy monolingual receipts remain readable and are also revoked when their multilingual source is withdrawn', async t => {
  const h = setup(t)
  const state = seed()
  const memory = state.memories[0]
  const legacy: Approved = { ...approvedVersion(memory), translations: undefined }
  const text = receipt(legacy)
  assert.equal(Object.hasOwn(JSON.parse(text), 'translations'), false)
  await h.db.save(memory.agent, text)
  await h.approvals.write(memory.articleId, await fingerprint(text))
  assert.equal(draft(await h.client().run(recall(question('en')))).fix, memory.fix)
  const untranslated = await h.client().run(recall(question('zh')))
  assert.equal(untranslated.result?.action, 'miss')
  if (untranslated.result?.action === 'miss') assert.equal(untranslated.result.reason, 'translation')
  const withdrawn = markIncorrect(state, memory.id, 'The reviewed procedure is obsolete.', now)
  const actions = await withdrawals(state.memories, withdrawn.memories)
  assert.equal(actions.length, 2)
  const legacyDigest = await fingerprint(text)
  assert.ok(actions.some(action => action.digest === legacyDigest))
  const publisher = h.client()
  for (const action of actions) assert.equal((await publisher.run(action)).result?.action, 'withdraw')
  assert.equal(await h.approvals.read(memory.articleId), undefined)
  assert.equal((await h.client().run(recall(question('en')))).result?.action, 'miss')
  assert.equal(h.calls.generations, 0)
})

test('correcting a published translation invalidates another session cache and recalls only the new version', async t => {
  const h = setup(t)
  let state = seed()
  await h.publish(state.memories[0])
  const reader = h.client()
  const ticket = question('zh')
  const previous = draft(await reader.run(recall(ticket)))
  const before = { ...h.calls }
  assert.deepEqual(draft(await reader.run({ ...draftAction(ticket), action: 'restore' })), previous)
  assert.deepEqual(h.calls, before)
  state = approveTranslation(state, state.memories[0].id, 'zh', correctedChinese, now)
  await h.publish(state.memories[0])
  const afterPublish = { ...h.calls }
  const stale = await reader.run({ ...draftAction(ticket), action: 'restore' })
  assert.ok(stale.error)
  assert.equal(stale.result, undefined)
  assert.deepEqual(h.calls, afterPublish)
  const latest = draft(await reader.run(recall(ticket)))
  assert.equal(latest.fix, correctedChinese)
  assert.equal(latest.versionId, state.memories[0].id)
  assert.notEqual(latest.versionId, previous.versionId)
  assert.equal(latest.sourceLanguage, 'en')
  assert.equal(h.calls.generations, 0)
})

test('specialist lessons can independently publish reviewed translations while retaining their issue scope', async t => {
  const h = setup(t)
  const first: Ticket = { ...source, id: '3200', subject: boardExample.subject, message: boardExample.message }
  let state = resolveTicket(emptyWorkspace(), first, boardExample.fix, true, { now, lesson: boardExample.lesson })
  const translated = '\u5207\u6362\u5230\u5217\u8868\u89c6\u56fe\uff0c\u53d6\u6d88\u56fa\u5b9a\u8be5\u6cf3\u9053\uff0c\u5237\u65b0\u540e\u518d\u6253\u5f00\u770b\u677f\u3002'
  state = approveTranslation(state, state.memories[0].id, 'zh', translated, now)
  await h.publish(state.memories[0])
  const next: Ticket = { ...first, id: '3201', agent: 'Iris', message: boardExample.repeat + ' Reply in Chinese.' }
  const result = draft(await h.client().run(recall(next)))
  assert.equal(result.fix, translated)
  assert.equal(result.language, 'zh')
  assert.equal(result.sourceLanguage, 'en')
  assert.equal(result.independent, true)
  const excluded = { ...next, id: '3202', message: boardExample.repeat + ' I am offline. Reply in Chinese.' }
  assert.equal((await h.client().run(recall(excluded))).result?.action, 'miss')
  assert.equal(h.calls.generations, 0)
})

test('inbox statistics use the independent source language even when no source memory exists locally', async t => {
  const h = setup(t)
  await h.publish(seed().memories[0])
  let state = emptyWorkspace()
  for (const [index, language] of (['en', 'zh', 'es'] as const).entries()) {
    const ticket = question(language, String(3301 + index))
    const result = draft(await h.client().run(recall(ticket)))
    const { fix: _fix, ...check } = result
    state = { ...state, extra: [...state.extra, ticket] }
    state = resolveTicket(state, ticket, result.fix, false, { now })
    state = { ...state, resolved: { ...state.resolved, [ticket.id]: {
      ...state.resolved[ticket.id], reused: true,
      check: { ...check, model: true, meko: false, edited: false },
    } } }
    assert.equal(state.resolved[ticket.id].usedId, undefined)
  }
  assert.deepEqual(state.memories, [])
  assert.deepEqual(inboxStats(state), { reviewed: 3, offered: 3, unchanged: 3, edited: 0, crossAgent: 3, crossLanguage: 2 })
  state.resolved['3302'] = { ...state.resolved['3302'], reused: false }
  assert.deepEqual(inboxStats(state), { reviewed: 3, offered: 3, unchanged: 2, edited: 1, crossAgent: 2, crossLanguage: 1 })
  assert.equal(h.calls.generations, 0)
})
