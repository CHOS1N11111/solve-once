import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedVersion, createAssistant } from '../src/assist.ts'
import { tickets, type Ticket } from '../src/data.ts'
import { detectLanguage, findIssues } from '../src/languages.ts'
import { lessonCandidate, lessonEvidence, lessonMatches, type Lesson } from '../src/learning.ts'
import { localDesk } from '../src/localDesk.ts'
import { deniedTerm } from '../src/negation.ts'
import { approveTranslation, emptyWorkspace, investigate, resolveTicket } from '../src/workspace.ts'

const now = Date.UTC(2030, 0, 1)
const lesson: Lesson = {
  title: 'Multilingual board recovery',
  conditions: ['board | tablero | \u770b\u677f', 'pin | pinning | fijar | \u56fa\u5b9a',
    'lane | carril | \u6cf3\u9053', 'freeze | freezes | frozen | congela | congelado | \u5361\u4f4f'],
  exclusions: [],
}
const held: [string, string][] = [
  ['English direct denial', 'The board no longer freezes when I pin a lane.'],
  ['English ended symptom', 'The board freezes when pinning a lane, but the freezing has stopped.'],
  ['English recovered subject', 'The board freezes when pinning a lane, but the board works again.'],
  ['English contradictory symptom', 'The board freezes when pinning a lane. The board does not freeze anymore.'],
  ['English contradictory prerequisite', 'The board freezes on a lane. No pinning occurred.'],
  ['Spanish reflexive denial', 'El tablero no se congela al fijar un carril.'],
  ['Spanish ended symptom', 'El tablero ya no se congela al fijar un carril.'],
  ['Spanish never occurring symptom', 'El tablero nunca se congela al fijar un carril.'],
  ['Spanish contradictory symptom', 'El tablero se congela al fijar un carril, pero ya no se congela.'],
  ['Spanish recovered subject', 'El tablero se congela al fijar un carril, pero el tablero funciona bien.'],
  ['Chinese direct denial', '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u4e0d\u518d\u5361\u4f4f\u3002'],
  ['Chinese ended symptom', '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u5df2\u7ecf\u4e0d\u5361\u4f4f\u4e86\u3002'],
  ['Chinese recovered subject', '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u5361\u4f4f\uff0c\u4f46\u770b\u677f\u6062\u590d\u6b63\u5e38\u4e86\u3002'],
  ['Chinese contradictory prerequisite', '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u5361\u4f4f\uff0c\u4f46\u5b9e\u9645\u4e0a\u6ca1\u6709\u56fa\u5b9a\u6cf3\u9053\u3002'],
]
const live = [
  'The board freezes when I pin a lane.',
  'The board freezes when pinning a lane, and the freezing has not stopped.',
  'The board freezes when pinning a lane. Pinning has stopped, but the board remains frozen.',
  "The board freezes when pinning a lane and I can't recover it.",
  'El tablero se congela al fijar un carril.',
  'El tablero todavia se congela al fijar un carril y no puedo recuperarlo.',
  '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u5361\u4f4f\u3002',
  '\u770b\u677f\u56fa\u5b9a\u6cf3\u9053\u540e\u4ecd\u7136\u5361\u4f4f\uff0c\u65e0\u6cd5\u6062\u590d\u3002',
]
const ticket = (id: number, text: string): Ticket => ({
  ...tickets[0], id: String(id), subject: 'Support request', message: text,
})

for (const [name, text] of held) {
  test(`${name} vetoes a lesson even with every required keyword present`, () => {
    const evidence = lessonEvidence(lesson, text)
    assert.deepEqual(evidence.missing, [])
    assert.equal(evidence.matched, false)
    assert.ok(evidence.denied.length > 0)
    assert.throws(() => resolveTicket(emptyWorkspace(), ticket(8301, text), 'Use the board workaround.', true,
      { lesson, now }))
  })
}

test('ongoing faults remain eligible despite unrelated negative or completed actions', () => {
  for (const text of live) assert.equal(lessonMatches(lesson, text), true, text)
})

test('successful delivery actions denied in a request still describe a live fault', () => {
  for (const [text, term] of [
    ['I am not receiving a verification code.', 'receiving'],
    ['I am no longer receiving a verification code.', 'receiving'],
    ["I can't receive a verification code.", 'receive'],
    ['El codigo no llega.', 'llega'],
    ['El codigo ya no llega.', 'llega'],
    ['No se verifica el dominio personalizado.', 'verifica'],
    ['\u6211\u6ca1\u6709\u6536\u5230\u9a8c\u8bc1\u7801\u3002', '\u6536\u5230'],
  ]) assert.equal(deniedTerm(text, term), false, text)
})

test('fresh assistants reuse live faults and hold denied or recovered lessons in every approved language', async context => {
  context.mock.method(globalThis, 'fetch', async () => { assert.fail('No network request is allowed.') })
  const desk = localDesk()
  const clients: ReturnType<typeof createAssistant>[] = []
  const fresh = () => {
    const client = createAssistant({ ...desk, meko: false, now: () => now })
    clients.push(client)
    return client
  }
  context.after(async () => { for (const client of clients) await client.close() })
  let state = resolveTicket(emptyWorkspace(), ticket(8300, live[0]), 'Use the reviewed board workaround.', true, { lesson, now })
  const id = state.memories[0].id
  state = approveTranslation(state, id, 'es', 'Usa el procedimiento revisado del tablero.', now)
  state = approveTranslation(state, id, 'zh', '\u4f7f\u7528\u5df2\u5ba1\u6838\u7684\u770b\u677f\u65b9\u6848\u3002', now)
  const published = await fresh().run({ action: 'publish', approved: approvedVersion(state.memories[0]) })
  assert.equal(published.result?.action, 'publish')
  let index = 8400
  for (const text of [...live, ...held.map(([, text]) => text)]) {
    const request = ticket(index++, text)
    const { id, subject, message, agent } = request
    const response = await fresh().run({ action: 'recall', ticket: { id, subject, message, agent } })
    assert.equal(response.error, undefined)
    assert.equal(response.connection.used.generations, 0)
    const decision = investigate(request, state.memories, now)
    if (live.includes(text)) {
      assert.equal(response.result?.action, 'draft', text)
      if (response.result?.action !== 'draft') assert.fail('The live fault must reuse its approved fix.')
      assert.equal(response.result.source, 'verified')
      assert.equal(response.result.independent, true)
      assert.equal(response.result.language, detectLanguage(text))
      assert.equal(response.result.fix, decision.fix)
    } else {
      assert.equal(response.result?.action, 'miss', text)
      assert.equal(decision.memory, undefined)
      assert.equal(decision.fix, '')
    }
  }
})

test('verification code failure phrases retain full local publication and independent recall', async context => {
  const delivery: Lesson = {
    title: 'Verification code delivery',
    conditions: ['verification code | codigo | \u9a8c\u8bc1\u7801', 'not receiving | no longer receiving | no llega | \u6536\u4e0d\u5230'],
    exclusions: [],
  }
  const faults = ['I am not receiving a verification code.', 'I am no longer receiving a verification code.',
    'El codigo no llega.', '\u6536\u4e0d\u5230\u9a8c\u8bc1\u7801\u3002']
  const desk = localDesk()
  const clients: ReturnType<typeof createAssistant>[] = []
  const fresh = () => {
    const client = createAssistant({ ...desk, meko: false, now: () => now })
    clients.push(client)
    return client
  }
  context.after(async () => { for (const client of clients) await client.close() })
  let state = resolveTicket(emptyWorkspace(), ticket(8500, faults[0]), 'Use the reviewed delivery procedure.', true,
    { now, lesson: delivery })
  const id = state.memories[0].id
  state = approveTranslation(state, id, 'es', 'Usa el procedimiento revisado de entrega.', now)
  state = approveTranslation(state, id, 'zh', '\u4f7f\u7528\u5df2\u5ba1\u6838\u7684\u53d1\u9001\u65b9\u6848\u3002', now)
  assert.equal((await fresh().run({ action: 'publish', approved: approvedVersion(state.memories[0]) })).result?.action, 'publish')
  for (const [index, text] of faults.entries()) {
    assert.deepEqual(findIssues(text), [])
    assert.equal(lessonMatches(delivery, text), true)
    const { id, subject, message, agent } = ticket(8501 + index, text)
    const response = await fresh().run({ action: 'recall', ticket: { id, subject, message, agent } })
    assert.equal(response.error, undefined)
    assert.equal(response.result?.action, 'draft')
    if (response.result?.action !== 'draft') assert.fail('The delivery fault must reuse its approved fix.')
    assert.equal(response.result.source, 'verified')
    assert.equal(response.connection.used.generations, 0)
  }
})

const accessLesson: Lesson = {
  title: 'Panel ordering persistence', conditions: ['panel', 'ordering', 'resets', 'reload'], exclusions: [],
}
const hypothesisLesson: Lesson = {
  title: 'Dashboard feature failure', conditions: ['dashboard', 'blank', 'beta flag | feature switch'], exclusions: [],
}
const confirmationPairs: { lesson: Lesson; confirmed: string; uncertain: string; missing: string }[] = [
  {
    lesson: accessLesson, missing: 'Confirmed access prerequisites',
    confirmed: 'The panel ordering resets on reload. I own it and can edit its settings.',
    uncertain: 'The panel ordering resets on reload. I do not know who owns it or whether I have permission to save.',
  },
  {
    lesson: accessLesson, missing: 'Confirmed access prerequisites',
    confirmed: 'The panel ordering resets on reload. Its editing permission is confirmed.',
    uncertain: 'The panel ordering resets on reload. Its editing permission is unconfirmed.',
  },
  {
    lesson: accessLesson, missing: 'Confirmed access prerequisites',
    confirmed: 'The panel ordering resets on reload. I am sure I can edit its settings.',
    uncertain: 'The panel ordering resets on reload. I am not sure whether I can edit its settings.',
  },
  {
    lesson: hypothesisLesson, missing: 'beta flag | feature switch',
    confirmed: 'The dashboard is blank with the beta flag enabled.',
    uncertain: 'The dashboard is blank. A colleague suggested the beta flag as a possible cause.',
  },
  {
    lesson: hypothesisLesson, missing: 'beta flag | feature switch',
    confirmed: 'The dashboard is blank. The beta flag is definitely enabled.',
    uncertain: 'The dashboard is blank. Maybe the beta flag is enabled.',
  },
  {
    lesson: hypothesisLesson, missing: 'beta flag | feature switch',
    confirmed: 'The dashboard is blank. We confirmed the beta flag is enabled.',
    uncertain: 'The dashboard is blank. The beta flag might be the cause.',
  },
]

for (const [index, pair] of confirmationPairs.entries()) {
  test(`independent confirmation pair ${index + 1} distinguishes evidence from an unresolved prerequisite`, () => {
    assert.equal(lessonMatches(pair.lesson, pair.confirmed), true)
    const evidence = lessonEvidence(pair.lesson, pair.uncertain)
    assert.equal(evidence.matched, false)
    assert.ok(evidence.missing.includes(pair.missing))
    assert.deepEqual(evidence.denied, [])
    assert.throws(() => resolveTicket(emptyWorkspace(), ticket(8600 + index, pair.uncertain), 'Reviewed procedure.', true,
      { now, lesson: pair.lesson }))
  })
}

test('unrelated uncertainty and an independently affirmed alternative do not veto expert rules', () => {
  for (const text of [
    'The panel ordering resets on reload. I do not know why this happens. I can edit its settings.',
    'The panel ordering resets on reload. I own it. Could a browser extension explain this?',
    'The panel ordering resets on reload. I am not sure why my editable panel behaves this way.',
    'The panel ordering resets on reload. I do not know who owns the unrelated printer.',
    'The panel ordering resets on reload. The other printer permission is unconfirmed.',
  ]) assert.equal(lessonMatches(accessLesson, text), true, text)
  for (const text of [
    'The dashboard is blank with the beta flag enabled. Perhaps a browser extension is responsible.',
    'The dashboard is blank. A colleague suggested the beta flag as a possible cause, but the feature switch is definitely enabled.',
    'The dashboard is blank. The beta flag might be the cause, but the beta flag is definitely enabled.',
  ]) assert.equal(lessonMatches(hypothesisLesson, text), true, text)
})

test('candidate retrieval remains literal and independent from specialist approval checks', () => {
  for (const pair of confirmationPairs) {
    assert.equal(lessonCandidate(pair.lesson, pair.confirmed), true)
    assert.equal(lessonCandidate(pair.lesson, pair.uncertain), true)
    assert.equal(lessonMatches(pair.lesson, pair.uncertain), false)
  }
  for (const [, text] of held) assert.equal(lessonCandidate(lesson, text), true)
  const excluded = { ...hypothesisLesson, exclusions: ['offline'] }
  const text = 'The dashboard is blank with the beta flag enabled while offline.'
  assert.equal(lessonCandidate(excluded, text), true)
  assert.equal(lessonMatches(excluded, text), false)
  assert.equal(lessonCandidate(hypothesisLesson, 'A dashboard is blank.'), false)
  assert.equal(lessonCandidate(hypothesisLesson, 'The dashboard has a blankish beta flag.'), false)
  assert.equal(lessonCandidate({ ...hypothesisLesson, conditions: [] }, text), false)
})

test('publication and fresh recall require confirmed access and an affirmed matching cause', async context => {
  context.mock.method(globalThis, 'fetch', async () => { assert.fail('No network request is allowed.') })
  const desk = localDesk()
  const clients: ReturnType<typeof createAssistant>[] = []
  const fresh = () => {
    const client = createAssistant({ ...desk, meko: false, now: () => now })
    clients.push(client)
    return client
  }
  context.after(async () => { for (const client of clients) await client.close() })
  let state = emptyWorkspace()
  const publisher = fresh()
  for (const [index, pair] of [confirmationPairs[0], confirmationPairs[3]].entries()) {
    state = resolveTicket(state, ticket(8700 + index, pair.confirmed), `Use reviewed procedure ${index + 1}.`, true,
      { now, lesson: pair.lesson })
    const response = await publisher.run({ action: 'publish', approved: approvedVersion(state.memories[0]) })
    assert.equal(response.error, undefined)
    assert.equal(response.result?.action, 'publish')
  }
  let index = 8800
  for (const pair of confirmationPairs) {
    for (const [text, expected] of [[pair.confirmed, 'draft'], [pair.uncertain, 'miss']] as const) {
      const request = ticket(index++, text)
      const { id, subject, message, agent } = request
      const response = await fresh().run({ action: 'recall', ticket: { id, subject, message, agent } })
      assert.equal(response.error, undefined)
      assert.equal(response.result?.action, expected, text)
      assert.equal(response.connection.used.generations, 0)
      if (response.result?.action === 'draft') {
        assert.equal(response.result.source, 'verified')
        assert.equal(response.result.independent, true)
        assert.equal(response.result.fix, investigate(request, state.memories, now).fix)
      } else assert.equal(investigate(request, state.memories, now).fix, '')
    }
  }
})
