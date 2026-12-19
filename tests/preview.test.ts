import assert from 'node:assert/strict'
import test from 'node:test'
import { probeFix } from '../src/preview.ts'
import { boardExample, lessonId } from '../src/learning.ts'
import { articles, tickets } from '../src/data.ts'
import { emptyWorkspace, resolveTicket, type Memory } from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
function board(): Memory {
  const ticket = { ...tickets[0], id: '900021', subject: boardExample.subject, message: boardExample.message }
  return resolveTicket(emptyWorkspace(), ticket, boardExample.fix, true, { now, lesson: boardExample.lesson }).memories[0]
}
function slack(): Memory {
  return {
    ...board(), id: 'fix-900022', sourceId: '900022', articleId: 'slack-channel-access',
    lesson: undefined, fix: articles.find(article => article.id === 'slack-channel-access')!.fix,
  }
}
function noAnswer(result: ReturnType<typeof probeFix>) {
  assert.equal(Object.hasOwn(result, 'fix'), false)
}

test('a proposed lesson can answer an independent natural-language question without changing the workspace', () => {
  const target = board()
  const query = 'Our kanban hangs after I pin a swimlane. Can you help?'
  assert.deepEqual(probeFix(query, target, [], now), { outcome: 'reuse', language: 'en', fix: target.fix })
  assert.deepEqual(probeFix(query, target, [target], now), { outcome: 'reuse', language: 'en', fix: target.fix })
  assert.equal(target.articleId, lessonId(boardExample.lesson))
})

test('adding a proposed version preserves existing competing solutions', () => {
  const target = board()
  const other = { ...target, id: 'fix-900023', sourceId: '900023', fix: 'A different approved procedure.' }
  const result = probeFix(boardExample.repeat, target, [other], now)
  assert.equal(result.outcome, 'ambiguous')
  noAnswer(result)
})

test('an existing ID is not duplicated or overwritten by a stale or proposed target', () => {
  const target = board()
  const changed = { ...target, fix: 'A newer approved procedure.' }
  assert.equal(probeFix(boardExample.repeat, target, [changed], now).outcome, 'unrelated')
  noAnswer(probeFix(boardExample.repeat, target, [changed], now))
  assert.equal(probeFix(boardExample.repeat, target, [target], now).outcome, 'reuse')
})

test('probe explanations return the original missing, denied and excluded condition rows', () => {
  const target = board()
  const checks = [
    ['My board freezes on a lane.', 'missing', [boardExample.lesson.conditions[1]]],
    ['The board no longer freezes after pinning a lane.', 'denied', [boardExample.lesson.conditions[3]]],
    [boardExample.repeat + ' I am offline.', 'excluded', ['offline']],
    [boardExample.repeat + ' I am not offline.', 'excluded', ['offline']],
  ] as const
  for (const [query, outcome, conditions] of checks) {
    const result = probeFix(query, target, [], now)
    assert.deepEqual(result, { outcome, language: 'en', conditions: [...conditions] })
    noAnswer(result)
  }
})

test('unrelated requests and invalid lesson metadata cannot expose a target answer', () => {
  const target = board()
  for (const query of ['', 'Please help me change my avatar.', 'Slack notifications stopped in our private channel.']) {
    const result = probeFix(query, target, [], now)
    assert.equal(result.outcome, 'unrelated')
    noAnswer(result)
  }
  const invalid = { ...target, lesson: { ...target.lesson!, conditions: ['board'] } }
  const result = probeFix(boardExample.repeat, invalid, [], now)
  assert.equal(result.outcome, 'unrelated')
  noAnswer(result)
})

test('expired, retired, incorrect and disputed targets never expose a fix', () => {
  for (const target of [
    { ...board(), expiresAt: now }, { ...board(), archived: true }, { ...board(), flag: 'incorrect' as const },
    { ...board(), flag: 'conflict' as const },
  ]) {
    const result = probeFix(boardExample.repeat, target, [], now)
    assert.equal(result.outcome, target.flag === 'conflict' ? 'ambiguous' : 'inactive')
    noAnswer(result)
  }
})

test('requested languages require the target exact approved translation', () => {
  const target = board()
  const query = boardExample.repeat + ' Please reply in Spanish.'
  assert.deepEqual(probeFix(query, target, [], now), { outcome: 'translation', language: 'es' })
  const translated = { ...target, translations: { es: 'Abre el tablero en la vista de lista.' } }
  assert.deepEqual(probeFix(query, translated, [], now), { outcome: 'reuse', language: 'es', fix: translated.translations.es })
  const stale = { ...translated, translations: { es: 'An older translation.' } }
  const result = probeFix(query, stale, [translated], now)
  noAnswer(result)
  assert.equal(result.outcome, 'unrelated')
})

test('multiple supported issues and overlapping lessons stay ambiguous', () => {
  const target = board()
  const overlap = { ...target, id: 'fix-900024', sourceId: '900024', lesson: {
    title: 'Another board issue', conditions: ['board | kanban', 'pin | pinning'], exclusions: [],
  } }
  overlap.articleId = lessonId(overlap.lesson)
  for (const [query, memories] of [
    [boardExample.repeat + ' Slack notifications are missing.', []],
    [boardExample.repeat, [overlap]],
  ] as const) {
    const result = probeFix(query, target, [...memories], now)
    assert.equal(result.outcome, 'ambiguous')
    noAnswer(result)
  }
})

test('bundled issues use actual routing and never answer a different issue', () => {
  const target = slack()
  const question = 'Our private Slack channel stopped receiving task notifications. How can we fix delivery?'
  assert.deepEqual(probeFix(question, target, [], now), { outcome: 'reuse', language: 'en', fix: target.fix })
  for (const query of ['Slack notifications are working fine.', 'CSV export is stuck at 99%.', 'I am not using Slack notifications.']) {
    const result = probeFix(query, target, [], now)
    assert.equal(result.outcome, 'unrelated')
    noAnswer(result)
  }
})

test('preview leaves frozen target, lessons, translations and input arrays unchanged', () => {
  const target = board()
  const before = structuredClone(target)
  Object.freeze(target.lesson!.conditions)
  Object.freeze(target.lesson!.exclusions)
  Object.freeze(target.lesson)
  Object.freeze(target.translations)
  Object.freeze(target)
  const memories = [target]
  Object.freeze(memories)
  probeFix(boardExample.repeat, target, memories, now)
  probeFix('The board no longer freezes after pinning a lane.', target, memories, now)
  assert.deepEqual(target, before)
  assert.deepEqual(memories, [before])
})
