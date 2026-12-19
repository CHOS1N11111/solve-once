import assert from 'node:assert/strict'
import test from 'node:test'
import { createTransferReport, parseTransferReport, transferRows, type TransferReport } from '../src/transferReport.ts'
import { runTransferStudy, summarizeTransfer } from '../src/transferStudy.ts'

const rows = await runTransferStudy()
const report = createTransferReport(rows)
const raw = JSON.stringify(report)

test('transfer reports round-trip all fixed identities and observed outcomes without carrying text', () => {
  assert.deepEqual(parseTransferReport(raw), report)
  const restored = transferRows(report)
  assert.equal(restored.length, 48)
  assert.deepEqual(restored.map(({ reason: _reason, ...row }) => row), rows.map(({ reason: _reason, ...row }) => row))
  assert.deepEqual(summarizeTransfer(restored), summarizeTransfer(rows))
  assert.deepEqual(Object.keys(report), ['format', 'fixture', 'rows'])
  assert.deepEqual(Object.keys(report.rows[0]), ['scenarioId', 'phase', 'guide', 'raw', 'verified'])
  for (const row of rows) {
    assert.equal(raw.includes(row.query), false)
    assert.equal(raw.includes(row.title), false)
    assert.equal(raw.includes(row.reason), false)
  }
  const privateReason = rows.map(row => ({ ...row, reason: 'A private reviewer note must stay local.' }))
  assert.deepEqual(createTransferReport(privateReason), report)
  assert.equal(JSON.stringify(createTransferReport(privateReason)).includes('private reviewer'), false)
})

test('reported failures and surprising observations survive import and change the recomputed summary', () => {
  const altered = structuredClone(report)
  altered.rows[12].verified = 'unsafe'
  altered.rows[24].verified = 'correct'
  altered.rows[0].raw = 'unsafe'
  const imported = parseTransferReport(JSON.stringify(altered))
  assert.deepEqual(imported, altered)
  const restored = transferRows(imported)
  assert.equal(restored[12].verified, 'unsafe')
  assert.equal(restored[24].verified, 'correct')
  const totals = summarizeTransfer(restored)
  assert.equal(totals.verified.correctReuse, 11)
  assert.equal(totals.verified.unsafe, 1)
  assert.equal(totals.verified.handled, 46)
  assert.equal(totals.raw.unsafe, 25)
  assert.deepEqual(createTransferReport(restored), altered)
})

test('transfer reports reject malformed JSON, unversioned fixtures, text and aggregate fields', () => {
  for (const input of ['', '{', 'null', '[]', '{}', ' '.repeat(32 * 1024 + 1)]) {
    assert.throws(() => parseTransferReport(input), /Invalid transfer report/)
  }
  const mutations: ((value: Record<string, any>) => void)[] = [
    value => { value.format = 'solve-once/run-v1' },
    value => { value.fixture = 'specialist-48-v2' },
    value => { delete value.fixture },
    value => { value.summary = { handled: 48 } },
    value => { value.privateText = 'not allowed' },
    value => { value.rows = {} },
    value => { value.rows = [] },
    value => { value.rows.pop() },
    value => { value.rows.push(value.rows[0]) },
    value => { value.rows.reverse() },
    value => { value.rows[1] = value.rows[0] },
    value => { value.rows[0].scenarioId = 'unknown' },
    value => { value.rows[0].phase = 'repeat' },
    value => { value.rows[0].ticketId = '2101' },
    value => { value.rows[0].query = 'private text' },
    value => { value.rows[0].reason = 'private text' },
    value => { value.rows[0].summary = {} },
    value => { delete value.rows[0].raw },
    value => { value.rows[0].guide = null },
    value => { value.rows[0].raw = true },
    value => { value.rows[0].verified = 1 },
    value => { value.rows[0].verified = 'passed' },
    value => { value.rows[0].verified = ['correct'] },
  ]
  for (const mutate of mutations) {
    const altered = structuredClone(report)
    mutate(altered)
    assert.throws(() => parseTransferReport(JSON.stringify(altered)), /Invalid transfer report/)
    assert.throws(() => transferRows(altered), /Invalid transfer report/)
  }
})

test('transfer report creation checks fixture identities and excludes unknown fields', () => {
  const mutations: ((value: typeof rows) => void)[] = [
    value => { value.pop() },
    value => { value.reverse() },
    value => { value[0].ticketId = '9999' },
    value => { value[0].query += ' changed' },
    value => { value[0].title += ' changed' },
    value => { value[0].expected = 'answer' },
    value => { value[0].phase = 'repeat' },
    value => { Object.assign(value[0], { privateText: 'never export' }) },
    value => { Object.assign(value[0], { verified: Infinity }) },
  ]
  for (const mutate of mutations) {
    const altered = structuredClone(rows)
    mutate(altered)
    assert.throws(() => createTransferReport(altered), /Invalid transfer report/)
  }
})

test('transfer imports enforce the byte limit and return independent copies', () => {
  const padded = raw.padEnd(32 * 1024, ' ')
  assert.deepEqual(parseTransferReport(padded), report)
  assert.throws(() => parseTransferReport(padded + ' '), /Invalid transfer report/)
  assert.throws(() => parseTransferReport(raw + '\u2003'.repeat(11_000)), /Invalid transfer report/)
  const restored = transferRows(report)
  restored[0].guide = 'unsafe'
  assert.equal(report.rows[0].guide, 'held')
  const changed: TransferReport = structuredClone(report)
  changed.rows[0].guide = 'unsafe'
  assert.equal(parseTransferReport(raw).rows[0].guide, 'held')
})
