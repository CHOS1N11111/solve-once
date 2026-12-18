import type { ContextStore } from '../tools/meko.ts'
import { articles, expected, type Ticket } from './data.ts'
import { match } from './workspace.ts'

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
}

export type Report = { mode: 'local' | 'meko'; samples: Sample[] }

type Receipt = { text: string; fix: string; sourceId: string; sourceAgent: Ticket['agent'] }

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
      context += `\nVerified fix: ${response}`
      steps.push('Reuse approved fix')
    } else if (article) {
      response = article.fix
      context += `\nGuide: ${article.title}\nEvidence: ${article.excerpt}\nProposed fix: ${response}`
      steps.push('Prepare guide response')
      if (!receipt) {
        const approved = {
          fix: response,
          sourceId: ticket.id,
          sourceAgent: ticket.agent,
          text: JSON.stringify({
            runId, issue: article.id, title: article.title, fix: response,
            sourceId: ticket.id, sourceAgent: ticket.agent,
          }),
        }
        steps.push('Simulate fixture approval')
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
    const correct = Boolean(
      article && article.id === expected[ticket.id] && response === article.fix,
    )
    samples.push({
      ticketId: ticket.id,
      agent: ticket.agent,
      issue: article?.id ?? 'unrecognized',
      phase,
      ...(verified && receipt ? { sourceId: receipt.sourceId, sourceAgent: receipt.sourceAgent } : {}),
      correct, elapsedMs, tokens, steps,
    })
  }
  return samples
}

// Create a fresh instance per run. Both agents share only this instance's saved memories.
export function localStore(): ContextStore {
  const memory: string[] = []
  let closed = false
  const ensureOpen = () => { if (closed) throw new Error('Local store is closed.') }
  return {
    async search(_agent, query) {
      ensureOpen()
      const normalized = ` ${query.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
      const issues = new Set(articles.filter(article => article.terms.every(group =>
        group.some(term => normalized.includes(` ${term} `)))).map(article => article.id))
      return {
        memory: memory.filter(text => {
          try { return issues.has(JSON.parse(text).issue) } catch { return false }
        }).reverse().slice(0, 5),
        knowledge: [], conversations: [],
      }
    },
    async save(_agent, text) { ensureOpen(); memory.push(text) },
    async close() { memory.length = 0; closed = true },
  }
}
