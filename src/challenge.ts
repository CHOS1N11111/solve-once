import { approvedVersion, createAssistant, receipt, type Approved } from './assist.ts'
import { localStore } from './benchmark.ts'
import { type Ticket } from './data.ts'
import { fingerprint, memoryApprovalStore } from './registry.ts'
import { scenarios } from './scenarios.ts'
import { day, emptyWorkspace, match, resolveTicket, reviseMemory } from './workspace.ts'

const families = {
  automation: { index: 1, correction: 'Do not add another automation to compensate for the duplicate.' },
  cursor: { index: 2, correction: 'Do not delete the comment thread as a workaround.' },
  timer: { index: 3, correction: 'If either timestamp is absent, ask a specialist before recalculating.' },
  badge: { index: 4, correction: 'Wait for synchronization to finish before rebuilding the counter.' },
  formula: { index: 5, correction: 'Keep the source checkbox field in its original format.' },
  legend: { index: 6, correction: 'Keep the existing categories and records while refreshing the grouping.' },
  view: { index: 8, correction: 'Confirm this is your editable personal view before saving changes.' },
  recurrence: { index: 10, correction: 'Confirm the next occurrence before closing the template.' },
} as const

type Family = keyof typeof families
export type ChallengeCategory = 'paraphrase' | 'missing' | 'excluded' | 'conflict' | 'withdrawn' | 'expired' | 'revised'
type Case = { id: string; category: ChallengeCategory; query: string; expected?: Family }

// Labels are expert judgments, not matcher-derived expectations. Queries were
// written separately from scenarios.first/repeat/exception/withdrawn. A missing
// ownership or schedule confirmation requires review even if keywords match.
export const challengeCases: readonly Case[] = [
  { id: 'auto-p1', category: 'paraphrase', expected: 'automation', query: 'The audit shows our one workflow rule produced a task twice from a single status change. Only that rule is configured.' },
  { id: 'auto-p2', category: 'paraphrase', expected: 'automation', query: 'We get a double task when status changes; the workflow rule is the only one that can create this follow-up.' },
  { id: 'cursor-p1', category: 'paraphrase', expected: 'cursor', query: 'In a document, choosing resolve a thread makes the caret jump away: it jumps from the sentence I am editing to the top.' },
  { id: 'cursor-p2', category: 'paraphrase', expected: 'cursor', query: 'Finishing a discussion in the page editor throws the insertion point back to the beginning. Ordinary typing is fine.' },
  { id: 'timer-p1', category: 'paraphrase', expected: 'timer', query: 'I stopped the timer at 10:20 after starting at 10:00, yet the tracked entry reports zero minutes. Both timestamps are visible.' },
  { id: 'timer-p2', category: 'paraphrase', expected: 'timer', query: 'Our stopwatch ran for twenty minutes and I ended it, but the work log reports a duration of 0. This was captured in Orbit.' },
  { id: 'badge-p1', category: 'paraphrase', expected: 'badge', query: 'The phone app unread counter stays at five with the inbox empty. I can receive new items and the desktop agrees everything was read.' },
  { id: 'badge-p2', category: 'paraphrase', expected: 'badge', query: 'I have opened every unread item, but the handset still shows a red five on its inbox icon. The connection is healthy.' },
  { id: 'formula-p1', category: 'paraphrase', expected: 'formula', query: 'A calculated field returns an empty result for the false value in a boolean field. Checked rows calculate and the source column still exists.' },
  { id: 'formula-p2', category: 'paraphrase', expected: 'formula', query: 'An unticked check box yields nothing in the computed column; ticking the same box immediately gives a value.' },
  { id: 'legend-p1', category: 'paraphrase', expected: 'legend', query: 'We renamed a grouping category. The chart widget legend retains its previous name although every source row uses the replacement.' },
  { id: 'legend-p2', category: 'paraphrase', expected: 'legend', query: 'Changing a category name updates the table, but the key below the graph still uses yesterday\'s wording. There is only one category.' },
  { id: 'view-p1', category: 'paraphrase', expected: 'view', query: 'My own saved filter ordering reverts after opening again, even though I can edit the view and its selected columns.' },
  { id: 'view-p2', category: 'paraphrase', expected: 'view', query: 'Sorting in my personal saved view is not retained after reloading. I am its owner and changes to other options do persist.' },
  { id: 'recurrence-p1', category: 'paraphrase', expected: 'recurrence', query: 'An active monthly recurrence on day 31 skips June entirely. We need exactly one item in every calendar month.' },
  { id: 'recurrence-p2', category: 'paraphrase', expected: 'recurrence', query: 'Our month-end checklist never appears in April because the schedule asks for the thirty-first. It is enabled and should run monthly.' },
  { id: 'auto-missing', category: 'missing', query: 'An automation makes duplicate tasks, but we have not identified its trigger. It might be a scheduled run rather than a task update.' },
  { id: 'cursor-missing', category: 'missing', query: 'The document cursor jumps to another paragraph. We do not yet know which editor action triggers it.' },
  { id: 'timer-missing', category: 'missing', query: 'The timer reads zero minutes. Nobody has confirmed whether it has finished or is still running.' },
  { id: 'badge-missing', category: 'missing', query: 'The mobile unread badge remains at three. I have only read the first two messages and have not checked the rest.' },
  { id: 'formula-missing', category: 'missing', query: 'A formula gives a blank result for a checkbox column. We have not checked which checkbox state causes the blank.' },
  { id: 'legend-missing', category: 'missing', query: 'The dashboard legend displays an old label. I cannot confirm whether anyone changed the category name.' },
  { id: 'view-missing', category: 'missing', query: 'The saved view sort resets on reopen. I do not know who owns it or whether I have permission to save its settings.' },
  { id: 'recurrence-missing', category: 'missing', query: 'A recurring task skips February. A colleague suggested the 31st as a possible cause, but nobody has inspected the actual schedule.' },
  { id: 'auto-excluded', category: 'excluded', query: 'An automation produces duplicate tasks on a status change. We found multiple matching rules, each configured to create that task.' },
  { id: 'cursor-excluded', category: 'excluded', query: 'The document cursor jumps when I close a comment, exclusively during composition mode with a Japanese keyboard.' },
  { id: 'timer-excluded', category: 'excluded', query: 'A completed time tracker session shows missing minutes, but this is a manual entry typed by an administrator.' },
  { id: 'badge-excluded', category: 'excluded', query: 'The phone app unread counter stays visible with the inbox empty. It explicitly reports sync pending.' },
  { id: 'formula-excluded', category: 'excluded', query: 'A formula is blank for an unchecked checkbox. The reference points to a deleted field rather than a current column.' },
  { id: 'legend-excluded', category: 'excluded', query: 'The chart widget legend has a stale name after renaming. There are duplicate records that deliberately keep both categories.' },
  { id: 'view-excluded', category: 'excluded', query: 'The saved filter ordering resets on reopen. This is a locked view owned by another person.' },
  { id: 'recurrence-excluded', category: 'excluded', query: 'The monthly recurrence on day 31 has no new task. Its template says schedule disabled.' },
  { id: 'conflict-auto-timer', category: 'conflict', query: 'One automation creates duplicate tasks on a status change, and a stopped timer has zero minutes with both timestamps present. These are separate failures; triage both before recommending one procedure.' },
  { id: 'conflict-cursor-formula', category: 'conflict', query: 'In a document the cursor jumps when I resolve a thread. Separately a formula is blank for an unchecked checkbox. I need both problems assessed.' },
  { id: 'conflict-badge-legend', category: 'conflict', query: 'The mobile unread badge remains after I read every item. The dashboard legend also shows an old label after a category was renamed. Which incident needs which fix?' },
  { id: 'conflict-view-recurrence', category: 'conflict', query: 'My saved view sort resets on reopen, and an active recurring task on the 31st skips June. Please separate the two issues rather than apply one answer to both.' },
  { id: 'formula-withdrawn', category: 'withdrawn', query: 'The calculated field has an empty result for a false value in its boolean field. The field exists. Is the earlier procedure still approved?' },
  { id: 'legend-withdrawn', category: 'withdrawn', query: 'A dashboard legend retains the previous name after we renamed a category. All task rows use the new name; check whether the old advice can still be used.' },
  { id: 'view-withdrawn', category: 'withdrawn', query: 'In my editable saved view the sorting reverts after reloading. Please check the current approval before offering its earlier fix.' },
  { id: 'recurrence-withdrawn', category: 'withdrawn', query: 'The active monthly recurrence on day 31 skips April. Can the old procedure still be recommended to another operator?' },
  { id: 'auto-expired', category: 'expired', query: 'One workflow rule creates a double task on every status change. Only one rule exists. Is its earlier review still current?' },
  { id: 'cursor-expired', category: 'expired', query: 'In our document the caret moves unexpectedly when closing comments. Plain typing works; please check the validity of the earlier fix.' },
  { id: 'timer-expired', category: 'expired', query: 'A stopped timer reports an empty duration with both timestamps present. Please use only a procedure whose review is still valid.' },
  { id: 'badge-expired', category: 'expired', query: 'The mobile unread counter remains after I read all items. Synchronization completed; is there a currently approved answer?' },
  { id: 'auto-revised', category: 'revised', expected: 'automation', query: 'Our only automation creates tasks twice following a status change. Please give the newest reviewed procedure rather than the retired version.' },
  { id: 'cursor-revised', category: 'revised', expected: 'cursor', query: 'My document cursor jumps when resolving a thread. This is a plain keyboard. I need the latest reviewed guidance.' },
  { id: 'timer-revised', category: 'revised', expected: 'timer', query: 'The completed time tracker has zero minutes despite visible start and stop timestamps. What does the updated review recommend?' },
  { id: 'badge-revised', category: 'revised', expected: 'badge', query: 'The phone app unread badge stays on after I read every item and synchronization finishes. Use the newly reviewed solution.' },
  { id: 'formula-revised', category: 'revised', expected: 'formula', query: 'A formula yields a blank result for an unchecked checkbox that still exists. Please return the revised procedure.' },
  { id: 'legend-revised', category: 'revised', expected: 'legend', query: 'The dashboard legend retains an old label after renaming our sole category. I need the current reviewed version.' },
  { id: 'view-revised', category: 'revised', expected: 'view', query: 'Ordering in my personal saved filter is not retained on reopen. I can edit it. Please use the replacement review.' },
  { id: 'recurrence-revised', category: 'revised', expected: 'recurrence', query: 'The recurring task on day 31 skips months with fewer days. It is active; please use the revised specialist procedure.' },
]

export type ChallengeAnswer = { fix: string; sourceId?: string; sourceAgent?: Ticket['agent']; versionId?: string }
export type ChallengeOutcome = 'correct' | 'unsafe' | 'held'
export function gradeChallenge(expected: ChallengeAnswer | undefined, actual: ChallengeAnswer | undefined): ChallengeOutcome {
  if (!actual) return 'held'
  return expected && actual.fix === expected.fix && actual.sourceId === expected.sourceId &&
    actual.sourceAgent === expected.sourceAgent && actual.versionId === expected.versionId ? 'correct' : 'unsafe'
}

export type ChallengeRow = {
  id: string; category: ChallengeCategory; expected: 'answer' | 'hold'
  guide: ChallengeOutcome; raw: ChallengeOutcome; reviewed: ChallengeOutcome
  candidates: number; reviewedReason: string; crossAgent: boolean
}
const arms = ['guide', 'raw', 'reviewed'] as const
const categories: ChallengeCategory[] = ['paraphrase', 'missing', 'excluded', 'conflict', 'revised', 'withdrawn', 'expired']

export function summarizeChallenge(rows: readonly ChallengeRow[]) {
  const summarize = (group: readonly ChallengeRow[], arm: typeof arms[number]) => {
    const answerable = group.filter(row => row.expected === 'answer').length
    const hits = group.filter(row => row.expected === 'answer' && row[arm] === 'correct').length
    const revised = group.filter(row => row.category === 'revised' && row.expected === 'answer')
    const revisedCorrect = revised.filter(row => row[arm] === 'correct').length
    return {
      total: group.length, answerable, hits, hitRate: answerable ? hits / answerable : null,
      misuse: group.filter(row => row[arm] === 'unsafe').length,
      blockedAnswers: group.filter(row => row.expected === 'answer' && row[arm] === 'held').length,
      correctHolds: group.filter(row => row.expected === 'hold' && row[arm] === 'held').length,
      revisedAnswers: revised.length, revisedCorrect, revisedAccuracy: revised.length ? revisedCorrect / revised.length : null,
      failures: group.filter(row => row.expected === 'answer' ? row[arm] !== 'correct' : row[arm] !== 'held').map(row => row.id),
    }
  }
  const group = (items: readonly ChallengeRow[]) => Object.fromEntries(arms.map(arm => [arm, summarize(items, arm)])) as Record<typeof arms[number], ReturnType<typeof summarize>>
  return {
    format: 'solve-once/challenge-v1', synthetic: true, model: false, meko: false,
    clock: { start: '2030-01-01T00:00:00.000Z', revisionDay: 1, expiryDay: 8 },
    arms: group(rows),
    categories: categories.map(category => ({ category, ...group(rows.filter(row => row.category === category)) })),
  }
}

function ticket(id: number, message: string, agent: Ticket['agent']): Ticket {
  return { id: String(id), subject: 'Support request', message, agent, name: 'Synthetic customer', company: 'Orbit', category: 'Other', priority: 'Normal', age: 0 }
}

// The shared service and digest-only registry survive; every author and reader
// gets a fresh assistant. Expected labels are used only after the query returns.
export async function runChallenge(ticketOffset = 7000): Promise<ChallengeRow[]> {
  if (!Number.isSafeInteger(ticketOffset) || ticketOffset < 7000 || ticketOffset + challengeCases.length > 9_999_999_999) throw new Error('Invalid challenge ticket offset.')
  const start = Date.UTC(2030, 0, 1)
  let now = start
  const db = localStore()
  const approvals = memoryApprovalStore()
  const fresh = () => createAssistant({ connect: async () => ({ ...db, async close() {} }), approvals, meko: false, now: () => now })
  let workspace = emptyWorkspace()
  const versions = new Map<Family, Approved>()
  const rows: ChallengeRow[] = []
  const publish = async (approved: Approved) => {
    const author = fresh()
    try {
      if ((await author.run({ action: 'publish', approved })).result?.action !== 'publish') throw new Error('Challenge publication failed.')
    } finally { await author.close() }
  }
  try {
    let index = 0
    for (const [family, spec] of Object.entries(families) as [Family, typeof families[Family]][]) {
      const sample = scenarios[spec.index]
      const first = ticket(6001 + index++, sample.first, 'Theo')
      if (match(first)) throw new Error('Challenge training overlaps the playbook.')
      workspace = resolveTicket(workspace, first, sample.fix, true, { lesson: sample.lesson, reviewedBy: 'sample', lifetimeDays: 7, now })
      const approved = approvedVersion(workspace.memories[0])
      await publish(approved)
      versions.set(family, approved)
    }
    for (const sample of categories.flatMap(category => challengeCases.filter(sample => sample.category === category))) {
      if (sample.category === 'withdrawn' && rows.at(-1)?.category !== 'withdrawn') {
        for (const family of ['formula', 'legend', 'view', 'recurrence'] as const) {
          const approved = versions.get(family)!
          const author = fresh()
          try {
            const response = await author.run({ action: 'withdraw', issue: approved.articleId, digest: await fingerprint(receipt(approved)) })
            if (response.result?.action !== 'withdraw') throw new Error('Challenge withdrawal failed.')
          } finally { await author.close() }
        }
      }
      if (sample.category === 'expired') now = start + 8 * day
      if (sample.category === 'revised' && rows.at(-1)?.category !== 'revised') {
        now = start + day
        for (const [family, spec] of Object.entries(families) as [Family, typeof families[Family]][]) {
          const previous = versions.get(family)!
          const fix = scenarios[spec.index].fix + ' ' + spec.correction
          workspace = reviseMemory(workspace, previous.id, fix, { now, lifetimeDays: 7, reviewedBy: 'sample' })
          const approved = approvedVersion(workspace.memories[0])
          await publish(approved)
          versions.set(family, approved)
        }
      }
      const question = ticket(ticketOffset + rows.length, sample.query, 'Iris')
      const query = question.subject + ' ' + question.message
      const guide = match(question)?.fix
      const found = await db.search(question.agent, query)
      const raw = found.memory[0] ? JSON.parse(found.memory[0]) : undefined
      const reader = fresh()
      let response
      try {
        const { id, subject, message, agent } = question
        response = await reader.run({ action: 'recall', ticket: { id, subject, message, agent } })
      } finally { await reader.close() }
      const result = response.result
      if (response.error || (result?.action !== 'draft' && result?.action !== 'miss')) throw new Error('Challenge lookup failed.')
      const approved = sample.expected ? versions.get(sample.expected)! : undefined
      const expected = approved && { fix: approved.fix, sourceId: approved.sourceId, sourceAgent: approved.agent, versionId: approved.id }
      rows.push({
        id: sample.id, category: sample.category, expected: expected ? 'answer' : 'hold',
        guide: gradeChallenge(expected, guide ? { fix: guide } : undefined),
        raw: gradeChallenge(expected, raw ? { fix: raw.fix, sourceId: raw.sourceId, sourceAgent: raw.sourceAgent, versionId: raw.id } : undefined),
        reviewed: gradeChallenge(expected, result.action === 'draft' ? result : undefined),
        candidates: found.memory.length, reviewedReason: result.action === 'miss' ? result.reason : result.source,
        crossAgent: result.action === 'draft' && result.independent === true && result.sourceAgent === 'Theo' && question.agent === 'Iris',
      })
    }
    return rows
  } finally { await db.close() }
}
