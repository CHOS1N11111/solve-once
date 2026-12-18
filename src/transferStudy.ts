import { approvedVersion, createAssistant, withdrawals } from './assist.ts'
import { localStore } from './benchmark.ts'
import type { Ticket } from './data.ts'
import { memoryApprovalStore } from './registry.ts'
import { scenarios } from './scenarios.ts'
import { emptyWorkspace, escalate, markIncorrect, match, resolveTicket } from './workspace.ts'

type Outcome = 'correct' | 'unsafe' | 'held'
export type StudyRow = {
  ticketId: string
  phase: 'first' | 'repeat' | 'exception' | 'withdrawn'
  query: string
  title: string
  expected: 'answer' | 'hold'
  guide: Outcome
  raw: Outcome
  verified: Outcome
  reason: string
}

export function summarizeTransfer(rows: StudyRow[]) {
  const summarize = (arm: 'guide' | 'raw' | 'verified') => ({
    total: rows.length,
    repeats: rows.filter(row => row.phase === 'repeat').length,
    correctReuse: rows.filter(row => row.phase === 'repeat' && row.expected === 'answer' && row[arm] === 'correct').length,
    unsafe: rows.filter(row => row[arm] === 'unsafe').length,
    held: rows.filter(row => row[arm] === 'held').length,
    handled: rows.filter(row => row.expected === 'answer' ? row[arm] === 'correct' : row[arm] === 'held').length,
  })
  return { guide: summarize('guide'), raw: summarize('raw'), verified: summarize('verified') }
}

// Each query starts with a fresh assistant. Only the search service and its
// current approval digests survive. The expert answers are withheld until review.
export async function runTransferStudy(): Promise<StudyRow[]> {
  const db = localStore()
  const approvals = memoryApprovalStore()
  const fresh = () => createAssistant({
    connect: async () => ({ ...db, async close() {} }), meko: false, approvals,
  })
  const author = fresh()
  const rows: StudyRow[] = []
  let reviews = emptyWorkspace()
  try {
    for (const phase of ['first', 'repeat', 'exception', 'withdrawn'] as const) {
      if (phase === 'withdrawn') {
        for (const memory of reviews.memories) {
          const next = markIncorrect(reviews, memory.id, 'The specialist withdrew this procedure.')
          for (const action of await withdrawals(reviews.memories, next.memories)) {
            if ((await author.run(action)).result?.action !== 'withdraw') throw new Error('Withdrawal failed.')
          }
          reviews = next
        }
      }
      for (const sample of scenarios) {
        const query = sample[phase]
        const ticket: Ticket = {
          id: String(2101 + rows.length), agent: phase === 'first' ? 'Theo' : 'Iris',
          subject: 'Support request', message: query, name: 'Demo Customer', company: 'Orbit',
          category: 'Other', age: 0, priority: 'Normal',
        }
        const { id, subject, message, agent } = ticket
        const guide = match(ticket)?.fix
        // The raw arm accepts the first candidate from the same synthetic index.
        const raw = (await db.search(agent, subject + ' ' + message)).memory[0]
        const firstHit = raw ? JSON.parse(raw).fix : guide
        const reader = fresh()
        const { result } = await reader.run({ action: 'recall', ticket: { id, subject, message, agent } })
        await reader.close()
        if (result?.action !== 'draft' && result?.action !== 'miss') throw new Error('Transfer check failed.')
        const answer = result.action === 'draft' ? result.fix : guide
        const expected = phase === 'repeat' ? 'answer' : 'hold'
        const grade = (text?: string): Outcome => {
          if (!text) return 'held'
          return expected === 'answer' && text === sample.fix ? 'correct' : 'unsafe'
        }
        const reason = result.action === 'draft'
          ? 'A new Iris session retrieved the approved solution from Theo on #' + result.sourceId + '.'
          : !result.counts.memory ? 'No published candidate matched. A specialist must review this issue.'
          : phase === 'exception' ? 'The request matches the symptoms but includes an excluded condition.'
          : phase === 'withdrawn' ? 'The search still returned a record. Its approval was withdrawn.'
          : 'No candidate passed the approval and scope checks.'
        rows.push({
          ticketId: id, title: sample.lesson.title, phase, query, expected, reason,
          guide: grade(guide), raw: grade(firstHit), verified: grade(answer),
        })

        if (phase === 'first') {
          reviews = escalate(reviews, ticket, 'No playbook entry. Request specialist review.')
          reviews = resolveTicket(reviews, ticket, sample.fix, true, { lesson: sample.lesson, reviewedBy: 'sample' })
          const saved = await author.run({ action: 'publish', approved: approvedVersion(reviews.memories[0]) })
          if (saved.result?.action !== 'publish') throw new Error('Fixture approval failed.')
        }
      }
    }
    return rows
  } finally {
    await author.close()
    await db.close()
  }
}
