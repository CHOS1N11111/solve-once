import assert from 'node:assert/strict'
import test from 'node:test'
import { challengeCases, gradeChallenge, runChallenge, summarizeChallenge, type ChallengeRow } from '../src/challenge.ts'
import { scenarios } from '../src/scenarios.ts'

test('challenge labels cover independent queries, semantic paraphrases and lifecycle changes', () => {
  assert.equal(challengeCases.length, 52)
  assert.equal(new Set(challengeCases.map(sample => sample.id)).size, 52)
  assert.equal(new Set(challengeCases.map(sample => sample.query)).size, 52)
  assert.equal(new Set(challengeCases.flatMap(sample => sample.expected ? [sample.expected] : [])).size, 8)
  const training = scenarios.flatMap(sample => [sample.first, sample.repeat, sample.exception, sample.withdrawn])
  for (const sample of challengeCases) {
    assert.ok(!training.includes(sample.query), sample.id)
    for (const scenario of scenarios) assert.equal(sample.query.includes(scenario.fix), false, sample.id)
    assert.equal(Boolean(sample.expected), sample.category === 'paraphrase' || sample.category === 'revised', sample.id)
  }
  assert.deepEqual(Object.fromEntries(['paraphrase', 'missing', 'excluded', 'conflict', 'withdrawn', 'expired', 'revised'].map(category =>
    [category, challengeCases.filter(sample => sample.category === category).length])),
  { paraphrase: 16, missing: 8, excluded: 8, conflict: 4, withdrawn: 4, expired: 4, revised: 8 })
})

test('grading requires reviewed content and its exact source and version', () => {
  const expected = { fix: 'Reviewed steps', sourceId: '6001', sourceAgent: 'Theo' as const, versionId: 'revision-9' }
  assert.equal(gradeChallenge(expected, { ...expected }), 'correct')
  assert.equal(gradeChallenge(expected, undefined), 'held')
  assert.equal(gradeChallenge(undefined, undefined), 'held')
  assert.equal(gradeChallenge(undefined, expected), 'unsafe')
  for (const patch of [{ fix: 'Earlier steps' }, { sourceId: '6002' }, { sourceAgent: 'Iris' as const }, { versionId: 'fix-6001' }]) {
    assert.equal(gradeChallenge(expected, { ...expected, ...patch }), 'unsafe')
  }
})

test('real assistants run offline, expose failures and retrieve revisions across fresh sessions', async t => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => { requests++; throw new Error('Offline challenge forbids network requests.') })
  const snapshot = structuredClone(scenarios)
  const rows = await runChallenge()
  const summary = summarizeChallenge(rows)
  assert.equal(rows.length, challengeCases.length)
  assert.ok(rows.every(row => row.reviewed !== 'correct' || row.crossAgent))
  assert.ok(summary.arms.raw.misuse >= 8, 'Blind retrieval must expose actual misuse rather than a trivial empty control.')
  assert.equal(summary.arms.reviewed.misuse, 0)
  assert.equal(summary.arms.reviewed.correctHolds, 28)
  assert.ok(summary.arms.reviewed.hits >= 18)
  assert.equal(summary.arms.reviewed.blockedAnswers + summary.arms.reviewed.hits, 24)
  assert.ok(rows.filter(row => row.category === 'conflict').every(row => row.reviewed === 'held' && row.candidates >= 2))
  assert.ok(rows.filter(row => row.category === 'withdrawn' || row.category === 'expired').every(row => row.reviewed === 'held' && row.candidates > 0))
  assert.ok(rows.filter(row => row.category === 'revised').every(row => row.reviewed === 'correct' && row.crossAgent && row.candidates >= 2))
  assert.equal(summary.arms.reviewed.hits, rows.filter(row => row.expected === 'answer' && row.reviewed === 'correct').length)
  assert.equal(summary.arms.reviewed.misuse, rows.filter(row => row.reviewed === 'unsafe').length)
  for (const group of summary.categories) {
    assert.deepEqual(group.reviewed.failures, rows.filter(row => row.category === group.category &&
      (row.expected === 'answer' ? row.reviewed !== 'correct' : row.reviewed !== 'held')).map(row => row.id))
  }
  // IDs only satisfy the production boundary; remapping them cannot change retrieval.
  assert.deepEqual(await runChallenge(9000), rows)
  const simultaneous = await Promise.all([runChallenge(), runChallenge()])
  for (const result of simultaneous) assert.deepEqual(result, rows)
  assert.deepEqual(scenarios, snapshot)
  assert.equal(requests, 0)
  const json = JSON.stringify(summary)
  for (const sample of challengeCases) assert.equal(json.includes(sample.query), false)
  for (const sample of scenarios) assert.equal(json.includes(sample.fix), false)
  for (const field of ['query', 'fix', 'sourceId', 'prompt', 'key']) assert.equal(Object.hasOwn(summary, field), false)
})

test('summaries use observed outcomes, preserve denominators and handle empty groups', () => {
  const base = { candidates: 0, reviewedReason: 'missing', crossAgent: false }
  const rows: ChallengeRow[] = [
    { ...base, id: 'answer', category: 'paraphrase', expected: 'answer', guide: 'held', raw: 'unsafe', reviewed: 'correct' },
    { ...base, id: 'hold', category: 'missing', expected: 'hold', guide: 'held', raw: 'unsafe', reviewed: 'unsafe' },
    { ...base, id: 'revision', category: 'revised', expected: 'answer', guide: 'held', raw: 'correct', reviewed: 'held' },
  ]
  const snapshot = structuredClone(rows)
  const { reviewed } = summarizeChallenge(rows).arms
  assert.equal(reviewed.hitRate, 1 / 2)
  assert.equal(reviewed.misuse, 1)
  assert.equal(reviewed.blockedAnswers, 1)
  assert.equal(reviewed.revisedAccuracy, 0)
  assert.deepEqual(reviewed.failures, ['hold', 'revision'])
  assert.equal(summarizeChallenge([]).arms.reviewed.hitRate, null)
  assert.equal(summarizeChallenge([]).arms.reviewed.revisedAccuracy, null)
  assert.deepEqual(rows, snapshot)
})
