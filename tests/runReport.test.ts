import assert from 'node:assert/strict'
import test from 'node:test'
import { expected, tickets } from '../src/data.ts'
import { parseRunReport, runSummary, type RunReport } from '../src/runReport.ts'

function report(model = true, full = false): RunReport {
  const input = full ? [...tickets].reverse().map(ticket => ticket.id) : ['1024', '1048']
  const first = new Map<string, string>()
  return {
    format: 'solve-once/run-v1', model, meko: false,
    rows: input.map(ticketId => {
      const issue = expected[ticketId]
      const sourceId = first.get(issue)
      if (!sourceId) first.set(issue, ticketId)
      return {
        ticketId, published: !sourceId, searchMs: 2,
        counts: { memory: sourceId ? 1 : 0, knowledge: 2, conversations: 3 },
        baselinePass: !sourceId, sharedPass: true,
        ...(!sourceId ? { writeMs: 3 } : { sourceId }),
        ...(model ? { draftMs: 4, usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 } } : {}),
      }
    }),
  }
}

test('imports only fixture pairs or full chronological replays with optional usage', () => {
  for (const model of [true, false]) for (const full of [true, false]) for (const meko of [true, false]) {
    const value = { ...report(model, full), meko }
    assert.deepEqual(parseRunReport(JSON.stringify(value)), value)
    if (model) {
      delete value.rows[0].usage
      assert.deepEqual(parseRunReport(JSON.stringify(value)), value)
    }
  }
})

test('optional scoring method and canonical UTC timestamps round-trip without altering legacy reports', () => {
  for (const metadata of [
    {}, { method: 'orbit-actions-v2' as const }, { recordedAt: '2030-01-01T00:00:00.000Z' },
    { method: 'orbit-actions-v2' as const, recordedAt: '2028-02-29T23:59:59.123Z' },
  ]) {
    const value = { ...report(), ...metadata }
    const parsed = parseRunReport(JSON.stringify(value))
    assert.deepEqual(parsed, value)
    assert.deepEqual(runSummary(parsed.rows), runSummary(value.rows))
    assert.equal(Object.hasOwn(parsed, 'method'), Object.hasOwn(metadata, 'method'))
    assert.equal(Object.hasOwn(parsed, 'recordedAt'), Object.hasOwn(metadata, 'recordedAt'))
  }
  const legacy = JSON.stringify(report())
  assert.equal(JSON.stringify(parseRunReport(legacy)), legacy)
})

test('rejects unknown methods, noncanonical dates, private metadata, and metadata in rows', () => {
  for (const method of ['orbit-actions-v1', 'orbit-actions-v3', '', null, 2, {}, []]) {
    assert.throws(() => parseRunReport(JSON.stringify({ ...report(), method })), /Invalid session run report/)
  }
  for (const recordedAt of [
    '', null, 0, {}, [], 'not a date', '2030-01-01', '2030-01-01T00:00:00Z',
    '2030-01-01T00:00:00.000+00:00', '2030-01-01T01:00:00.000+01:00',
    '2030-01-01T00:00:00.000z', '2030-01-01T00:00:00.0000Z',
    '2030-02-29T00:00:00.000Z', '2030-04-31T00:00:00.000Z', '2030-01-01T24:00:00.000Z',
    '2030-13-01T00:00:00.000Z', '2030-01-01T00:00:60.000Z',
    ' 2030-01-01T00:00:00.000Z', '2030-01-01T00:00:00.000Z\n',
  ]) assert.throws(() => parseRunReport(JSON.stringify({ ...report(), recordedAt })), /Invalid session run report/)
  for (const metadata of [{ provider: 'PRIVATE_PROVIDER' }, { prompt: 'PRIVATE_PROMPT' }, { config: { key: 'PRIVATE_KEY' } }]) {
    assert.throws(() => parseRunReport(JSON.stringify({ ...report(), ...metadata })), /Invalid session run report/)
  }
  const rowMetadata = report()
  Object.assign(rowMetadata.rows[0], { method: 'orbit-actions-v2' })
  assert.throws(() => parseRunReport(JSON.stringify(rowMetadata)), /Invalid session run report/)
})

test('rejects unsafe token, bucket-count, and timing totals in imports and direct summaries', () => {
  const values: RunReport[] = []
  const tokens = report()
  tokens.rows[0].usage = { inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 0, totalTokens: Number.MAX_SAFE_INTEGER }
  values.push(tokens)
  const buckets = report()
  buckets.rows[0].counts.knowledge = Number.MAX_SAFE_INTEGER
  values.push(buckets)
  const times = report()
  times.rows[0].searchMs = Number.MAX_SAFE_INTEGER
  values.push(times)
  const infiniteTime = report()
  infiniteTime.rows[0].searchMs = Number.MAX_VALUE
  values.push(infiniteTime)
  for (const value of values) {
    assert.throws(() => parseRunReport(JSON.stringify(value)), /Invalid session run report/)
    assert.throws(() => runSummary(value.rows), /Invalid session run report/)
  }
})

test('accepts exact safe totals and keeps fractional timing summaries finite', () => {
  const value = report()
  value.rows[0].usage = { inputTokens: Number.MAX_SAFE_INTEGER - 10, outputTokens: 0, totalTokens: Number.MAX_SAFE_INTEGER - 10 }
  value.rows[0].searchMs = 0.125
  value.rows[1].searchMs = 0.375
  const parsed = parseRunReport(JSON.stringify(value))
  const summary = runSummary(parsed.rows)
  assert.equal(summary.baselineTokens, Number.MAX_SAFE_INTEGER)
  assert.equal(summary.avgSearchMs, 0.25)
  assert.equal(Number.isSafeInteger(summary.sharedTokens), true)
  const zero = report(false)
  for (const row of zero.rows) { row.counts = { memory: row.sourceId ? 1 : 0, knowledge: 0, conversations: 0 }; row.searchMs = 0; if (row.writeMs !== undefined) row.writeMs = 0 }
  zero.rows[0].counts.knowledge = Number.MAX_SAFE_INTEGER - 1
  assert.equal(runSummary(parseRunReport(JSON.stringify(zero)).rows).avgSearchMs, 0)
})

test('enforces the 128 KiB byte and character limits', () => {
  const value = report()
  const raw = JSON.stringify(value).padEnd(128 * 1024, ' ')
  assert.deepEqual(parseRunReport(raw), value)
  assert.throws(() => parseRunReport(raw + ' '), /Invalid session run report/)
  assert.throws(() => parseRunReport(JSON.stringify({ text: '€'.repeat(50_000) })), /Invalid session run report/)
  for (const raw of ['', '{', 'null', '[]', '{}']) assert.throws(() => parseRunReport(raw), /Invalid session run report/)
})

test('round-trips optional reasoning usage without changing legacy reports or summary totals', () => {
  for (const full of [false, true]) {
    const value = report(true, full)
    const legacy = JSON.stringify(value)
    const summary = runSummary(value.rows)
    assert.equal(JSON.stringify(parseRunReport(legacy)), legacy)
    assert.equal(Object.hasOwn(parseRunReport(legacy).rows[0].usage!, 'reasoningTokens'), false)
    for (const reasoningTokens of [0, 1, 2]) {
      value.rows[0].usage!.reasoningTokens = reasoningTokens
      const raw = JSON.stringify(value)
      const parsed = parseRunReport(raw)
      assert.deepEqual(parsed, value)
      assert.equal(JSON.stringify(parsed), raw)
      assert.deepEqual(runSummary(parsed.rows), summary)
    }
  }
})

const mutations: [string, (value: RunReport) => void][] = [
  ['unknown format', value => { Object.assign(value, { format: 'other' }) }],
  ['extra report text', value => { Object.assign(value, { text: 'External text' }) }],
  ['nonboolean model', value => { Object.assign(value, { model: 'yes' }) }],
  ['nonboolean Meko', value => { Object.assign(value, { meko: 1 }) }],
  ['unexpected rows shape', value => { Object.assign(value, { rows: {} }) }],
  ['wrong order', value => { value.rows.reverse() }],
  ['incomplete pair', value => { value.rows.pop() }],
  ['missing required field', value => { delete (value.rows[0] as Partial<typeof value.rows[0]>).baselinePass }],
  ['extra row text', value => { Object.assign(value.rows[0], { response: 'External text' }) }],
  ['invented ticket ID', value => { value.rows[0].ticketId = '<script>' }],
  ['first not published', value => { value.rows[0].published = false }],
  ['first without write timing', value => { delete value.rows[0].writeMs }],
  ['repeat published again', value => { value.rows[1].published = true }],
  ['repeat with write timing', value => { value.rows[1].writeMs = 1 }],
  ['first claiming a source', value => { value.rows[0].sourceId = '1024' }],
  ['wrong source', value => { value.rows[1].sourceId = '1048' }],
  ['source without memory results', value => { value.rows[1].counts.memory = 0 }],
  ['source without shared pass', value => { value.rows[1].sharedPass = false }],
  ['miss with different scores', value => { delete value.rows[1].sourceId }],
  ['nonboolean score', value => { Object.assign(value.rows[0], { baselinePass: 1 }) }],
  ['nonboolean publication', value => { Object.assign(value.rows[0], { published: 'yes' }) }],
  ['missing model draft', value => { delete value.rows[0].draftMs }],
  ['draft without model', value => { value.model = false }],
  ['guide match without draft', value => { value.rows[0].matchedGuide = true; delete value.rows[0].draftMs }],
  ['null usage', value => { Object.assign(value.rows[0], { usage: null }) }],
  ['partial usage', value => { Object.assign(value.rows[0], { usage: { totalTokens: 10 } }) }],
  ['unknown usage field', value => { Object.assign(value.rows[0].usage!, { model: 'External text' }) }],
  ['inconsistent usage total', value => { value.rows[0].usage!.totalTokens++ }],
  ['reasoning usage greater than output', value => { Object.assign(value.rows[0].usage!, { reasoningTokens: 3 }) }],
  ['extra usage field alongside reasoning', value => { Object.assign(value.rows[0].usage!, { reasoningTokens: 1, provider: 'External text' }) }],
  ['unknown count field', value => { Object.assign(value.rows[0].counts, { errors: 0 }) }],
  ['missing source bucket count', value => { delete (value.rows[0].counts as Partial<RunReport['rows'][number]['counts']>).knowledge }],
]

test('round-trips recorded guide matches without inferring missing flags or changing summaries', () => {
  for (const full of [false, true]) {
    const value = report(true, full)
    const summary = runSummary(value.rows)
    assert.equal(Object.hasOwn(parseRunReport(JSON.stringify(value)).rows[0], 'matchedGuide'), false)
    for (const matchedGuide of [true, false]) {
      value.rows[0].matchedGuide = matchedGuide
      value.rows[1].matchedGuide = !matchedGuide
      const raw = JSON.stringify(value)
      const parsed = parseRunReport(raw)
      assert.deepEqual(parsed, value)
      assert.equal(JSON.stringify(parsed), raw)
      assert.deepEqual(runSummary(parsed.rows), summary)
    }
    delete value.rows[1].matchedGuide
    const partial = parseRunReport(JSON.stringify(value))
    assert.equal(Object.hasOwn(partial.rows[1], 'matchedGuide'), false)
  }
})

test('rejects guide matches in guide-only reports and nonboolean observations', () => {
  for (const matchedGuide of [true, false]) {
    const local = report(false)
    local.rows[0].matchedGuide = matchedGuide
    assert.throws(() => parseRunReport(JSON.stringify(local)), /Invalid session run report/)
  }
  for (const matchedGuide of [null, 0, 1, 'true', {}, []]) {
    const value = report()
    Object.assign(value.rows[0], { matchedGuide })
    assert.throws(() => parseRunReport(JSON.stringify(value)), /Invalid session run report/)
  }
})

for (const field of ['searchMs', 'writeMs', 'draftMs']) {
  for (const number of [-1, Infinity, NaN, '1', null]) mutations.push([
    `invalid ${field} ${number}`, value => { Object.assign(value.rows[0], { [field]: number }) },
  ])
}
for (const field of ['memory', 'knowledge', 'conversations']) {
  for (const number of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '1']) mutations.push([
    `invalid ${field} count ${number}`, value => { Object.assign(value.rows[0].counts, { [field]: number }) },
  ])
}
for (const field of ['inputTokens', 'outputTokens', 'totalTokens', 'reasoningTokens']) {
  for (const number of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '1', null]) mutations.push([
    `invalid ${field} usage ${number}`, value => { Object.assign(value.rows[0].usage!, { [field]: number }) },
  ])
}
for (const [label, mutate] of mutations) test(`rejects ${label}`, () => {
  const value = report()
  mutate(value)
  assert.throws(() => parseRunReport(JSON.stringify(value)), /Invalid session run report/)
})

test('rejects wrong-family and later-repeat sources in full reports', () => {
  const value = report(true, true)
  const repeat = value.rows.find(row => row.sourceId)!
  const other = value.rows.find(row => expected[row.ticketId] !== expected[repeat.ticketId])!
  repeat.sourceId = other.ticketId
  assert.throws(() => parseRunReport(JSON.stringify(value)))
  const later = report(true, true)
  const family = later.rows.filter(row => expected[row.ticketId] === expected[later.rows[0].ticketId])
  family[2].sourceId = family[1].ticketId
  assert.throws(() => parseRunReport(JSON.stringify(later)))
})

test('a miss shares one draft and local runs never claim model timing or usage', () => {
  const miss = report()
  delete miss.rows[1].sourceId
  miss.rows[1].sharedPass = miss.rows[1].baselinePass
  assert.deepEqual(parseRunReport(JSON.stringify(miss)), miss)
  const local = report(false)
  local.rows[0].usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
  assert.throws(() => parseRunReport(JSON.stringify(local)))
})

test('summary counts real drafts separately from simulated calls avoided on hits', () => {
  const rows = report().rows
  rows[0].searchMs = 2
  rows[1].searchMs = 6
  rows[1].usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 }
  assert.deepEqual(runSummary(rows), {
    tickets: 2, searches: 2, writes: 1, hits: 1, crossAgent: 1, avoidedCalls: 1,
    baselinePass: 1, sharedPass: 2, baselineTokens: 25, sharedTokens: 10, actualCalls: 2, avgSearchMs: 4,
  })
  assert.equal(runSummary([rows[1]]).actualCalls, 1)
  assert.equal(runSummary([rows[1]]).sharedTokens, 0)
  delete rows[1].sourceId
  rows[1].sharedPass = rows[1].baselinePass
  assert.equal(runSummary(rows).avoidedCalls, 0)
  assert.equal(runSummary(rows).sharedTokens, 25)
})

test('summary omits token totals when usage is unknown or there is no model', () => {
  for (const value of [report(false), report()]) {
    if (value.model) delete value.rows[1].usage
    const summary = runSummary(value.rows)
    assert.equal(Object.hasOwn(summary, 'baselineTokens'), false)
    assert.equal(Object.hasOwn(summary, 'sharedTokens'), false)
    assert.equal(summary.actualCalls, value.model ? 2 : 0)
    assert.equal(summary.avoidedCalls, value.model ? 1 : 0)
  }
  assert.deepEqual(runSummary([]), {
    tickets: 0, searches: 0, writes: 0, hits: 0, crossAgent: 0, avoidedCalls: 0,
    baselinePass: 0, sharedPass: 0, actualCalls: 0, avgSearchMs: 0,
  })
  const summary = runSummary(report(true, true).rows)
  assert.equal(summary.writes, 12)
  assert.equal(summary.hits, 24)
  assert.equal(summary.crossAgent, 12)
  assert.equal(summary.actualCalls, 36)
  assert.equal(summary.avoidedCalls, 24)
})
