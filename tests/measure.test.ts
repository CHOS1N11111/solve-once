import assert from 'node:assert/strict'
import test from 'node:test'
import type { Sample } from '../src/benchmark.ts'
import { quantile, summarizeRounds } from '../tools/measure.ts'

test('quantiles interpolate sorted observations without mutating inputs', () => {
  const values = [30, 0, 20, 10]
  assert.equal(quantile(values, 0), 0)
  assert.equal(quantile(values, 0.5), 15)
  assert.equal(quantile(values, 0.9), 27)
  assert.equal(quantile(values, 1), 30)
  assert.equal(quantile([7], 0.9), 7)
  assert.deepEqual(values, [30, 0, 20, 10])
  for (const [input, probability] of [[[], 0.5], [[Infinity], 0.5], [[-1], 0.5], [[1], -0.1], [[1], NaN]] as [number[], number][]) {
    assert.throws(() => quantile(input, probability), /Invalid quantile/)
  }
})

function round(sharedMs: number, baselineMs: number): Sample[] {
  return [{
    ticketId: 'first', agent: 'Iris', issue: 'fixture', phase: 'first',
    correct: true, elapsedMs: sharedMs, tokens: 100, steps: ['Identify issue', 'Prepare guide response'],
    baseline: { correct: true, elapsedMs: baselineMs, tokens: 100, steps: ['Identify issue', 'Prepare guide response'] },
  }, {
    ticketId: 'repeat', agent: 'Theo', issue: 'fixture', phase: 'repeat', sourceId: 'first', sourceAgent: 'Iris',
    correct: true, elapsedMs: sharedMs * 3, tokens: 20, steps: ['Verify approved receipt', 'Reuse approved fix'],
    baseline: { correct: true, elapsedMs: baselineMs * 3, tokens: 80, steps: ['Identify issue', 'Prepare guide response'] },
  }]
}

test('round summaries retain unique coverage and compute quantiles of per-round means', () => {
  const summary = summarizeRounds([round(1, 2), round(3, 4), round(2, 3)])
  assert.equal(summary.uniqueTickets, 2)
  assert.equal(summary.measuredRounds, 3)
  assert.deepEqual(summary.all.shared, {
    avgTokens: 60, avgSteps: 2, correct: 2, accuracy: 1,
    medianMs: 4, p90Ms: 5.6, perRoundAvgMs: [2, 6, 4],
  })
  assert.equal(summary.all.baseline.avgTokens, 90)
  assert.equal(summary.all.baseline.medianMs, 6)
  assert.equal(summary.all.tokenDelta, 60)
  assert.equal(summary.all.verifiedHits, 1)
  assert.equal(summary.all.crossAgentHits, 1)
  assert.equal(summary.all.simulatedReviewsAvoided, 1)
  assert.deepEqual(summary.first, {
    count: 1,
    baseline: { avgTokens: 100, avgSteps: 2, correct: 1, accuracy: 1, medianMs: 3, p90Ms: 3.8, perRoundAvgMs: [2, 4, 3] },
    shared: { avgTokens: 100, avgSteps: 2, correct: 1, accuracy: 1, medianMs: 2, p90Ms: 2.8, perRoundAvgMs: [1, 3, 2] },
    verifiedHits: 0, crossAgentHits: 0, simulatedReviewsAvoided: 0, tokenDelta: 0,
  })
  assert.equal(summary.repeats.count, 1)
  assert.equal(summary.repeats.shared.avgTokens, 20)
  assert.equal(summary.repeats.shared.medianMs, 6)
  assert.equal(summary.repeats.shared.correct, 1)
  assert.equal(summary.first.count + summary.repeats.count, summary.all.count)
  assert.equal(summary.first.tokenDelta + summary.repeats.tokenDelta, summary.all.tokenDelta)
  assert.deepEqual(Object.keys(summary.first), Object.keys(summary.repeats))
  assert.deepEqual(Object.keys(summary.first), Object.keys(summary.all))
})

test('non-clock result changes fail instead of being averaged away', () => {
  for (const mutate of [
    (samples: Sample[]) => { samples[0].tokens++ },
    (samples: Sample[]) => { samples[1].correct = false },
    (samples: Sample[]) => { samples[0].baseline!.steps.push('Score response') },
    (samples: Sample[]) => { samples.reverse() },
  ]) {
    const changed = round(2, 3)
    mutate(changed)
    assert.throws(() => summarizeRounds([round(1, 2), changed]), /Non-clock measurements changed/)
  }
  assert.throws(() => summarizeRounds([]), /nonempty/)
  const missing = round(1, 2)
  delete missing[0].baseline
  assert.throws(() => summarizeRounds([missing]), /paired baseline/)
})
