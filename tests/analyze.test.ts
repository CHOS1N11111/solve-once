import assert from 'node:assert/strict'
import test from 'node:test'
import { expected, tickets } from '../src/data.ts'
import type { RunReport } from '../src/runReport.ts'
import { analyzeRun } from '../tools/analyze.ts'

function report(full = false): RunReport {
  const first = new Map<string, string>()
  const order = full ? [...tickets].reverse().map(ticket => ticket.id) : ['1024', '1048']
  return {
    format: 'solve-once/run-v1', model: true, meko: false,
    rows: order.map(ticketId => {
      const sourceId = first.get(expected[ticketId])
      if (!sourceId) first.set(expected[ticketId], ticketId)
      return {
        ticketId, published: !sourceId, searchMs: 2,
        counts: { memory: sourceId ? 1 : 0, knowledge: 0, conversations: 0 },
        baselinePass: true, sharedPass: true, draftMs: 10,
        usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 },
        ...(sourceId ? { sourceId } : { writeMs: 3 }),
      }
    }),
  }
}

test('pair analysis totals shared work, control work and checks without mutating input', () => {
  const value = report()
  value.rows[0].usage = { inputTokens: 80, outputTokens: 20, totalTokens: 100 }
  Object.assign(value.rows[1], {
    searchMs: 4, draftMs: 20, baselinePass: false,
    usage: { inputTokens: 160, outputTokens: 40, totalTokens: 200 },
  })
  const before = structuredClone(value)
  const { all, first, repeat, missedRepeats, failedChecks } = analyzeRun(value)
  assert.deepEqual([all.count, first.count, repeat.count], [2, 1, 1])
  assert.deepEqual([all.hits, first.hits, repeat.hits], [1, 0, 1])
  assert.deepEqual([all.crossAgent, first.crossAgent, repeat.crossAgent], [1, 0, 1])
  assert.deepEqual(all.operations, { searches: 2, writes: 1, generations: 1, total: 4 })
  assert.deepEqual(first.operations, { searches: 1, writes: 1, generations: 1, total: 3 })
  assert.deepEqual(repeat.operations, { searches: 1, writes: 0, generations: 0, total: 1 })
  assert.deepEqual([all.controlTokens, first.controlTokens, repeat.controlTokens], [300, 100, 200])
  assert.deepEqual([all.sharedTokens, first.sharedTokens, repeat.sharedTokens], [100, 100, 0])
  assert.deepEqual([all.searchMs, first.searchMs, repeat.searchMs], [6, 2, 4])
  assert.deepEqual([all.writeMs, first.writeMs, repeat.writeMs], [3, 3, 0])
  assert.deepEqual([all.sharedMs, first.sharedMs, repeat.sharedMs], [19, 15, 4])
  assert.deepEqual([all.controlMs, first.controlMs, repeat.controlMs], [30, 10, 20])
  assert.deepEqual([all.avoidedDraftMs, first.avoidedDraftMs, repeat.avoidedDraftMs], [20, 0, 20])
  assert.deepEqual([all.netSavedMs, first.netSavedMs, repeat.netSavedMs], [11, -5, 16])
  assert.deepEqual([all.faster, all.slower, all.tied], [1, 1, 0])
  assert.deepEqual([first.faster, first.slower, first.tied], [0, 1, 0])
  assert.deepEqual([repeat.faster, repeat.slower, repeat.tied], [1, 0, 0])
  assert.deepEqual([all.controlPass, first.controlPass, repeat.controlPass], [1, 1, 0])
  assert.deepEqual([all.sharedPass, first.sharedPass, repeat.sharedPass], [2, 1, 1])
  assert.deepEqual(new Set(missedRepeats), new Set())
  assert.deepEqual(new Set(failedChecks.control), new Set(['1048']))
  assert.deepEqual(new Set(failedChecks.shared), new Set())
  assert.deepEqual(value, before)
})

test('full analysis groups twelve first tickets and twenty-four verified repeats using totals', () => {
  const value = report(true)
  const { all, first, repeat, missedRepeats } = analyzeRun(value)
  assert.deepEqual([all.count, first.count, repeat.count], [36, 12, 24])
  assert.deepEqual([all.hits, first.hits, repeat.hits], [24, 0, 24])
  const crossAgent = value.rows.filter(row => row.sourceId &&
    tickets.find(ticket => ticket.id === row.ticketId)!.agent !==
    tickets.find(ticket => ticket.id === row.sourceId)!.agent).length
  assert.deepEqual([all.crossAgent, first.crossAgent, repeat.crossAgent], [crossAgent, 0, crossAgent])
  assert.deepEqual(all.operations, { searches: 36, writes: 12, generations: 12, total: 60 })
  assert.deepEqual(first.operations, { searches: 12, writes: 12, generations: 12, total: 36 })
  assert.deepEqual(repeat.operations, { searches: 24, writes: 0, generations: 0, total: 24 })
  assert.deepEqual([all.controlTokens, first.controlTokens, repeat.controlTokens], [360, 120, 240])
  assert.deepEqual([all.sharedTokens, first.sharedTokens, repeat.sharedTokens], [120, 120, 0])
  assert.deepEqual([all.searchMs, first.searchMs, repeat.searchMs], [72, 24, 48])
  assert.deepEqual([all.writeMs, first.writeMs, repeat.writeMs], [36, 36, 0])
  assert.deepEqual([all.sharedMs, first.sharedMs, repeat.sharedMs], [228, 180, 48])
  assert.deepEqual([all.controlMs, first.controlMs, repeat.controlMs], [360, 120, 240])
  assert.deepEqual([all.avoidedDraftMs, first.avoidedDraftMs, repeat.avoidedDraftMs], [240, 0, 240])
  assert.deepEqual([all.netSavedMs, first.netSavedMs, repeat.netSavedMs], [132, -60, 192])
  assert.deepEqual([all.faster, all.slower, all.tied], [24, 12, 0])
  assert.deepEqual([all.controlPass, first.controlPass, repeat.controlPass], [36, 12, 24])
  assert.deepEqual([all.sharedPass, first.sharedPass, repeat.sharedPass], [36, 12, 24])
  assert.deepEqual(new Set(missedRepeats), new Set())
})

test('per-ticket comparisons retain ties and negative savings when a verified search is slower', () => {
  const tied = report()
  tied.rows[0].searchMs = 0
  tied.rows[0].writeMs = 0
  tied.rows[1].searchMs = 10
  const equal = analyzeRun(tied)
  assert.deepEqual([equal.all.faster, equal.all.slower, equal.all.tied], [0, 0, 2])
  assert.equal(equal.all.netSavedMs, 0)
  const slower = report()
  slower.rows[1].searchMs = 12
  const result = analyzeRun(slower)
  assert.deepEqual([result.repeat.faster, result.repeat.slower, result.repeat.tied], [0, 1, 0])
  assert.equal(result.repeat.netSavedMs, -2)
  assert.equal(result.all.netSavedMs, -7)
})

test('only repeat misses are listed and failed checks are reported independently', () => {
  const value = report()
  delete value.rows[1].sourceId
  value.rows[1].baselinePass = false
  value.rows[1].sharedPass = false
  const { all, repeat, missedRepeats, failedChecks } = analyzeRun(value)
  assert.deepEqual(new Set(missedRepeats), new Set(['1048']))
  assert.deepEqual(new Set(failedChecks.control), new Set(['1048']))
  assert.deepEqual(new Set(failedChecks.shared), new Set(['1048']))
  assert.equal(all.hits, 0)
  assert.deepEqual(repeat.operations, { searches: 1, writes: 0, generations: 1, total: 2 })
  assert.equal(repeat.sharedMs, 12)
  assert.equal(repeat.netSavedMs, -2)
  assert.deepEqual([all.controlPass, all.sharedPass], [1, 1])
})

test('missing usage on a control-only draft preserves complete shared token totals', () => {
  const value = report()
  delete value.rows[1].usage
  const { all, first, repeat } = analyzeRun(value)
  assert.deepEqual([all.controlTokens, first.controlTokens, repeat.controlTokens], [undefined, 10, undefined])
  assert.deepEqual([all.sharedTokens, first.sharedTokens, repeat.sharedTokens], [10, 10, 0])
  delete value.rows[0].usage
  const unknown = analyzeRun(value)
  assert.equal(unknown.all.sharedTokens, undefined)
  assert.equal(unknown.first.sharedTokens, undefined)
  assert.equal(unknown.repeat.sharedTokens, 0)
  delete value.rows[1].sourceId
  const missed = analyzeRun(value)
  assert.equal(missed.repeat.controlTokens, undefined)
  assert.equal(missed.repeat.sharedTokens, undefined)
})

test('guide-only runs expose shared observations without inventing control or savings measurements', () => {
  const value = report()
  value.model = false
  for (const row of value.rows) {
    delete row.draftMs
    delete row.usage
  }
  const { all, first, repeat } = analyzeRun(value)
  assert.deepEqual(all.operations, { searches: 2, writes: 1, generations: 0, total: 3 })
  assert.deepEqual([all.sharedMs, first.sharedMs, repeat.sharedMs], [7, 5, 2])
  for (const group of [all, first, repeat]) {
    assert.equal(group.controlTokens, undefined)
    assert.equal(group.sharedTokens, undefined)
    assert.equal(group.controlMs, undefined)
    assert.equal(group.avoidedDraftMs, undefined)
    assert.equal(group.netSavedMs, undefined)
    assert.equal(group.faster, undefined)
    assert.equal(group.slower, undefined)
    assert.equal(group.tied, undefined)
  }
})

test('analysis validates input before accepting extra fields or invalid observations', () => {
  const mutations: ((value: RunReport) => void)[] = [
    value => { Object.assign(value, { extra: 'unexpected' }) },
    value => { Object.assign(value.rows[0], { extra: 'unexpected' }) },
    value => { Object.assign(value.rows[0].counts, { extra: 1 }) },
    value => { Object.assign(value.rows[0].usage!, { extra: 1 }) },
    value => { value.rows[0].searchMs = -1 },
    value => { value.rows[1].sourceId = '9999' },
  ]
  for (const mutate of mutations) {
    const value = report()
    mutate(value)
    assert.throws(() => analyzeRun(value), /Invalid session run report/)
  }
})
