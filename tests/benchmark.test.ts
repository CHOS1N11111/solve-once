import assert from 'node:assert/strict'
import test from 'node:test'
import type { ContextStore } from '../tools/meko.ts'
import { benchmark, localStore } from '../src/benchmark.ts'
import { articles, tickets, type Ticket } from '../src/data.ts'

const count = (context: string) => context.length
const family = [tickets[0], tickets[12], tickets[24]]
const empty = () => ({ memory: [] as string[], knowledge: [] as string[], conversations: [] as string[] })

test('local run learns twelve issues once and verifies twenty-four shared repeats', async () => {
  const store = localStore()
  const samples = await benchmark(store, tickets, 'local-fixture-run', count)
  assert.equal(samples.length, 36)
  assert.equal(samples.filter(sample => sample.phase === 'first').length, 12)
  assert.equal(samples.filter(sample => sample.sourceId).length, 24)
  assert.ok(samples.every(sample => sample.correct && sample.elapsedMs >= 0 && sample.tokens > 0))
  for (let i = 24; i < 36; i++) {
    assert.equal(samples[i].sourceId, tickets[i - 24].id)
    assert.equal(samples[i].sourceAgent, tickets[i - 24].agent)
    assert.notEqual(samples[i].agent, samples[i].sourceAgent)
  }
  await store.close()
})

test('search precedes saving and token counts use only routed support evidence', async () => {
  const events: string[] = []
  const saved: string[] = []
  const contexts: string[] = []
  const store: ContextStore = {
    async search(agent, query) {
      const current = family[events.filter(event => event.startsWith('search')).length]
      assert.equal(agent, current.agent)
      assert.equal(query, `${current.subject} ${current.message}`)
      events.push(`search ${agent}`)
      return { memory: [...saved], knowledge: ['Untrusted guide text'], conversations: ['Untrusted conversation'] }
    },
    async save(agent, text) { events.push(`save ${agent}`); saved.push(text) },
    async close() {},
  }
  const samples = await benchmark(store, family, 'receipt-run', context => {
    contexts.push(context)
    return count(context)
  })
  assert.deepEqual(events, ['search Iris', 'save Iris', 'search Theo', 'search Theo'])
  assert.equal(saved.length, 1)
  assert.deepEqual(JSON.parse(saved[0]), {
    runId: 'receipt-run', issue: articles[0].id, title: articles[0].title,
    fix: articles[0].fix, sourceId: family[0].id, sourceAgent: family[0].agent,
  })
  assert.equal(contexts[0], `${family[0].subject} ${family[0].message}\nGuide: ${articles[0].title}\nEvidence: ${articles[0].excerpt}\nProposed fix: ${articles[0].fix}`)
  assert.equal(contexts[1], contexts[0])
  assert.equal(contexts[2], `${family[1].subject} ${family[1].message}\nVerified fix: ${articles[0].fix}`)
  assert.deepEqual(samples.map(sample => sample.tokens), contexts.filter((_, index) => index % 2 === 0).map(count))
  assert.deepEqual(samples.map(sample => sample.baseline!.tokens), contexts.filter((_, index) => index % 2 === 1).map(count))
  assert.ok(!JSON.stringify(samples).includes(articles[0].fix))
  assert.ok(!JSON.stringify(samples).includes('Untrusted'))
  assert.deepEqual(samples[0].steps, [
    'Search shared context', 'Identify issue', 'Prepare guide response',
    'Simulate fixture approval', 'Save approved fix',
  ])
  assert.deepEqual(samples[1].steps, [
    'Search shared context', 'Identify issue', 'Verify approved receipt',
    'Reuse approved fix',
  ])
})

test('elapsed time covers resolution work and excludes token counting', async t => {
  let now = 0
  let saved = ''
  t.mock.method(performance, 'now', () => now)
  const store: ContextStore = {
    async search() { now += 3; return { ...empty(), memory: saved ? [saved] : [] } },
    async save(_agent, text) { now += 7; saved = text },
    async close() {},
  }
  const samples = await benchmark(store, family.slice(0, 2), 'timing-run', context => {
    now += 1000
    return count(context)
  })
  assert.deepEqual(samples.map(sample => sample.elapsedMs), [10, 3])
  assert.deepEqual(samples.map(sample => sample.baseline!.elapsedMs), [0, 0])
  assert.ok(samples.every(sample => !sample.steps.includes('Count support context') && !sample.steps.includes('Score response')))
})

test('local search requires complete issue terms and returns at most five recent receipts', async () => {
  const store = localStore()
  for (let index = 0; index < 7; index++) {
    await store.save('Iris', JSON.stringify({ issue: articles[0].id, index }))
  }
  await store.save('Theo', JSON.stringify({ issue: articles[1].id, fix: 'the and our' }))
  assert.deepEqual(await store.search('Theo', 'the and our'), empty())
  assert.deepEqual(await store.search('Theo', 'CSV exportable stuckness'), empty())
  const found = await store.search('Theo', 'CSV export stuck at 99%')
  assert.deepEqual(found.memory.map(text => JSON.parse(text).index), [6, 5, 4, 3, 2])
  await store.close()
})

test('missing, stale, altered, and wrong-bucket receipts cannot count as reuse', async () => {
  for (const kind of ['missing', 'stale', 'altered', 'wrong bucket']) {
    let saved = ''
    let saves = 0
    const store: ContextStore = {
      async search() {
        const result = empty()
        if (saved) {
          if (kind === 'stale') result.memory = [saved.replace('current-run', 'old-run')]
          if (kind === 'altered') result.memory = [saved + ' extra instructions']
          if (kind === 'wrong bucket') result.knowledge = [saved]
        }
        return result
      },
      async save(_agent, text) { saved = text; saves++ },
      async close() {},
    }
    const samples = await benchmark(store, family, 'current-run', count)
    assert.equal(saves, 1, kind)
    for (const sample of samples.slice(1)) {
      assert.equal(sample.phase, 'repeat', kind)
      assert.equal(sample.sourceId, undefined, kind)
      assert.equal(sample.sourceAgent, undefined, kind)
      assert.ok(sample.steps.includes('Prepare guide response'), kind)
      assert.ok(sample.steps.includes('Simulate fixture approval'), kind)
      assert.ok(!sample.steps.includes('Save approved fix'), kind)
    }
  }
})

test('receipts are scoped to the invocation and local memory to its instance', async () => {
  const store = localStore()
  await benchmark(store, [family[0]], 'previous-run', count)
  const [fresh] = await benchmark(store, [family[1]], 'new-run', count)
  assert.equal(fresh.phase, 'first')
  assert.equal(fresh.sourceId, undefined)
  const separate = localStore()
  assert.deepEqual(await separate.search('Iris', family[0].subject), empty())
  await store.close()
  await assert.rejects(store.search('Iris', 'export'), /closed/)
})

test('unknown and ambiguous inputs are not saved, and fixture IDs cannot steer routing', async () => {
  let saves = 0
  const store: ContextStore = {
    async search() { return empty() },
    async save() { saves++ },
    async close() {},
  }
  const unknown: Ticket = { ...tickets[0], subject: 'Please help', message: 'An unrelated issue.' }
  const ambiguous = { ...unknown, subject: 'CSV stuck and Slack notifications missing' }
  const relabeled = { ...tickets[1], id: tickets[0].id }
  const samples = await benchmark(store, [unknown, ambiguous, relabeled], 'routing-run', count)
  assert.deepEqual(samples.map(sample => sample.correct), [false, false, false])
  assert.deepEqual(samples.map(sample => sample.issue), ['unrecognized', 'unrecognized', articles[1].id])
  assert.equal(saves, 1)
})

test('search and save errors stop processing immediately', async () => {
  for (const failing of ['search', 'save']) {
    const failure = new Error(`Injected ${failing} failure`)
    let searches = 0
    let saves = 0
    const store: ContextStore = {
      async search() { searches++; if (failing === 'search') throw failure; return empty() },
      async save() { saves++; throw failure },
      async close() {},
    }
    await assert.rejects(benchmark(store, family, 'failure-run', count), error => error === failure)
    assert.equal(searches, 1)
    assert.equal(saves, failing === 'save' ? 1 : 0)
  }
})

test('independent scoring rejects an incorrect guide in both benchmark arms', async () => {
  const original = articles[0].fix
  const store = localStore()
  try {
    articles[0].fix = 'Export the entire project in one operation without filtering its history.'
    const samples = await benchmark(store, [family[0]], 'incorrect-guide-run', count)
    assert.equal(samples.length, 1)
    assert.equal(samples[0].issue, 'export-large-project')
    assert.equal(samples[0].correct, false)
    assert.equal(samples[0].baseline?.correct, false)
  } finally {
    articles[0].fix = original
    await store.close()
  }
})
