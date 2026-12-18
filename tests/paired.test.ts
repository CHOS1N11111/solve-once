import assert from 'node:assert/strict'
import test from 'node:test'
import { benchmark, localStore, type Report } from '../src/benchmark.ts'
import { tickets, articles } from '../src/data.ts'
import { pairedSummary, parseReport } from '../src/reports.ts'

async function report(): Promise<Report> {
  const store = localStore()
  try {
    return { mode: 'local', samples: await benchmark(store,
      ['1024', '1048'].map(id => tickets.find(ticket => ticket.id === id)!), 'paired-run', text => text.length) }
  } finally { await store.close() }
}

const paired = await report()

test('an incorrect original and its exact repeat remain visible as failures on import', () => {
  const failed = structuredClone(paired)
  for (const sample of failed.samples) {
    sample.correct = false
    sample.baseline!.correct = false
  }
  const imported = parseReport(JSON.stringify(failed))
  assert.deepEqual(imported, failed)
  assert.equal(pairedSummary(imported.samples).reviewsAvoided, 0)
})

test('each guide-only control independently uses the same ticket and guide without store calls', async () => {
  let searches = 0
  let saves = 0
  const contexts: string[] = []
  const samples = await benchmark({
    async search() { searches++; return { memory: [], knowledge: [], conversations: [] } },
    async save() { saves++ },
    async close() {},
  }, [tickets[0], tickets[12]], 'no-memory', text => { contexts.push(text); return text.length })
  assert.equal(searches, 2)
  assert.equal(saves, 1)
  for (const [index, sample] of samples.entries()) {
    assert.deepEqual(sample.baseline!.steps, ['Identify issue', 'Prepare guide response', 'Simulate fixture approval'])
    assert.equal(sample.baseline!.correct, sample.correct)
    assert.equal(contexts[index * 2 + 1], contexts[index * 2])
    assert.ok(contexts[index * 2 + 1].includes(`Guide: ${articles[0].title}\nEvidence: ${articles[0].excerpt}\nProposed fix: ${articles[0].fix}`))
  }
  assert.equal(pairedSummary(samples).reviewsAvoided, 0)
})

test('paired summaries compare identical slices and preserve actual search latency', () => {
  const [first, repeat] = structuredClone(paired.samples)
  Object.assign(first, { tokens: 120, elapsedMs: 90 })
  Object.assign(first.baseline!, { tokens: 100, elapsedMs: 2 })
  Object.assign(repeat, { tokens: 20, elapsedMs: 50 })
  Object.assign(repeat.baseline!, { tokens: 100, elapsedMs: 4 })
  const legacy = { ...repeat }
  delete legacy.baseline
  assert.deepEqual(pairedSummary([first, repeat, legacy]), {
    count: 2,
    baseline: { avgTokens: 100, avgSteps: 3, avgMs: 3, correct: 2 },
    shared: { avgTokens: 70, avgSteps: 4.5, avgMs: 70, correct: 2 },
    tokenDelta: 60, reviewsAvoided: 1,
  })
  repeat.correct = false
  assert.equal(pairedSummary([repeat]).reviewsAvoided, 0)
  assert.equal(pairedSummary([first]).tokenDelta, -20)
  assert.deepEqual(pairedSummary([legacy]), {
    count: 0, baseline: { avgTokens: 0, avgSteps: 0, avgMs: 0, correct: 0 },
    shared: { avgTokens: 0, avgSteps: 0, avgMs: 0, correct: 0 }, tokenDelta: 0, reviewsAvoided: 0,
  })
})

test('legacy reports remain importable while paired imports reject mixed or forged measurements', () => {
  const legacy = structuredClone(paired)
  for (const sample of legacy.samples) delete sample.baseline
  assert.deepEqual(parseReport(JSON.stringify(legacy)), legacy)
  const mutations: ((value: Report) => void)[] = [
    value => { delete value.samples[0].baseline },
    value => { Object.assign(value.samples[0].baseline!, { privateText: 'extra' }) },
    value => { value.samples[0].baseline!.tokens = -1 },
    value => { value.samples[0].baseline!.tokens = 1.5 },
    value => { value.samples[0].baseline!.tokens = Number.MAX_SAFE_INTEGER + 1 },
    value => { value.samples[0].baseline!.elapsedMs = Infinity },
    value => { value.samples[0].baseline!.elapsedMs = -1 },
    value => { value.samples[0].baseline!.steps = ['Search shared context'] },
    value => { Object.assign(value.samples[0].baseline!, { correct: 'yes' }) },
    value => { value.samples[1].steps = ['Identify issue'] },
    value => { delete value.samples[1].sourceId; delete value.samples[1].sourceAgent },
    value => { value.samples[0].correct = false },
    value => { value.samples[1].sourceId = value.samples[1].ticketId },
    value => { Object.assign(value.samples[0].baseline!, { sourceId: '1024' }) },
  ]
  for (const mutate of mutations) {
    const value = structuredClone(paired)
    mutate(value)
    assert.throws(() => parseReport(JSON.stringify(value)), /Invalid evaluation report/)
  }
})
