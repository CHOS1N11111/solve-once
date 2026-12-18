import assert from 'node:assert/strict'
import test from 'node:test'
import { articles, tickets, type Ticket } from '../src/data.ts'
import { guideFix } from '../src/languages.ts'
import {
  approveTranslation, archiveMemory, day, emptyWorkspace, expireMemory, initialWorkspace,
  investigate, markIncorrect, memoryStatus, rejectConflict, resolveConflict, resolveTicket, reuseCount,
  reviseMemory, ticketDecision, upgradeWorkspace, type Memory, type Workspace,
} from '../src/workspace.ts'

const now = Date.now()
const source = tickets.find(ticket => ticket.id === '1024')!
const target = tickets.find(ticket => ticket.id === '1048')!
const third = tickets.find(ticket => ticket.id === '1036')!
const article = articles.find(article => article.id === 'export-large-project')!
const originalFix = 'Export one month at a time and verify the merged CSV has one header.'
const correctedFix = 'Export one week at a time and validate all row counts before merging.'
const chinese: Ticket = { ...target, id: 'demo-zh', subject: 'CSV \u5bfc\u51fa\u5361\u5728 99%', message: '\u8bf7\u5e2e\u52a9\u6211\u3002' }
const spanish: Ticket = { ...target, id: 'demo-es', subject: 'La exportaci\u00f3n CSV se atasca al 99%', message: 'Necesito ayuda.' }

function approve(fix = originalFix, lifetimeDays = 30): Workspace {
  return resolveTicket(emptyWorkspace(), source, fix, true, { now, lifetimeDays })
}

function first(state: Workspace): Memory {
  assert.ok(state.memories[0])
  return state.memories[0]
}

test('reporting an incorrect fix isolates the issue and preserves unrelated memory and source replies', () => {
  const seeded = initialWorkspace(now)
  const csv = investigate(target, seeded.memories, now).memory!
  const unrelated = seeded.memories.find(memory => memory.articleId !== csv.articleId)!
  const snapshot = structuredClone(seeded)
  assert.throws(() => markIncorrect(seeded, csv.id, '  '))
  const withdrawn = markIncorrect(seeded, csv.id, 'Incorrect limits in the published guidance.')
  const decision = investigate(target, withdrawn.memories, now)
  assert.equal(decision.reason, 'incorrect')
  assert.equal(decision.blocked, true)
  assert.equal(decision.memory, undefined)
  assert.equal(decision.fix, '')
  assert.equal(memoryStatus(withdrawn.memories.find(memory => memory.id === unrelated.id)!, now), 'active')
  assert.deepEqual(withdrawn.resolved, seeded.resolved)
  assert.deepEqual(seeded, snapshot)
})

test('an explicit correction creates a linked version without resurrecting the withdrawn one', () => {
  const approved = approve()
  const old = first(approved)
  const withdrawn = markIncorrect(approved, old.id, 'The monthly range was unsafe.')
  const corrected = reviseMemory(withdrawn, old.id, correctedFix, { now: now + 1, lifetimeDays: 7 })
  const revision = first(corrected)
  assert.notEqual(revision.id, old.id)
  assert.equal(revision.replaces, old.id)
  assert.equal(revision.sourceId, old.sourceId)
  assert.equal(revision.reviewedBy, 'alex')
  assert.equal(revision.expiresAt, now + 1 + 7 * day)
  assert.equal(memoryStatus(corrected.memories.find(memory => memory.id === old.id)!, now + 1), 'incorrect')
  assert.equal(investigate(target, corrected.memories, now + 1).fix, correctedFix)
  assert.equal(investigate(target, withdrawn.memories, now + 1).blocked, true)
  assert.throws(() => reviseMemory(withdrawn, old.id, originalFix, { now }))
})

test('incorrect text cannot be shared again through a different ticket', () => {
  const approved = approve()
  const withdrawn = markIncorrect(approved, first(approved).id, 'Wrong guidance.')
  const snapshot = structuredClone(withdrawn)
  assert.throws(() => resolveTicket(withdrawn, target, originalFix, true, { now }))
  assert.deepEqual(withdrawn, snapshot)
  const corrected = reviseMemory(withdrawn, first(approved).id, correctedFix, { now })
  assert.throws(() => resolveTicket(corrected, target, originalFix, true, { now }))
})

test('a later correction cannot bring historically reported incorrect text back into active memory', () => {
  const approved = approve()
  const withdrawn = markIncorrect(approved, first(approved).id, 'Wrong guidance.')
  const corrected = reviseMemory(withdrawn, first(approved).id, correctedFix, { now })
  const snapshot = structuredClone(corrected)
  assert.throws(() => reviseMemory(corrected, first(corrected).id, originalFix, { now }))
  assert.deepEqual(corrected, snapshot)
})

test('translation approval cannot restore a withdrawn version through its previously incorrect translation', () => {
  const approved = approve(article.fix)
  const old = first(approved)
  assert.ok(old.translations.zh)
  const withdrawn = markIncorrect(approved, old.id, 'The guide and its translations describe an unsafe range.')
  const corrected = reviseMemory(withdrawn, old.id, correctedFix, { now })
  const snapshot = structuredClone(corrected)
  assert.throws(() => approveTranslation(corrected, first(corrected).id, 'zh', old.translations.zh!))
  assert.deepEqual(corrected, snapshot)
})

for (const [variant, transform] of [
  ['case changes', (text: string) => text.toUpperCase()],
  ['extra whitespace', (text: string) => '  ' + text.replaceAll(' ', '  \t ') + '\n'],
] as const) {
  test(`shared ticket approval rejects historical incorrect text with ${variant}`, () => {
    const approved = approve()
    const withdrawn = markIncorrect(approved, first(approved).id, 'Wrong guidance.')
    const snapshot = structuredClone(withdrawn)
    assert.throws(() => resolveTicket(withdrawn, target, transform(originalFix), true, { now }))
    assert.deepEqual(withdrawn, snapshot)
  })

  test(`memory revision rejects historical incorrect text with ${variant}`, () => {
    const approved = approve()
    const withdrawn = markIncorrect(approved, first(approved).id, 'Wrong guidance.')
    const corrected = reviseMemory(withdrawn, first(approved).id, correctedFix, { now })
    const snapshot = structuredClone(corrected)
    assert.throws(() => reviseMemory(corrected, first(corrected).id, transform(originalFix), { now }))
    assert.deepEqual(corrected, snapshot)
  })

  test(`translation approval rejects a historical incorrect translation with ${variant}`, () => {
    const approved = approve(article.fix)
    const old = first(approved)
    assert.ok(old.translations.es)
    const withdrawn = markIncorrect(approved, old.id, 'The guidance and its translations are incorrect.')
    const corrected = reviseMemory(withdrawn, old.id, correctedFix, { now })
    const snapshot = structuredClone(corrected)
    assert.throws(() => approveTranslation(corrected, first(corrected).id, 'es', transform(old.translations.es!), now))
    assert.deepEqual(corrected, snapshot)
  })
}

test('translation approval rejects historical incorrect English text placed in a Spanish translation field', () => {
  const approved = approve()
  const old = first(approved)
  const withdrawn = markIncorrect(approved, old.id, 'The English guidance is incorrect.')
  const corrected = reviseMemory(withdrawn, old.id, correctedFix, { now })
  assert.equal(first(corrected).translations.es, undefined)
  const snapshot = structuredClone(corrected)
  assert.throws(() => approveTranslation(corrected, first(corrected).id, 'es', old.fix, now))
  assert.deepEqual(corrected, snapshot)
})

test('shared approval rejects historical incorrect English text submitted for a Spanish ticket', () => {
  const approved = approve()
  const old = first(approved)
  const withdrawn = markIncorrect(approved, old.id, 'The English guidance is incorrect.')
  assert.equal(investigate(spanish, withdrawn.memories, now).language, 'es')
  const snapshot = structuredClone(withdrawn)
  assert.throws(() => resolveTicket(withdrawn, spanish, old.fix, true, { now }))
  assert.deepEqual(withdrawn, snapshot)
})

for (const status of ['incorrect', 'retired'] as const) {
  test(`revision cannot skip a superseding version even after that version becomes ${status}`, () => {
    const approved = approve()
    const old = first(approved)
    const withdrawn = markIncorrect(approved, old.id, 'Original guidance is incorrect.')
    const corrected = reviseMemory(withdrawn, old.id, correctedFix, { now })
    const replacement = first(corrected)
    assert.equal(replacement.replaces, old.id)
    const latest = status === 'incorrect'
      ? markIncorrect(corrected, replacement.id, 'The correction also requires review.', now)
      : archiveMemory(corrected, replacement.id)
    assert.equal(memoryStatus(first(latest), now), status)
    const snapshot = structuredClone(latest)
    assert.throws(() => reviseMemory(latest, old.id, 'Export one day at a time and validate the result.', { now }))
    assert.deepEqual(latest, snapshot)
    if (status === 'incorrect') {
      const next = reviseMemory(latest, replacement.id, 'Export one day at a time and validate the result.', { now })
      assert.equal(first(next).replaces, replacement.id)
    }
  })
}

test('expiry includes the exact boundary and renewal creates a fresh review window', () => {
  const approved = approve(originalFix, 7)
  const old = first(approved)
  assert.equal(old.reviewedAt, now)
  assert.equal(memoryStatus(old, now + 7 * day - 1), 'active')
  assert.equal(memoryStatus(old, now + 7 * day), 'expired')
  assert.equal(investigate(target, approved.memories, old.expiresAt).reason, 'expired')
  assert.equal(investigate(target, approved.memories, old.expiresAt).fix, '')
  const renewed = reviseMemory(approved, old.id, old.fix, { now: old.expiresAt, lifetimeDays: 90 })
  assert.equal(first(renewed).replaces, old.id)
  assert.equal(first(renewed).expiresAt, old.expiresAt + 90 * day)
  assert.equal(memoryStatus(renewed.memories.find(memory => memory.id === old.id)!, old.expiresAt), 'retired')
  assert.equal(investigate(target, renewed.memories, old.expiresAt).fix, old.fix)
  assert.equal(first(approved).archived, false)
})

test('manual expiry persists through serialization and refresh without becoming active again', () => {
  const approved = approve()
  const memory = first(approved)
  const expired = expireMemory(approved, memory.id, now + 1)
  assert.equal(first(approved).expiresAt, now + 30 * day)
  assert.equal(first(expired).expiresAt, now + 1)
  const refreshed = upgradeWorkspace(JSON.parse(JSON.stringify(expired)), now + day)
  assert.equal(first(refreshed).expiresAt, now + 1)
  assert.equal(investigate(target, refreshed.memories, now + day).reason, 'expired')
  assert.throws(() => expireMemory(refreshed, memory.id, now + day))
})

test('natural expiry is not extended by repeated workspace refreshes', () => {
  const approved = approve(originalFix, 7)
  const expiry = first(approved).expiresAt
  const restored = upgradeWorkspace(JSON.parse(JSON.stringify(approved)), expiry + day)
  const restoredAgain = upgradeWorkspace(JSON.parse(JSON.stringify(restored)), expiry + 2 * day)
  assert.equal(first(restoredAgain).reviewedAt, now)
  assert.equal(first(restoredAgain).expiresAt, expiry)
  assert.equal(investigate(target, restoredAgain.memories, expiry + 2 * day).reason, 'expired')
})

test('conflict blocks every candidate order and permits a private case-specific exception without teaching', () => {
  const approved = approve()
  const conflict = resolveTicket(approved, target, correctedFix, true, { now })
  const before = structuredClone(conflict)
  for (const memories of [conflict.memories, [...conflict.memories].reverse()]) {
    const decision = investigate(third, memories, now)
    assert.equal(decision.reason, 'conflict')
    assert.equal(decision.fix, '')
    assert.equal(decision.memory, undefined)
  }
  assert.throws(() => resolveTicket(conflict, third, 'A shared shortcut.', true, { now }))
  const privateReview = resolveTicket(conflict, third, 'A specialist-only exception for this ticket.', false, { now })
  assert.equal(privateReview.resolved[third.id].createdId, undefined)
  assert.equal(privateReview.resolved[third.id].reused, false)
  assert.deepEqual(privateReview.memories, conflict.memories)
  assert.equal(investigate(source, privateReview.memories, now).reason, 'conflict')
  assert.deepEqual(conflict, before)
})

test('explicit conflict review can choose the original and leaves both historical replies intact', () => {
  const approved = approve()
  const original = first(approved)
  const conflict = resolveTicket(approved, target, correctedFix, true, { now })
  const resolvedSnapshot = structuredClone(conflict.resolved)
  const selected = resolveConflict(conflict, original.id, { now: now + 1, lifetimeDays: 90 })
  assert.equal(investigate(third, selected.memories, now + 1).fix, originalFix)
  assert.equal(selected.memories.filter(memory => memoryStatus(memory, now + 1) === 'active').length, 1)
  assert.equal(selected.memories.find(memory => memory.id === original.id)!.expiresAt, now + 1 + 90 * day)
  assert.deepEqual(selected.resolved, resolvedSnapshot)
  assert.equal(ticketDecision(selected, source).fix, originalFix)
  assert.equal(ticketDecision(selected, target).fix, correctedFix)
})

test('English, Chinese and Spanish reuse one approved source with vetted localized text', () => {
  const approved = approve(article.fix)
  const memory = first(approved)
  for (const [ticket, language] of [[target, 'en'], [chinese, 'zh'], [spanish, 'es']] as const) {
    const decision = investigate(ticket, approved.memories, now)
    assert.equal(decision.language, language)
    assert.equal(decision.memory?.id, memory.id)
    assert.equal(decision.memory?.sourceId, source.id)
    assert.equal(decision.fix, guideFix(article, language))
    assert.equal(decision.blocked, false)
  }
  const zhReviewed = resolveTicket(approved, chinese, guideFix(article, 'zh'), true, { now })
  assert.equal(zhReviewed.memories.length, 1)
  assert.equal(zhReviewed.resolved[chinese.id].usedId, memory.id)
  assert.equal(zhReviewed.resolved[chinese.id].reused, true)
  assert.equal(reuseCount(zhReviewed, memory), 1)
})

test('a custom revision pauses missing languages until a translation is explicitly approved', () => {
  const approved = approve(article.fix)
  const revised = reviseMemory(approved, first(approved).id, correctedFix, { now })
  const memory = first(revised)
  const translated = '\u6309\u5468\u5bfc\u51fa\uff0c\u5408\u5e76\u524d\u6838\u5bf9\u884c\u6570\u3002'
  assert.deepEqual(memory.translations, {})
  assert.equal(investigate(target, revised.memories, now).fix, correctedFix)
  const blocked = investigate(chinese, revised.memories, now)
  assert.equal(blocked.reason, 'translation')
  assert.equal(blocked.blocked, true)
  assert.equal(blocked.fix, '')
  assert.throws(() => resolveTicket(revised, chinese, translated, true, { now }))
  assert.throws(() => approveTranslation(revised, memory.id, 'zh', '  '))
  assert.throws(() => approveTranslation(revised, memory.id, 'en', 'Another English version.'))
  const translatedState = approveTranslation(revised, memory.id, 'zh', translated)
  assert.equal(first(revised).translations.zh, undefined)
  assert.equal(investigate(chinese, translatedState.memories, now).fix, translated)
  assert.equal(investigate(chinese, translatedState.memories, now).memory?.id, memory.id)
  assert.equal(investigate(spanish, translatedState.memories, now).reason, 'translation')
  assert.throws(() => approveTranslation(translatedState, memory.id, 'zh', translated))
  const reused = resolveTicket(translatedState, chinese, translated, true, { now })
  assert.equal(reused.memories.length, revised.memories.length)
  assert.equal(reused.resolved[chinese.id].reused, true)
})

test('expired and incorrect sources cannot receive new translation approvals', () => {
  const approved = approve()
  const memory = first(approved)
  assert.throws(() => approveTranslation(expireMemory(approved, memory.id, now), memory.id, 'zh', '\u5bfc\u51fa'))
  assert.throws(() => approveTranslation(markIncorrect(approved, memory.id, 'Wrong.'), memory.id, 'zh', '\u5bfc\u51fa'))
})

test('legacy workspace migration adds review metadata once and preserves published text', () => {
  const legacy = {
    extra: [], escalations: {},
    memories: [{ id: 'legacy-export', articleId: article.id, sourceId: source.id, fix: article.fix, agent: source.agent, archived: false }],
    resolved: {
      [source.id]: { fix: article.fix, articleId: article.id, createdId: 'legacy-export', escalated: false },
      [target.id]: { fix: article.fix, articleId: article.id, usedId: 'legacy-export', escalated: false },
    },
  } as unknown as Workspace
  const snapshot = structuredClone(legacy)
  const upgraded = upgradeWorkspace(legacy, now)
  assert.equal(first(upgraded).reviewedAt, now)
  assert.equal(first(upgraded).expiresAt, now + 30 * day)
  assert.equal(first(upgraded).reviewedBy, 'sample')
  assert.equal(upgraded.resolved[source.id].reviewedBy, 'sample')
  assert.equal(upgraded.resolved[target.id].reviewedBy, 'alex')
  assert.equal(upgraded.resolved[target.id].reused, true)
  assert.equal(upgraded.resolved[target.id].fix, article.fix)
  assert.equal(investigate(chinese, upgraded.memories, now).fix, guideFix(article, 'zh'))
  assert.deepEqual(upgradeWorkspace(upgraded, now + day), upgraded)
  assert.deepEqual(legacy, snapshot)
})

test('legacy competing solutions migrate into a blocked conflict instead of arbitrary reuse', () => {
  const legacy = {
    extra: [], resolved: {}, escalations: {}, memories: [
      { id: 'legacy-a', articleId: article.id, sourceId: source.id, fix: originalFix, agent: source.agent, archived: false },
      { id: 'legacy-b', articleId: article.id, sourceId: target.id, fix: correctedFix, agent: target.agent, archived: false },
    ],
  } as unknown as Workspace
  const upgraded = upgradeWorkspace(legacy, now)
  assert.equal(investigate(third, upgraded.memories, now).reason, 'conflict')
  assert.ok(upgraded.memories.every(memory => memoryStatus(memory, now) === 'conflict'))
  assert.equal(investigate(third, resolveConflict(upgraded, 'legacy-b', { now }).memories, now).fix, correctedFix)
})

test('withdrawal, expiry, retirement and correction never rewrite approved replies or provenance', () => {
  const approved = approve()
  const memory = first(approved)
  const reused = resolveTicket(approved, target, originalFix, true, { now })
  const snapshot = structuredClone(reused.resolved)
  const states = [
    markIncorrect(reused, memory.id, 'Unsafe range.'),
    expireMemory(reused, memory.id, now),
    archiveMemory(reused, memory.id),
    reviseMemory(reused, memory.id, correctedFix, { now }),
  ]
  for (const state of states) {
    assert.deepEqual(state.resolved, snapshot)
    assert.equal(ticketDecision(state, target).fix, originalFix)
    assert.equal(ticketDecision(state, target).memory?.id, memory.id)
    assert.equal(state.resolved[target.id].usedId, memory.id)
    assert.equal(reuseCount(state, memory), 1)
  }
})

for (const selected of ['original', 'replacement'] as const) {
  test(`rejecting both conflicting fixes through the ${selected} candidate quarantines both and permits a new correction`, () => {
    const approved = approve()
    const original = first(approved)
    const unrelated = initialWorkspace(now).memories.find(memory => memory.articleId !== article.id)!
    const withUnrelated = { ...approved, memories: [...approved.memories, unrelated] }
    const conflict = resolveTicket(withUnrelated, target, correctedFix, true, { now })
    const replacementId = conflict.resolved[target.id].createdId!
    assert.ok(replacementId)
    const before = structuredClone(conflict)
    const reason = 'Both versions omit required validation of the export.'
    const rejected = rejectConflict(conflict, selected === 'original' ? original.id : replacementId, '  ' + reason + '  ')

    const rejectedCandidates = rejected.memories.filter(memory => memory.articleId === article.id)
    assert.equal(rejectedCandidates.length, 2)
    for (const memory of rejectedCandidates) {
      assert.equal(memoryStatus(memory, now), 'incorrect')
      assert.equal(memory.archived, true)
      assert.equal(memory.flag, 'incorrect')
      assert.equal(memory.note, reason)
    }
    assert.equal(investigate(third, rejected.memories, now).reason, 'incorrect')
    assert.equal(investigate(third, rejected.memories, now).fix, '')
    assert.equal(investigate(third, rejected.memories, now).blocked, true)
    assert.deepEqual(rejected.memories.find(memory => memory.id === unrelated.id), unrelated)
    assert.deepEqual(rejected.resolved, conflict.resolved)
    assert.deepEqual(rejected.escalations, conflict.escalations)
    assert.deepEqual(conflict, before)
    assert.equal(ticketDecision(rejected, source).fix, originalFix)
    assert.equal(ticketDecision(rejected, target).fix, correctedFix)

    const rejectedSnapshot = structuredClone(rejected)
    for (const fix of [originalFix, correctedFix]) {
      assert.throws(() => resolveTicket(rejected, third, fix, true, { now }))
    }
    assert.throws(() => reviseMemory(rejected, original.id, 'Export one day at a time and reconcile the final row count.', { now }))
    assert.deepEqual(rejected, rejectedSnapshot)

    const repairedFix = 'Export one day at a time and reconcile the final row count.'
    const repaired = reviseMemory(rejected, replacementId, repairedFix, { now })
    assert.equal(first(repaired).replaces, replacementId)
    assert.equal(investigate(third, repaired.memories, now).fix, repairedFix)
    assert.equal(investigate(third, repaired.memories, now).blocked, false)
    assert.deepEqual(repaired.resolved, before.resolved)
    for (const id of [original.id, replacementId]) {
      assert.equal(memoryStatus(repaired.memories.find(memory => memory.id === id)!, now), 'incorrect')
    }
  })
}

test('rejecting a conflict requires a conflict candidate and a nonempty reason', () => {
  const approved = approve()
  const original = first(approved)
  const approvedSnapshot = structuredClone(approved)
  assert.throws(() => rejectConflict(approved, original.id, 'No conflict exists.'))
  assert.throws(() => rejectConflict(approved, 'missing-memory', 'Unknown version.'))
  assert.deepEqual(approved, approvedSnapshot)
  const conflict = resolveTicket(approved, target, correctedFix, true, { now })
  const snapshot = structuredClone(conflict)
  for (const reason of ['', '  \n\t  ']) {
    assert.throws(() => rejectConflict(conflict, original.id, reason))
  }
  assert.deepEqual(conflict, snapshot)
})
