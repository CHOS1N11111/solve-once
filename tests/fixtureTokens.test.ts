import assert from 'node:assert/strict'
import test from 'node:test'
import { encode } from 'gpt-tokenizer/encoding/o200k_base'
import { fixtureTokens } from '../tools/fixtureTokens.ts'
import { contextCounter } from '../src/contextTokens.ts'
import { benchmark, localStore, type Sample } from '../src/benchmark.ts'
import { articles, expected, tickets, type Ticket } from '../src/data.ts'

function validContexts(): Set<string> {
  const contexts = new Set<string>()
  for (const ticket of tickets) {
    const article = articles.find(entry => entry.id === expected[ticket.id])!
    const query = `${ticket.subject} ${ticket.message}`
    contexts.add(`${query}\nGuide: ${article.title}\nEvidence: ${article.excerpt}\nProposed fix: ${article.fix}`)
    contexts.add(`${query}\nVerified fix: ${article.fix}`)
  }
  return contexts
}

async function run(input: Ticket[], count: (text: string) => number): Promise<Sample[]> {
  const store = localStore()
  try { return await benchmark(store, input, 'fixture-token-test', count) }
  finally { await store.close() }
}

function observations(samples: Sample[]) {
  return samples.map(sample => ({
    id: sample.ticketId, source: sample.sourceId, phase: sample.phase,
    sharedTokens: sample.tokens, baselineTokens: sample.baseline?.tokens,
    sharedCorrect: sample.correct, baselineCorrect: sample.baseline?.correct,
  }))
}

test('every generated entry exactly matches the o200k_base token count of a complete fixture context', async () => {
  const entries = await fixtureTokens()
  const permitted = validContexts()
  assert.ok(entries.length >= tickets.length)
  assert.equal(new Set(entries.map(([text]) => text)).size, entries.length)
  for (const [text, count] of entries) {
    assert.ok(permitted.has(text), 'The table must contain only complete fixed benchmark contexts.')
    assert.equal(count, encode(text).length, text)
    assert.ok(Number.isSafeInteger(count) && count > 0)
  }
  assert.deepEqual(await fixtureTokens(), entries)
})

test('the table counter covers all thirty-six chronological tickets and every control context exactly', async () => {
  const entries = await fixtureTokens()
  const counter = contextCounter(entries)
  const input = [...tickets].reverse()
  const seen: string[] = []
  const fromTable = await run(input, text => {
    seen.push(text)
    const count = counter(text)
    assert.equal(count, encode(text).length)
    return count
  })
  const encoded = await run(input, text => encode(text).length)
  assert.equal(seen.length, 72)
  assert.equal(fromTable.length, 36)
  assert.equal(fromTable.filter(sample => sample.sourceId).length, 24)
  assert.ok(fromTable.every(sample => sample.correct && sample.baseline?.correct))
  assert.deepEqual(observations(fromTable), observations(encoded))
})

test('the same counter covers the original two-ticket comparison and both baselines', async () => {
  const counter = contextCounter(await fixtureTokens())
  const input = ['1024', '1048'].map(id => tickets.find(ticket => ticket.id === id)!)
  const seen: string[] = []
  const fromTable = await run(input, text => { seen.push(text); return counter(text) })
  const encoded = await run(input, text => encode(text).length)
  assert.equal(seen.length, 4)
  assert.deepEqual(fromTable.map(sample => sample.ticketId), ['1024', '1048'])
  assert.equal(fromTable[0].sourceId, undefined)
  assert.equal(fromTable[1].sourceId, '1024')
  assert.deepEqual(observations(fromTable), observations(encoded))
  for (const text of seen) assert.equal(counter(text), encode(text).length)
})

test('reordering table entries preserves exact string lookup', async () => {
  const entries = await fixtureTokens()
  const reversed = contextCounter([...entries].reverse())
  for (const [text, count] of entries) assert.equal(reversed(text), count)
})

test('rejects reordered, truncated, edited, and otherwise unknown contexts without estimating tokens', async () => {
  const entries = await fixtureTokens()
  const counter = contextCounter(entries)
  const known = new Set(entries.map(([text]) => text))
  const text = entries.find(([entry]) => entry.includes('\nEvidence:'))![0]
  const lines = text.split('\n')
  const changed = [
    '', 'A new customer request.', text + '\n', ' ' + text,
    text.toLowerCase(), text.replace('\n', '\r\n'),
    [...lines].reverse().join('\n'), [lines[1], lines[0], ...lines.slice(2)].join('\n'),
    lines.slice(1).join('\n'), lines[0],
    text.replace('Proposed fix:', 'Suggested answer:'),
    text + '\nAdditional unapproved evidence.',
  ]
  for (const input of changed) {
    assert.equal(known.has(input), false)
    assert.throws(() => counter(input), Error, input)
  }
  assert.equal(counter(text), encode(text).length)
})
