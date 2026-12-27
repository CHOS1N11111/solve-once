import type { ContextStore } from '../tools/meko.ts'
import { expected, type Article, type Ticket } from './data.ts'
import { findIssues } from './languages.ts'
import { lessonMatches, validLesson } from './learning.ts'
import { match } from './workspace.ts'
import { passesRubric } from './rubric.ts'

export type Sample = {
  ticketId: string
  agent: Ticket['agent']
  issue: string
  phase: 'first' | 'repeat'
  sourceId?: string
  sourceAgent?: Ticket['agent']
  correct: boolean
  elapsedMs: number
  tokens: number
  steps: string[]
  baseline?: { tokens: number; elapsedMs: number; steps: string[]; correct: boolean }
}

export type Report = { mode: 'local' | 'meko'; samples: Sample[] }

type Receipt = { text: string; fix: string; sourceId: string; sourceAgent: Ticket['agent'] }

export function matchesFixture(ticket: Ticket, issue: string | undefined, response: string) {
  if (!issue || issue !== expected[ticket.id]) return false
  return passesRubric(issue, response)
}

function guideContext(query: string, article: Article) {
  return `${query}\nGuide: ${article.title}\nEvidence: ${article.excerpt}\nProposed fix: ${article.fix}`
}

function verifiedContext(query: string, fix: string) {
  return `${query}\nVerified fix: ${fix}`
}

// Enumerate both possible inputs without running a search or assuming its outcome.
export function fixtureContexts(ticket: Ticket) {
  const query = `${ticket.subject} ${ticket.message}`
  const article = match(ticket)
  return article ? [guideContext(query, article), verifiedContext(query, article.fix)] : [query]
}

export async function benchmark(
  store: ContextStore,
  input: Ticket[],
  runId: string,
  count: (prompt: string) => number,
): Promise<Sample[]> {
  if (!runId.trim()) throw new Error('A unique run ID is required.')
  const receipts = new Map<string, Receipt>()
  const samples: Sample[] = []

  for (const ticket of input) {
    const steps: string[] = []
    const start = performance.now()
    const query = `${ticket.subject} ${ticket.message}`
    const result = await store.search(ticket.agent, query)
    steps.push('Search shared context')
    const article = match(ticket)
    steps.push('Identify issue')
    const receipt = article ? receipts.get(article.id) : undefined
    const phase = receipt ? 'repeat' : 'first'
    const verified = receipt ? result.memory.includes(receipt.text) : false
    if (receipt) steps.push('Verify approved receipt')
    let response = ''
    let context = query

    if (article && verified && receipt) {
      response = receipt.fix
      context = verifiedContext(query, response)
      steps.push('Reuse approved fix')
    } else if (article) {
      response = article.fix
      context = guideContext(query, article)
      steps.push('Prepare guide response')
      // Fixture approval is a local simulation, with no invented reviewer delay.
      const reviewed = { fix: response, title: article.title, issue: article.id }
      steps.push('Simulate fixture approval')
      if (!receipt) {
        const approved = {
          fix: reviewed.fix,
          sourceId: ticket.id,
          sourceAgent: ticket.agent,
          text: JSON.stringify({
            runId, issue: article.id, title: article.title, fix: response,
            sourceId: ticket.id, sourceAgent: ticket.agent,
          }),
        }
        await store.save(ticket.agent, approved.text)
        steps.push('Save approved fix')
        receipts.set(article.id, approved)
      }
    } else {
      steps.push('Flag for human review')
    }

    const elapsedMs = performance.now() - start
    const tokens = count(context)
    // Evaluation labels never select a guide, authorize a memory, or compose an answer.
    const correct = matchesFixture(ticket, article?.id, response)
    // Independently resolve the same ticket against the same guide, without memory or I/O.
    const baselineStart = performance.now()
    const baselineArticle = match(ticket)
    const baselineSteps = ['Identify issue']
    let baselineContext = query
    let baselineResponse = ''
    if (baselineArticle) {
      baselineResponse = baselineArticle.fix
      baselineContext = guideContext(query, baselineArticle)
      baselineSteps.push('Prepare guide response')
      const reviewed = { fix: baselineResponse, title: baselineArticle.title, issue: baselineArticle.id }
      baselineResponse = reviewed.fix
      baselineSteps.push('Simulate fixture approval')
    } else {
      baselineSteps.push('Flag for human review')
    }
    const baselineElapsedMs = performance.now() - baselineStart
    const baselineTokens = count(baselineContext)
    const baselineCorrect = matchesFixture(ticket, baselineArticle?.id, baselineResponse)
    samples.push({
      ticketId: ticket.id,
      agent: ticket.agent,
      issue: article?.id ?? 'unrecognized',
      phase,
      ...(verified && receipt ? { sourceId: receipt.sourceId, sourceAgent: receipt.sourceAgent } : {}),
      correct, elapsedMs, tokens, steps,
      baseline: { tokens: baselineTokens, elapsedMs: baselineElapsedMs, steps: baselineSteps, correct: baselineCorrect },
    })
  }
  return samples
}

// Candidate retrieval is deliberately broader than approval. A similar issue may
// be excluded, expired or withdrawn. The reviewer rules are applied after search.
export function localCandidates(records: string[], query: string): string[] {
  const issues = new Set(findIssues(query).map(article => article.id))
  const candidates = [...new Set([...records].reverse())].flatMap(text => {
    try {
      const { issue, lesson } = JSON.parse(text)
      if (!issues.has(issue) && !(validLesson(lesson) && lessonMatches({ ...lesson, exclusions: [] }, query))) return []
      return [{ text, issue: typeof issue === 'string' && issue.trim() ? issue : undefined }]
    } catch { return [] }
  })
  if (candidates.length <= 5) return candidates.map(candidate => candidate.text)
  // Keep each issue visible before filling remaining slots with older versions.
  const selected = new Set<typeof candidates[number]>()
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (candidate.issue && seen.has(candidate.issue)) continue
    selected.add(candidate)
    if (candidate.issue) seen.add(candidate.issue)
    if (selected.size === 5) break
  }
  for (const candidate of candidates) {
    if (selected.size === 5) break
    selected.add(candidate)
  }
  return candidates.filter(candidate => selected.has(candidate)).map(candidate => candidate.text)
}

// Create a fresh instance per run. Both agents share only this instance's saved memories.
export function localStore(): ContextStore {
  const memory: string[] = []
  let closed = false
  const ensureOpen = () => { if (closed) throw new Error('Local store is closed.') }
  return {
    async search(_agent, query) {
      ensureOpen()
      return {
        memory: localCandidates(memory, query),
        knowledge: [], conversations: [],
      }
    },
    async save(_agent, text) { ensureOpen(); memory.push(text) },
    async close() { memory.length = 0; closed = true },
  }
}
