import assert from 'node:assert/strict'
import test from 'node:test'
import { runComparison } from '../tools/compare.ts'
import type { RunProgress } from '../tools/progress.ts'
import { articles, tickets } from '../src/data.ts'
import { ModelRequestError } from '../src/modelFailure.ts'
import { createModelClient } from '../tools/model.ts'

const env = {
  LLM_API_KEY: 'OFFLINE_MODEL_SECRET', LLM_MODEL: 'offline-model', LLM_BASE_URL: 'https://offline.invalid/v1',
  MEKO_API_KEY: 'OFFLINE_MEKO_SECRET', MEKO_DATAPACK_ID: 'OFFLINE_PACK',
  MEKO_FREE_SEARCHES: '2', MEKO_FREE_WRITES: '1',
}
const live = ['--model', '--meko', '--confirm-live']
const usage = { inputTokens: 8, outputTokens: 2, totalTokens: 10 }

function harness(failure?: 'second-search' | 'control' | 'progress', missingUsage = false) {
  const snapshots: RunProgress[] = []
  const receipts: string[] = []
  const calls = { connects: 0, searches: 0, writes: 0, generations: 0, reports: 0 }
  const last = () => snapshots.at(-1)!
  const overrides = {
    async progress(value: RunProgress) {
      if (failure === 'progress' && value.phase === 'search') throw new Error('PRIVATE_STORAGE_ERROR')
      snapshots.push(structuredClone(value))
    },
    async connect() {
      calls.connects++
      assert.equal(last().phase, 'connect')
      return {
        async search() {
          calls.searches++
          assert.equal(last().phase, 'search')
          assert.equal(last().attempts.searches, calls.searches)
          if (failure === 'second-search' && calls.searches === 2) throw new Error('PRIVATE_SEARCH_ERROR')
          return { memory: [...receipts], knowledge: [], conversations: [] }
        },
        async save(_agent: unknown, text: string) {
          calls.writes++
          assert.equal(last().phase, 'write')
          assert.equal(last().attempts.writes, calls.writes)
          receipts.push(text)
        },
        async close() {},
      }
    },
    createModel() {
      return { async generate() {
        calls.generations++
        assert.equal(last().attempts.generations, calls.generations)
        assert.equal(last().usage.unknown, missingUsage ? calls.generations : 1)
        if (failure === 'control' && calls.generations === 2) throw new Error('PRIVATE_MODEL_ERROR')
        return { text: articles[0].fix, ...(missingUsage ? {} : { usage }) }
      } }
    },
    async write() { calls.reports++; return 'PRIVATE_REPORT_PATH' },
    output() {},
  }
  return { snapshots, calls, overrides, last }
}

test('a second search failure preserves two searches, one write and one returned generation', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const h = harness('second-search')
  await assert.rejects(runComparison(live, env, h.overrides))
  assert.deepEqual(h.calls, { connects: 1, searches: 2, writes: 1, generations: 1, reports: 0 })
  assert.equal(h.last().status, 'failed')
  assert.equal(h.last().failureStage, 'search')
  assert.equal(h.last().ticketId, '1048')
  assert.equal(h.last().completed, 1)
  assert.deepEqual(h.last().attempts, { searches: 2, writes: 1, generations: 1 })
  assert.deepEqual(h.last().usage, { ...usage, unknown: 0 })
})

test('a failed control generation preserves attempted usage without inventing returned tokens', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const h = harness('control')
  await assert.rejects(runComparison(live, env, h.overrides))
  assert.equal(h.last().status, 'failed')
  assert.equal(h.last().failureStage, 'control')
  assert.equal(h.last().completed, 1)
  assert.deepEqual(h.last().attempts, { searches: 2, writes: 1, generations: 2 })
  assert.deepEqual(h.last().usage, { ...usage, unknown: 1 })
  assert.equal(h.calls.generations, 2)
  assert.equal(h.calls.reports, 0)
})

for (const style of ['chat', 'responses']) {
  for (const failureAt of [1, 2]) {
    test(`${style} preserves known output-limit usage and leaves missing or invalid usage unknown at generation ${failureAt}`, async t => {
      t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
      const providerUsage = style === 'responses'
        ? { input_tokens: 8, output_tokens: 2, total_tokens: 10, output_tokens_details: { reasoning_tokens: 1 } }
        : { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10, completion_tokens_details: { reasoning_tokens: 1 } }
      for (const supplied of [providerUsage, undefined, { ...providerUsage, total_tokens: 999 }]) {
        const known = supplied === providerUsage
        const h = harness()
        const transport: typeof fetch = async () => {
          h.calls.generations++
          const failed = h.calls.generations === failureAt
          const text = failed ? 'PRIVATE_PARTIAL_ANSWER' : articles[0].fix
          const answer = style === 'responses'
            ? {
                status: failed ? 'incomplete' : 'completed',
                ...(failed && { incomplete_details: { reason: 'max_output_tokens' } }),
                output: [{ type: 'message', role: 'assistant', status: failed ? 'incomplete' : 'completed', content: [{ type: 'output_text', text }] }],
              }
            : { choices: [{ finish_reason: failed ? 'length' : 'stop', message: { role: 'assistant', content: text } }] }
          return new Response(JSON.stringify({ ...answer, usage: failed ? supplied : providerUsage }), { headers: { 'Content-Type': 'application/json' } })
        }
        await assert.rejects(runComparison(live, { ...env, LLM_API_STYLE: style }, {
          ...h.overrides, createModel: settings => createModelClient(settings, transport),
        }), error => {
          assert.ok(error instanceof ModelRequestError)
          assert.match(error.message, /model request failed.*output limit/)
          assert.deepEqual(error.usage, known ? { ...usage, reasoningTokens: 1 } : undefined)
          assert.ok(!error.message.includes('PRIVATE_PARTIAL_ANSWER'))
          return true
        })
        const accounted = failureAt - 1 + Number(known)
        assert.equal(h.last().status, 'failed')
        assert.equal(h.last().failureStage, failureAt === 1 ? 'generation' : 'control')
        assert.equal(h.last().completed, failureAt - 1)
        assert.deepEqual(h.last().usage, {
          inputTokens: 8 * accounted, outputTokens: 2 * accounted, totalTokens: 10 * accounted, unknown: known ? 0 : 1,
        })
        assert.deepEqual(h.last().attempts, { searches: failureAt, writes: failureAt - 1, generations: failureAt })
        assert.equal(h.calls.generations, failureAt)
        assert.equal(h.calls.writes, failureAt - 1)
        assert.equal(h.calls.reports, 0)
        assert.ok(!JSON.stringify(h.snapshots).includes('PRIVATE_PARTIAL_ANSWER'))
      }
    })
  }
}

test('successful live comparisons retain complete reports and finish the progress state', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const h = harness()
  const result = await runComparison(live, env, h.overrides)
  assert.equal(result?.rows.length, 2)
  assert.equal(result?.rows[1].sourceId, '1024')
  assert.equal(h.calls.reports, 1)
  assert.equal(h.last().status, 'complete')
  assert.equal(h.last().completed, 2)
  assert.equal(h.last().failureStage, undefined)
  assert.deepEqual(h.last().attempts, { searches: 2, writes: 1, generations: 2 })
  assert.deepEqual(h.last().usage, { inputTokens: 16, outputTokens: 4, totalTokens: 20, unknown: 0 })
  assert.equal(h.snapshots[0].status, 'running')
  assert.equal(h.snapshots[0].completed, 0)
  assert.deepEqual(h.snapshots[0].attempts, { searches: 0, writes: 0, generations: 0 })
})

test('missing usage remains unknown after a successful model response', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const h = harness(undefined, true)
  await runComparison(live, env, h.overrides)
  assert.equal(h.last().status, 'complete')
  assert.deepEqual(h.last().usage, { inputTokens: 0, outputTokens: 0, totalTokens: 0, unknown: 2 })
})

test('previews and local simulation never invoke the progress writer', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  for (const args of [['--model'], ['--meko'], []]) {
    const h = harness()
    const result = await runComparison(args, env, h.overrides)
    assert.equal(h.snapshots.length, 0)
    assert.equal(h.calls.connects, 0)
    assert.equal(h.calls.generations, 0)
    assert.equal(h.calls.reports, args.length ? 0 : 1)
    assert.equal(result === undefined, args.length > 0)
  }
})

test('progress excludes raw data, errors, configuration and report paths', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  for (const failure of [undefined, 'second-search', 'control'] as const) {
    const h = harness(failure)
    try { await runComparison(live, env, h.overrides) } catch { assert.ok(failure) }
    const serialized = JSON.stringify(h.snapshots)
    for (const secret of [...Object.entries(env).filter(([name]) => !name.startsWith('MEKO_FREE_')).map(([, value]) => value), articles[0].fix, tickets[0].message,
      'PRIVATE_REPORT_PATH', 'PRIVATE_MODEL_ERROR', 'PRIVATE_SEARCH_ERROR', 'approvedSteps', 'solve-once/v1']) {
      assert.equal(serialized.includes(secret), false, secret)
    }
  }
})

test('a persistence failure stops before the provider operation and is not retried', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  const h = harness('progress')
  await assert.rejects(runComparison(live, env, h.overrides))
  assert.deepEqual(h.calls, { connects: 1, searches: 0, writes: 0, generations: 0, reports: 0 })
  assert.equal(h.snapshots.at(-1)?.phase, 'connect')
})

test('progress flush time does not inflate service timings in the complete report', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network attempt.') })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const h = harness()
  const result = await runComparison(live, env, { ...h.overrides,
    async progress(value) { now += 1000; await h.overrides.progress(value) },
  })
  assert.ok(result!.rows.every(row => row.searchMs === 0 && row.draftMs === 0))
  assert.equal(result!.rows[0].writeMs, 0)
})
