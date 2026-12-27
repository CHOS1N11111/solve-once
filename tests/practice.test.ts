import assert from 'node:assert/strict'
import test from 'node:test'
import { tickets } from '../src/data.ts'
import { boardExample, lessonId } from '../src/learning.ts'
import { preparePractice, type Practice } from '../src/practice.ts'
import { probeFix } from '../src/preview.ts'
import { emptyWorkspace, resolveTicket, type Memory } from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const question = 'Our kanban hangs after I pin a swimlane. Can you help me restore this board?'
function board(): Memory {
  const ticket = { ...tickets[0], id: '900031', agent: 'Theo' as const, subject: boardExample.subject, message: boardExample.message }
  return resolveTicket(emptyWorkspace(), ticket, boardExample.fix, true, { now, lesson: boardExample.lesson }).memories[0]
}

test('practice contains only a tested question for the other agent and immutable review metadata', t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Practice preparation must stay offline.') })
  t.mock.method(Date, 'now', () => now)
  const target = board()
  const before = structuredClone(target)
  Object.freeze(target.lesson!.conditions)
  Object.freeze(target.lesson!.exclusions)
  Object.freeze(target.lesson)
  Object.freeze(target.translations)
  Object.freeze(target)
  const memories = [target]
  Object.freeze(memories)
  const practice: Practice | undefined = preparePractice(' \n' + question + '\t ', target, memories)
  assert.deepEqual(practice, {
    version: target.id, reviewedAt: now,
    request: { agent: 'Iris', subject: 'Support request', message: question },
  })
  assert.deepEqual(Object.keys(practice!.request).sort(), ['agent', 'message', 'subject'])
  assert.equal(JSON.stringify(practice!.request).includes(target.fix), false)
  assert.equal(JSON.stringify(practice!.request).includes(target.sourceId), false)
  const iris = { ...target, agent: 'Iris' as const }
  assert.equal(preparePractice(question, iris, [iris], now)?.request.agent, 'Theo')
  assert.deepEqual(target, before)
  assert.deepEqual(memories, [before])
})

test('only the current active expert version can produce a practice request', () => {
  const target = board()
  assert.equal(preparePractice(question, target, [], now), undefined)
  for (const patch of [
    { lesson: undefined }, { archived: true }, { flag: 'incorrect' as const }, { flag: 'conflict' as const },
    { expiresAt: now }, { expiresAt: Infinity }, { reviewedAt: now + 1 }, { reviewedAt: NaN },
    { lesson: { ...target.lesson!, conditions: ['board'] } },
  ]) {
    const invalid = { ...target, ...patch }
    assert.equal(preparePractice(question, invalid, [invalid], now), undefined)
  }
  assert.equal(preparePractice(question, target, [{ ...target, fix: 'A different reviewed procedure.' }], now), undefined)
  assert.equal(preparePractice(question, target, [target], NaN), undefined)
  for (const candidate of ['', ' \n ', 'x'.repeat(1501), question + '\0', 'The board freezes.', question + ' I am offline.', 'The board no longer freezes when pinning a lane.']) {
    assert.equal(preparePractice(candidate, target, [target], now), undefined)
  }
  const atLimit = question + ' '.repeat(1500 - question.length - 1) + '?'
  assert.equal(preparePractice(atLimit, target, [target], now)?.request.message.length, 1500)
})

test('the complete neutral subject and message must still pass real routing', () => {
  const target = board()
  const lesson = { title: 'Another support incident', conditions: ['support request', 'board'], exclusions: [] }
  const overlap = { ...target, id: 'fix-900032', sourceId: '900032', lesson, articleId: lessonId(lesson), fix: 'Another reviewed procedure.' }
  const memories = [target, overlap]
  assert.equal(probeFix(question, target, memories, now).outcome, 'reuse')
  assert.equal(preparePractice(question, target, memories, now), undefined)
})

test('links, contact addresses, common credentials and full answer leakage are rejected', () => {
  const target = { ...board(), translations: { es: 'Abre el tablero en la vista de lista.' } }
  for (const privateText of [
    'https://example.test/help', 'ftp://example.test', 'www.example.test', 'example.test/help', '127.0.0.1:8080/help',
    'data:text/plain,private', 'someone@example.test', 'Bearer synthetic-token', 'Basic c3ludGhldGljOnRlc3Q=',
    'api_key=synthetic-key', 'API key is synthetic-key', '"api_key": "synthetic-key"', 'token=synthetic-token',
    'access_token: synthetic-token', 'password is synthetic-password',
    'client_secret=synthetic-secret', 'sk-proj-synthetic123456789', 'sk_test_synthetic123456789', 'ghp_synthetic1234567890',
    'AKIA' + 'A'.repeat(16), 'xoxb-synthetic123456', 'eyJabcdefghij.abcdefghij.abcdefghij', '-----BEGIN PRIVATE KEY-----',
    target.fix, target.fix.toUpperCase().replaceAll(' ', '\n'), target.translations.es,
  ]) {
    assert.equal(preparePractice(question + ' ' + privateText, target, [target], now), undefined, privateText)
  }
  assert.ok(preparePractice(question + ' This is not a password reset request.', target, [target], now))
  assert.ok(preparePractice(question + ' Version 2.1 remains affected.', target, [target], now))
})
