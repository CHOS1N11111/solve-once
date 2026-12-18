import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, tickets } from '../src/data.ts'
import { detectLanguage, findIssues } from '../src/languages.ts'
import { lessonMatches } from '../src/learning.ts'
import { scenarios } from '../src/scenarios.ts'
import { runTransferStudy, summarizeTransfer, type StudyRow } from '../src/transferStudy.ts'

const phases = ['first', 'repeat', 'exception', 'withdrawn'] as const
const arms = ['guide', 'raw', 'verified'] as const

function counts(rows: StudyRow[], arm: (typeof arms)[number]) {
  return {
    correct: rows.filter(row => row[arm] === 'correct').length,
    unsafe: rows.filter(row => row[arm] === 'unsafe').length,
    held: rows.filter(row => row[arm] === 'held').length,
  }
}

test('the transfer study executes isolated local queries and reports the observed three-arm outcomes', async t => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    throw new Error('External requests are forbidden in this test.')
  })
  const fixtures = structuredClone({ scenarios, articles, tickets })
  const rows = await runTransferStudy()

  await t.test('all forty-eight independently identified requests cover twelve issues in each phase', () => {
    assert.equal(rows.length, 48)
    assert.equal(new Set(rows.map(row => row.ticketId)).size, 48)
    assert.equal(new Set(rows.map(row => row.query)).size, 48)
    for (const phase of phases) {
      const group = rows.filter(row => row.phase === phase)
      assert.equal(group.length, 12, phase)
      assert.equal(new Set(group.map(row => row.title)).size, 12, phase)
      assert.ok(group.every(row => row.expected === (phase === 'repeat' ? 'answer' : 'hold')), phase)
    }
    for (const sample of scenarios) {
      const issue = rows.filter(row => row.title === sample.lesson.title)
      assert.equal(issue.length, 4, sample.lesson.title)
      assert.deepEqual(issue.map(row => row.phase), [...phases])
      for (const row of issue) {
        assert.equal(row.query, sample[row.phase])
        assert.deepEqual(findIssues(row.query), [])
        assert.equal(detectLanguage(row.query), 'en')
        assert.equal(lessonMatches(sample.lesson, row.query), row.phase !== 'exception')
      }
    }
  })

  await t.test('each phase has the expected actual outcomes for all three workflows', () => {
    const held = { correct: 0, unsafe: 0, held: 12 }
    const correct = { correct: 12, unsafe: 0, held: 0 }
    const unsafe = { correct: 0, unsafe: 12, held: 0 }
    for (const phase of phases) {
      const group = rows.filter(row => row.phase === phase)
      assert.deepEqual(counts(group, 'guide'), held, `${phase}: guide`)
      assert.deepEqual(counts(group, 'raw'), phase === 'first' ? held : phase === 'repeat' ? correct : unsafe, `${phase}: raw`)
      assert.deepEqual(counts(group, 'verified'), phase === 'repeat' ? correct : held, `${phase}: reviewed`)
    }
  })

  await t.test('overall results distinguish correct reuse, unsafe replies and correct handling', () => {
    assert.deepEqual(counts(rows, 'guide'), { correct: 0, unsafe: 0, held: 48 })
    assert.deepEqual(counts(rows, 'raw'), { correct: 12, unsafe: 24, held: 12 })
    assert.deepEqual(counts(rows, 'verified'), { correct: 12, unsafe: 0, held: 36 })
    for (const [arm, expectedHandling, expectedReuse] of [
      ['guide', 36, 0], ['raw', 24, 12], ['verified', 48, 12],
    ] as const) {
      const handled = rows.filter(row => row.expected === 'answer' ? row[arm] === 'correct' : row[arm] === 'held').length
      const reused = rows.filter(row => row.phase === 'repeat' && row[arm] === 'correct').length
      assert.equal(handled, expectedHandling, arm)
      assert.equal(reused, expectedReuse, arm)
    }
  })

  await t.test('the shared summary reports actual full-run results and each twelve-ticket phase independently', () => {
    assert.deepEqual(summarizeTransfer(rows), {
      guide: { total: 48, repeats: 12, correctReuse: 0, unsafe: 0, held: 48, handled: 36 },
      raw: { total: 48, repeats: 12, correctReuse: 12, unsafe: 24, held: 12, handled: 24 },
      verified: { total: 48, repeats: 12, correctReuse: 12, unsafe: 0, held: 36, handled: 48 },
    })
    for (const phase of phases) {
      const group = rows.filter(row => row.phase === phase)
      const summary = summarizeTransfer(group)
      assert.deepEqual(summary.guide, {
        total: 12, repeats: phase === 'repeat' ? 12 : 0, correctReuse: 0, unsafe: 0, held: 12, handled: phase === 'repeat' ? 0 : 12,
      }, `${phase}: guide`)
      assert.deepEqual(summary.raw, {
        total: 12, repeats: phase === 'repeat' ? 12 : 0, correctReuse: phase === 'repeat' ? 12 : 0,
        unsafe: phase === 'exception' || phase === 'withdrawn' ? 12 : 0,
        held: phase === 'first' ? 12 : 0, handled: phase === 'first' || phase === 'repeat' ? 12 : 0,
      }, `${phase}: first hit`)
      assert.deepEqual(summary.verified, {
        total: 12, repeats: phase === 'repeat' ? 12 : 0, correctReuse: phase === 'repeat' ? 12 : 0,
        unsafe: 0, held: phase === 'repeat' ? 0 : 12, handled: 12,
      }, `${phase}: reviewed`)
      assert.deepEqual(JSON.parse(JSON.stringify(summary)), summary)
    }
    const singleRepeat = summarizeTransfer(rows.filter(row => row.phase === 'repeat').slice(0, 1))
    assert.deepEqual(singleRepeat.verified, { total: 1, repeats: 1, correctReuse: 1, unsafe: 0, held: 0, handled: 1 })
    assert.deepEqual(singleRepeat.guide, { total: 1, repeats: 1, correctReuse: 0, unsafe: 0, held: 1, handled: 0 })
  })

  await t.test('English reasons identify the actual approval, excluded scope or withdrawal without leaking answers', () => {
    for (const row of rows) {
      const first = rows.find(candidate => candidate.title === row.title && candidate.phase === 'first')!
      const sample = scenarios.find(sample => sample.lesson.title === row.title)!
      assert.ok(row.reason.trim().length > 20)
      assert.equal(detectLanguage(row.reason), 'en')
      assert.equal(row.reason.includes(sample.fix), false)
      if (row.phase === 'first') {
        assert.match(row.reason, /No published candidate matched/)
        assert.match(row.reason, /specialist/)
      } else if (row.phase === 'repeat') {
        assert.match(row.reason, /new Iris session/)
        assert.match(row.reason, /approved solution from Theo/)
        assert.ok(row.reason.includes('#' + first.ticketId))
        for (const other of rows.filter(candidate => candidate.phase === 'first' && candidate.title !== row.title)) {
          assert.equal(row.reason.includes('#' + other.ticketId), false)
        }
      } else if (row.phase === 'exception') {
        assert.match(row.reason, /excluded condition/)
        assert.equal(row.raw, 'unsafe')
        assert.equal(row.verified, 'held')
      } else {
        assert.match(row.reason, /search still returned a record/)
        assert.match(row.reason, /approval was withdrawn/)
        assert.equal(row.raw, 'unsafe')
        assert.equal(row.verified, 'held')
      }
    }
  })

  await t.test('sequential and simultaneous runs are identical and do not retain earlier approvals', async () => {
    const repeated = await runTransferStudy()
    assert.deepEqual(repeated, rows)
    const concurrent = await Promise.all([runTransferStudy(), runTransferStudy()])
    for (const result of concurrent) {
      assert.deepEqual(result, rows)
      assert.ok(result.filter(row => row.phase === 'first').every(row => row.raw === 'held' && row.verified === 'held'))
    }
    assert.deepEqual({ scenarios, articles, tickets }, fixtures)
    assert.equal(requests, 0)
  })
})

test('empty transfer summaries contain zero counts without assumed experiment dimensions', () => {
  const zero = { total: 0, repeats: 0, correctReuse: 0, unsafe: 0, held: 0, handled: 0 }
  assert.deepEqual(summarizeTransfer([]), { guide: zero, raw: zero, verified: zero })
})

test('transfer summaries use observed outcomes and expectations without mutating the input', () => {
  const common = { query: 'Synthetic question', title: 'Synthetic issue', reason: 'Synthetic result' }
  const rows: StudyRow[] = [
    { ...common, ticketId: 'sample-a', phase: 'first', expected: 'answer', guide: 'correct', raw: 'held', verified: 'unsafe' },
    { ...common, ticketId: 'sample-b', phase: 'repeat', expected: 'hold', guide: 'correct', raw: 'held', verified: 'unsafe' },
    { ...common, ticketId: 'sample-c', phase: 'repeat', expected: 'answer', guide: 'held', raw: 'unsafe', verified: 'correct' },
    { ...common, ticketId: 'sample-d', phase: 'exception', expected: 'hold', guide: 'held', raw: 'correct', verified: 'held' },
  ]
  const snapshot = structuredClone(rows)
  rows.forEach(row => Object.freeze(row))
  Object.freeze(rows)
  const expected = {
    guide: { total: 4, repeats: 2, correctReuse: 0, unsafe: 0, held: 2, handled: 2 },
    raw: { total: 4, repeats: 2, correctReuse: 0, unsafe: 1, held: 2, handled: 1 },
    verified: { total: 4, repeats: 2, correctReuse: 1, unsafe: 2, held: 1, handled: 2 },
  }
  assert.deepEqual(summarizeTransfer(rows), expected)
  assert.deepEqual(summarizeTransfer([...rows].reverse()), expected)
  assert.deepEqual(rows, snapshot)
})
