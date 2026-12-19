import assert from 'node:assert/strict'
import test from 'node:test'
import { findIssues } from '../src/languages.ts'
import { boardExample, lessonEvidence, lessonMatches, type Lesson } from '../src/learning.ts'
import { emptyWorkspace, investigate, resolveTicket } from '../src/workspace.ts'
import { tickets } from '../src/data.ts'

const ids = (text: string) => findIssues(text).map(article => article.id)

test('explicit symptom denials and healthy integrations do not select guide fixes', () => {
  for (const text of [
    'CSV export is not stuck at 99%.',
    "CSV export isn't stuck.",
    'CSV export no longer stalls.',
    'CSV export was stuck at 99%, but export is now working fine.',
    'Slack notifications are working fine.',
    'I am not using Slack. I need help with notifications elsewhere.',
    'I do not use Slack notifications.',
    'This is not a duplicate charge.',
    "We weren't charged twice.",
    'CSV export no esta atascado.',
    'No es un cargo duplicado.',
    'CSV \u5bfc\u51fa\u5e76\u6ca1\u6709\u5361\u4f4f\u3002',
    '\u5e76\u4e0d\u662f\u91cd\u590d\u6263\u6b3e\u3002',
  ]) assert.deepEqual(ids(text), [], text)
})

test('negative grammar that reports an actual failure still selects the relevant issue', () => {
  for (const text of [
    'I am not receiving Slack notifications.',
    "I can't receive Slack notifications.",
    'I am no longer receiving Slack notifications.',
    'We no longer receive notifications from Slack.',
    'No Slack notifications arrive in our private channel.',
    'Slack notifications are not working.',
    'Las notificaciones de Slack no llegan.',
    '\u6536\u4e0d\u5230 Slack \u901a\u77e5\u3002',
  ]) assert.deepEqual(ids(text), ['slack-channel-access'], text)
  assert.deepEqual(ids("I can't finish CSV export: it is stuck at 99%."), ['export-large-project'])
  assert.deepEqual(ids('CSV \u5bfc\u51fa\u5361\u4f4f\uff0c\u65e0\u6cd5\u5b8c\u6210\u3002'), ['export-large-project'])
})

test('resolved lesson symptoms veto even positive mentions elsewhere in the request', () => {
  for (const text of [
    'The board no longer freezes after pinning a lane.',
    "The board doesn't freeze when pinning a lane.",
    'Board freezes after pinning a lane. The board is now working fine.',
    'The board never hangs after pinning a swimlane.',
    'The board is not frozen after pinning a lane.',
  ]) assert.equal(lessonMatches(boardExample.lesson, text), false, text)
  const chinese: Lesson = {
    title: 'Board scope', conditions: ['\u770b\u677f', '\u56fa\u5b9a', '\u6cf3\u9053', '\u5361\u4f4f'], exclusions: ['\u79bb\u7ebf'],
  }
  assert.equal(lessonMatches(chinese, '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u4ee5\u540e\u4e0d\u518d\u5361\u4f4f'), false)
  const spanish: Lesson = { title: 'Board scope', conditions: ['tablero', 'atascado'], exclusions: [] }
  assert.equal(lessonMatches(spanish, 'El tablero ya no esta atascado.'), false)
})

test('explicit failure conditions and lesson exclusions retain their original scope', () => {
  const delivery: Lesson = { title: 'Delivery fault', conditions: ['slack', 'not receiving | no longer receiving'], exclusions: ['offline'] }
  assert.equal(lessonMatches(delivery, 'I am not receiving Slack notifications.'), true)
  assert.equal(lessonMatches(delivery, 'I am no longer receiving Slack notifications.'), true)
  assert.equal(lessonMatches(delivery, 'I am not receiving Slack notifications while offline.'), false)
  assert.equal(lessonMatches(boardExample.lesson, boardExample.repeat), true)
  assert.equal(lessonMatches(boardExample.lesson, boardExample.repeat + ' I am not offline.'), false)
  assert.equal(lessonMatches(boardExample.lesson, boardExample.repeat + ' No pinning occurred.'), false)
  assert.equal(lessonMatches(boardExample.lesson, "The board freezes when I pin a lane and I can't recover it."), true)
})

test('multiple live issues remain ambiguous and a denied issue does not supply a reply', () => {
  const mixed = 'CSV export is stuck at 99% and Slack notifications are missing.'
  assert.equal(ids(mixed).length, 2)
  const ticket = { ...tickets[0], id: '800011', subject: mixed, message: 'Please investigate both problems.' }
  assert.equal(investigate(ticket, []).reason, 'ambiguous')
  const first = { ...ticket, id: '800012', subject: boardExample.subject, message: boardExample.message }
  const state = resolveTicket(emptyWorkspace(), first, boardExample.fix, true, { lesson: boardExample.lesson })
  const denied = { ...ticket, subject: 'Board no longer freezes after pinning a lane', message: 'It is working fine.' }
  assert.equal(investigate(denied, state.memories).memory, undefined)
  assert.equal(investigate(denied, state.memories).fix, '')
  const both = { ...ticket, message: boardExample.repeat }
  assert.equal(investigate(both, state.memories).reason, 'ambiguous')
})


test('lesson evidence reports original condition rows once without exposing request text', () => {
  const lesson: Lesson = {
    title: 'A scoped lesson',
    conditions: ['Board | Kanban', 'Pin | Pinned | Pinning', 'Lane | Swimlane', 'Freeze | Frozen | Hangs'],
    exclusions: ['Offline | Disconnected', 'Resolved'],
  }
  const request = 'The board is frozen. No pinning and no pinned lane. I am offline and disconnected. PRIVATE_REQUEST_DETAILS'
  const evidence = lessonEvidence(lesson, request)
  assert.deepEqual(evidence, {
    matched: false, missing: [], denied: ['Pin | Pinned | Pinning'], excluded: ['Offline | Disconnected'],
  })
  assert.equal(JSON.stringify(evidence).includes('PRIVATE_REQUEST_DETAILS'), false)
  assert.deepEqual(lessonEvidence(lesson, 'A board with a lane needs help.'), {
    matched: false, missing: ['Pin | Pinned | Pinning', 'Freeze | Frozen | Hangs'], denied: [], excluded: [],
  })
})

test('lesson matches always delegates to evidence for positive, denied, excluded and invalid scopes', () => {
  for (const request of [
    boardExample.repeat,
    'The board no longer freezes when pinning a lane.',
    'The kanban view hangs on a swimlane without pinning it.',
    boardExample.repeat + ' I am not offline.',
    'Please investigate the board.',
  ]) assert.equal(lessonMatches(boardExample.lesson, request), lessonEvidence(boardExample.lesson, request).matched)
  assert.deepEqual(lessonEvidence(boardExample.lesson, boardExample.repeat), {
    matched: true, missing: [], denied: [], excluded: [],
  })
  for (const invalid of [null, {}, { ...boardExample.lesson, conditions: ['board'] }]) {
    assert.deepEqual(lessonEvidence(invalid as Lesson, 'Board freezes'), { matched: false, missing: [], denied: [], excluded: [] })
    assert.equal(lessonMatches(invalid as Lesson, 'Board freezes'), false)
  }
})
