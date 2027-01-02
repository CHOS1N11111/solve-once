import assert from 'node:assert/strict'
import test from 'node:test'
import { expected, tickets } from '../src/data.ts'
import { replayCsv, replayMetrics, sharedTime } from '../src/replayMetrics.ts'
import { parseRunReport, type RunReport } from '../src/runReport.ts'

function report(model = true, full = false): RunReport {
  const first = new Map<string, string>()
  const input = full ? [...tickets].reverse().map(ticket => ticket.id) : ['1024', '1048']
  return {
    format: 'solve-once/run-v1', model, meko: false,
    rows: input.map((ticketId, index) => {
      const sourceId = first.get(expected[ticketId])
      if (!sourceId) first.set(expected[ticketId], ticketId)
      return {
        ticketId, published: !sourceId, searchMs: index + 1,
        counts: { memory: sourceId ? 1 : 0, knowledge: 0, conversations: 0 },
        baselinePass: !sourceId, sharedPass: true,
        ...(sourceId ? { sourceId } : { writeMs: 3 }),
        ...(model ? { draftMs: 10, usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10, reasoningTokens: 1 } } : {}),
      }
    }),
  }
}
function csvRows(value: RunReport) {
  const [header, ...lines] = replayCsv(value).trimEnd().split('\r\n').map(line => line.split(','))
  return lines.map(line => {
    assert.equal(line.length, header.length)
    return Object.fromEntries(header.map((column, index) => [column, line[index]]))
  })
}

test('shared latency counts search and writes but excludes control-only generation on verified hits', () => {
  const value = report()
  assert.equal(sharedTime(value.rows[0]), 14)
  assert.equal(sharedTime(value.rows[1]), 2)
  assert.deepEqual(replayMetrics(value), {
    first: { count: 1, searches: 1, writes: 1, calls: 1, avgMs: 14, avgControlMs: 10, p90Ms: 14, avgOps: 3, avgTokens: 10 },
    repeat: { count: 1, searches: 1, writes: 0, calls: 0, avgMs: 2, avgControlMs: 10, p90Ms: 2, avgOps: 1, avgTokens: 0 },
    all: { count: 2, searches: 2, writes: 1, calls: 1, avgMs: 8, avgControlMs: 10, p90Ms: 12.8, avgOps: 2, avgTokens: 5 },
  })
})

test('p90 interpolates individual ticket latencies within the selected group without mixing phases', () => {
  const value = report(true, true)
  const before = structuredClone(value)
  const metrics = replayMetrics(value)
  for (const [name, rows] of [
    ['first', value.rows.filter(row => row.published)],
    ['repeat', value.rows.filter(row => !row.published)],
    ['all', value.rows],
  ] as const) {
    const sorted = rows.map(row => row.searchMs + (row.published ? 13 : 0)).sort((a, b) => a - b)
    const position = (rows.length - 1) * 0.9
    const expectedP90 = sorted[Math.floor(position)] * (1 - position % 1) + sorted[Math.ceil(position)] * (position % 1)
    assert.ok(Math.abs(metrics[name].p90Ms! - expectedP90) < 1e-12)
    assert.equal(metrics[name].count, rows.length)
  }
  assert.equal(metrics.all.calls, 12)
  assert.equal(metrics.repeat.calls, 0)
  assert.deepEqual(value, before)
})

test('paired times expose first-ticket overhead even when reuse speeds up the repeat', () => {
  const value = report()
  value.rows[0].draftMs = 30
  value.rows[1].draftMs = 5
  const { first, repeat, all } = replayMetrics(value)
  assert.deepEqual([first.avgControlMs, first.avgMs], [30, 34])
  assert.deepEqual([repeat.avgControlMs, repeat.avgMs], [5, 2])
  assert.deepEqual([all.avgControlMs, all.avgMs], [17.5, 18])
  const guide = replayMetrics(report(false))
  for (const group of Object.values(guide)) assert.equal(group.avgControlMs, undefined)
})

test('a repeat miss consumes a shared generation and missing shared usage stays unavailable', () => {
  const value = report()
  delete value.rows[1].sourceId
  value.rows[1].sharedPass = value.rows[1].baselinePass
  assert.deepEqual(parseRunReport(JSON.stringify(value)), value)
  const known = replayMetrics(value)
  assert.equal(known.repeat.calls, 1)
  assert.equal(known.repeat.avgMs, 12)
  assert.equal(known.repeat.avgControlMs, 10)
  assert.equal(known.repeat.avgOps, 2)
  assert.equal(known.repeat.avgTokens, 10)
  delete value.rows[1].usage
  const unknown = replayMetrics(value)
  assert.equal(unknown.first.avgTokens, 10)
  assert.equal(Object.hasOwn(unknown.repeat, 'avgTokens'), false)
  assert.equal(Object.hasOwn(unknown.all, 'avgTokens'), false)
})

test('missing control-only usage does not hide known shared tokens or invent guide token observations', () => {
  const value = report()
  delete value.rows[1].usage
  assert.equal(replayMetrics(value).all.avgTokens, 5)
  assert.equal(replayMetrics(value).repeat.avgTokens, 0)
  const guide = replayMetrics(report(false))
  for (const group of Object.values(guide)) {
    assert.equal(Object.hasOwn(group, 'avgTokens'), false)
    assert.equal(group.calls, 0)
  }
  assert.equal(guide.first.avgMs, 4)
  assert.equal(guide.repeat.avgMs, 2)
})

test('empty groups omit every average and percentile instead of displaying zero measurements', () => {
  const empty = { count: 0, searches: 0, writes: 0, calls: 0 }
  assert.deepEqual(replayMetrics({ ...report(), rows: [] }), { first: empty, repeat: empty, all: empty })
  const firstOnly = replayMetrics({ ...report(), rows: report().rows.slice(0, 1) })
  assert.deepEqual(firstOnly.repeat, empty)
})

test('CSV distinguishes common drafts, control-only calls, recorded usage and both checks per fixture ticket', () => {
  const value = report()
  value.rows[0].matchedGuide = true
  const [first, repeat] = csvRows(value)
  assert.equal(first.ticket, '1024')
  assert.equal(first.agent, tickets.find(ticket => ticket.id === '1024')!.agent)
  assert.equal(first.phase, 'first')
  assert.equal(first.source, '')
  assert.equal(first.shared_ms, '14')
  assert.equal(first.control_ms, '10')
  assert.equal(first.shared_calls, '1')
  assert.equal(first.control_calls, '1')
  assert.equal(first.control_only_calls, '0')
  assert.equal(first.actual_calls, '1')
  assert.equal(first.shared_tokens, '10')
  assert.equal(first.control_tokens, '10')
  assert.equal(first.shared_input_tokens, '8')
  assert.equal(first.shared_output_tokens, '2')
  assert.equal(first.shared_reasoning_tokens, '1')
  assert.equal(first.matched_guide, 'true')
  assert.equal(first.shared_operations, '3')
  assert.equal(first.control_operations, '1')
  assert.equal(first.saved_ms, '-4')
  assert.equal(first.cross_agent, '')
  assert.equal(repeat.source, '1024')
  assert.equal(repeat.phase, 'repeat')
  assert.equal(repeat.shared_ms, '2')
  assert.equal(repeat.shared_calls, '0')
  assert.equal(repeat.control_only_calls, '1')
  assert.equal(repeat.actual_calls, '1')
  assert.equal(repeat.shared_tokens, '0')
  assert.equal(repeat.control_tokens, '10')
  assert.equal(repeat.shared_check, 'pass')
  assert.equal(repeat.control_check, 'fail')
  assert.equal(repeat.matched_guide, '')
  assert.equal(repeat.write_ms, '')
  assert.equal(repeat.shared_operations, '1')
  assert.equal(repeat.control_operations, '1')
  assert.equal(repeat.saved_ms, '8')
  assert.equal(repeat.cross_agent, 'true')
})

test('CSV leaves guide and unavailable usage cells blank while recording actual verified skips as zero', () => {
  const value = report()
  delete value.rows[0].usage!.reasoningTokens
  delete value.rows[1].usage
  const [first, repeat] = csvRows(value)
  assert.equal(first.shared_reasoning_tokens, '')
  assert.equal(first.control_reasoning_tokens, '')
  assert.equal(repeat.control_tokens, '')
  assert.equal(repeat.control_input_tokens, '')
  assert.equal(repeat.control_reasoning_tokens, '')
  assert.equal(repeat.shared_tokens, '0')
  delete value.rows[1].sourceId
  value.rows[1].sharedPass = value.rows[1].baselinePass
  const miss = csvRows(value)[1]
  assert.equal(miss.shared_calls, '1')
  assert.equal(miss.control_only_calls, '0')
  assert.equal(miss.shared_tokens, '')
  assert.equal(miss.shared_operations, '2')
  assert.equal(miss.control_operations, '1')
  assert.equal(miss.saved_ms, '-2')
  assert.equal(miss.cross_agent, '')
  for (const [index, row] of csvRows(report(false)).entries()) {
    assert.equal(row.shared_tokens, '')
    assert.equal(row.control_tokens, '')
    assert.equal(row.shared_input_tokens, '')
    assert.equal(row.control_ms, '')
    assert.equal(row.actual_calls, '0')
    assert.equal(row.shared_operations, index === 0 ? '2' : '1')
    assert.equal(row.control_operations, '')
    assert.equal(row.saved_ms, '')
    assert.equal(row.cross_agent, index === 0 ? '' : 'true')
  }
})

test('CSV appends operation, paired time and cross-agent columns without rounding measurements', () => {
  const value = report()
  value.rows[0].searchMs = 0.125
  value.rows[0].writeMs = 0.25
  value.rows[0].draftMs = 10.5
  value.rows[1].searchMs = 0.125
  value.rows[1].draftMs = 10.5
  const header = replayCsv(value).split('\r\n')[0].split(',')
  assert.deepEqual(header.slice(-4), ['shared_operations', 'control_operations', 'saved_ms', 'cross_agent'])
  assert.equal(header[header.length - 5], 'matched_guide')
  const [first, repeat] = csvRows(value)
  assert.equal(first.shared_ms, '10.875')
  assert.equal(first.control_ms, '10.5')
  assert.equal(first.saved_ms, '-0.375')
  assert.equal(repeat.saved_ms, '10.375')
})

test('full CSV preserves all 36 tickets and distinguishes same-agent, cross-agent and first encounters', () => {
  for (const model of [true, false]) {
    const rows = csvRows(report(model, true))
    assert.equal(rows.length, 36)
    assert.equal(rows.filter(row => row.cross_agent === '').length, 12)
    assert.equal(rows.filter(row => row.cross_agent === 'false').length, 12)
    assert.equal(rows.filter(row => row.cross_agent === 'true').length, 12)
    assert.equal(rows.reduce((total, row) => total + Number(row.shared_operations), 0), model ? 60 : 48)
    if (model) {
      assert.equal(rows.reduce((total, row) => total + Number(row.control_operations), 0), 36)
      assert.equal(rows.reduce((total, row) => total + Number(row.saved_ms), 0), -462)
    } else {
      assert.ok(rows.every(row => row.control_operations === '' && row.saved_ms === ''))
    }
  }
})

test('CSV revalidates reports and rejects private fields, forged identities, versions and unsafe numbers', () => {
  const mutations: ((value: RunReport) => void)[] = [
    value => { Object.assign(value, { prompt: '=HYPERLINK("private")' }) },
    value => { Object.assign(value.rows[0], { privateText: 'not exportable' }) },
    value => { Object.assign(value.rows[0], { shared_operations: 3 }) },
    value => { value.rows[0].ticketId = '=1+1' },
    value => { Object.assign(value, { method: 'untrusted' }) },
    value => { value.rows[0].usage!.totalTokens = Number.MAX_SAFE_INTEGER + 1 },
    value => { value.rows[0].searchMs = Number.MAX_VALUE },
    value => { value.rows.reverse() },
  ]
  for (const mutate of mutations) {
    const value = report()
    mutate(value)
    assert.throws(() => replayCsv(value), /Invalid session run report/)
  }
  const csv = replayCsv(report(true, true))
  assert.equal(csv.split('\r\n').length, 38)
  assert.equal(csv.includes('Support request'), false)
  assert.equal(csv.includes('undefined'), false)
  assert.equal(csv.includes('NaN'), false)
  assert.equal(csv.includes('Infinity'), false)
})
