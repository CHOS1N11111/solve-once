import type { Report, Sample } from './benchmark.ts'
import { expected, tickets } from './data.ts'
import type { Workspace } from './workspace.ts'

const limit = 256 * 1024
const steps = new Set([
  'Search shared context', 'Identify issue', 'Verify approved receipt', 'Reuse approved fix',
  'Prepare guide response', 'Simulate fixture approval', 'Save approved fix',
  'Flag for human review', 'Count support context', 'Score response',
])
const fields = ['ticketId', 'agent', 'issue', 'phase', 'correct', 'elapsedMs', 'tokens', 'steps']
const optional = ['sourceId', 'sourceAgent', 'baseline']

function invalid(): never { throw new Error('Invalid evaluation report.') }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function shape(value: Record<string, unknown>, required: string[], extras: string[] = []) {
  if (required.some(key => !Object.hasOwn(value, key)) ||
      Object.keys(value).some(key => !required.includes(key) && !extras.includes(key))) invalid()
}

// Imports validate fixture consistency; the uploaded measurements remain self-reported.
export function parseReport(raw: string): Report {
  if (typeof raw !== 'string' || raw.length > limit || new TextEncoder().encode(raw).length > limit) invalid()
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return invalid() }
  const report = object(parsed)
  shape(report, ['mode', 'samples'])
  if (report.mode !== 'local' && report.mode !== 'meko') invalid()
  if (!Array.isArray(report.samples)) invalid()
  const order = report.samples.length === 2
    ? ['1024', '1048']
    : tickets.slice().reverse().map(ticket => ticket.id)
  if (report.samples.length !== order.length) invalid()
  const paired = report.samples.some(value => Object.hasOwn(object(value), 'baseline'))
  if (paired && report.samples.some(value => !Object.hasOwn(object(value), 'baseline'))) invalid()
  const first = new Map<string, Sample>()
  const samples = report.samples.map((value: unknown, index: number): Sample => {
    const sample = object(value)
    shape(sample, fields, optional)
    const ticket = tickets.find(entry => entry.id === order[index])
    if (!ticket || sample.ticketId !== ticket.id || sample.agent !== ticket.agent ||
        (sample.issue !== expected[ticket.id] && sample.issue !== 'unrecognized') ||
        typeof sample.correct !== 'boolean' ||
        typeof sample.elapsedMs !== 'number' || !Number.isFinite(sample.elapsedMs) || sample.elapsedMs < 0 ||
        typeof sample.tokens !== 'number' || !Number.isSafeInteger(sample.tokens) || sample.tokens < 0 ||
        !Array.isArray(sample.steps) || sample.steps.length === 0 || sample.steps.length > 16 ||
        sample.steps.some(step => typeof step !== 'string' || step.length > 80 || !steps.has(step))) invalid()
    const prior = first.get(sample.issue as string)
    if (sample.phase !== (prior ? 'repeat' : 'first')) invalid()
    const hasSource = Object.hasOwn(sample, 'sourceId')
    if (hasSource !== Object.hasOwn(sample, 'sourceAgent') ||
        (hasSource && (!prior || sample.sourceId !== prior.ticketId || sample.sourceAgent !== prior.agent)) ||
        (sample.issue === 'unrecognized' && sample.correct)) invalid()
    let baseline: Sample['baseline']
    if (paired) {
      const value = object(sample.baseline)
      shape(value, ['tokens', 'elapsedMs', 'steps', 'correct'])
      const baselineSteps = sample.issue === 'unrecognized'
        ? ['Identify issue', 'Flag for human review']
        : ['Identify issue', 'Prepare guide response', 'Simulate fixture approval']
      const sharedSteps = ['Search shared context', 'Identify issue',
        ...(prior ? ['Verify approved receipt'] : []),
        ...(sample.issue === 'unrecognized' ? ['Flag for human review']
          : hasSource ? ['Reuse approved fix']
          : ['Prepare guide response', 'Simulate fixture approval', ...(!prior ? ['Save approved fix'] : [])]),
      ]
      if (typeof value.tokens !== 'number' || !Number.isSafeInteger(value.tokens) || value.tokens < 0 ||
          typeof value.elapsedMs !== 'number' || !Number.isFinite(value.elapsedMs) || value.elapsedMs < 0 ||
          typeof value.correct !== 'boolean' || (sample.issue === 'unrecognized' && value.correct) ||
          JSON.stringify(value.steps) !== JSON.stringify(baselineSteps) ||
          JSON.stringify(sample.steps) !== JSON.stringify(sharedSteps) ||
          (hasSource && (!prior?.steps.includes('Save approved fix') || (!prior.correct && sample.correct)))) invalid()
      baseline = { tokens: value.tokens, elapsedMs: value.elapsedMs, steps: [...baselineSteps], correct: value.correct }
    }
    if (hasSource && (!sample.steps.includes('Verify approved receipt') || !sample.steps.includes('Reuse approved fix'))) invalid()
    const result: Sample = {
      ticketId: ticket.id, agent: ticket.agent, issue: sample.issue as string,
      phase: prior ? 'repeat' : 'first', correct: sample.correct,
      elapsedMs: sample.elapsedMs, tokens: sample.tokens, steps: [...sample.steps] as string[],
      ...(hasSource ? { sourceId: prior!.ticketId, sourceAgent: prior!.agent } : {}),
      ...(baseline ? { baseline } : {}),
    }
    if (!prior && result.issue !== 'unrecognized') first.set(result.issue, result)
    return result
  })
  return { mode: report.mode, samples }
}

export function pairedSummary(samples: Sample[]): {
  count: number;
  baseline: { avgTokens: number; avgSteps: number; avgMs: number; correct: number };
  shared: { avgTokens: number; avgSteps: number; avgMs: number; correct: number };
  tokenDelta: number; reviewsAvoided: number;
} {
  const paired = samples.filter(sample => sample.baseline !== undefined)
  const count = paired.length
  const summary = {
    count,
    baseline: { avgTokens: 0, avgSteps: 0, avgMs: 0, correct: 0 },
    shared: { avgTokens: 0, avgSteps: 0, avgMs: 0, correct: 0 },
    tokenDelta: 0, reviewsAvoided: 0,
  }
  for (const sample of paired) {
    const baseline = sample.baseline!
    for (const [target, value] of [[summary.baseline, baseline], [summary.shared, sample]] as const) {
      target.avgTokens += value.tokens
      target.avgSteps += value.steps.length
      target.avgMs += value.elapsedMs / count
      target.correct += Number(value.correct)
    }
    summary.tokenDelta += baseline.tokens - sample.tokens
    summary.reviewsAvoided += Number(sample.correct && sample.phase === 'repeat' && Boolean(sample.sourceId && sample.sourceAgent) &&
      sample.steps.includes('Verify approved receipt') && sample.steps.includes('Reuse approved fix'))
  }
  for (const target of [summary.baseline, summary.shared]) {
    target.avgTokens /= count || 1
    target.avgSteps /= count || 1
  }
  return summary
}

// Track what happened at approval time, including sources that were later withdrawn.
export function inboxStats(state: Workspace) {
  const totals = { reviewed: 0, offered: 0, unchanged: 0, edited: 0, crossAgent: 0, crossLanguage: 0 }
  const sources = new Map(state.memories.map(memory => [memory.id, memory]))
  const agents = new Map([...state.extra, ...tickets].map(ticket => [ticket.id, ticket.agent]))
  for (const [id, reply] of Object.entries(state.resolved)) {
    if (reply.reviewedBy !== 'alex') continue
    totals.reviewed++
    if (!reply.usedId && !reply.check?.independent) continue
    totals.offered++
    if (!reply.reused) { totals.edited++; continue }
    totals.unchanged++
    const source = reply.usedId ? sources.get(reply.usedId) : undefined
    const author = source?.agent ?? reply.check?.sourceAgent
    if (author && agents.has(id) && agents.get(id) !== author) totals.crossAgent++
    const original = source?.language ?? reply.check?.sourceLanguage
    if (original && reply.language !== original) totals.crossLanguage++
  }
  return totals
}

export function summarize(samples: Sample[]): {
  count: number; correct: number; reused: number; crossAgent: number;
  avgMs: number; avgTokens: number; avgSteps: number
} {
  const count = samples.length
  return samples.reduce((summary, sample) => ({
    count,
    correct: summary.correct + Number(sample.correct),
    reused: summary.reused + Number(Boolean(sample.sourceId && sample.sourceAgent)),
    crossAgent: summary.crossAgent + Number(Boolean(sample.sourceId && sample.sourceAgent && sample.sourceAgent !== sample.agent)),
    avgMs: summary.avgMs + sample.elapsedMs / count,
    avgTokens: summary.avgTokens + sample.tokens / count,
    avgSteps: summary.avgSteps + sample.steps.length / count,
  }), { count, correct: 0, reused: 0, crossAgent: 0, avgMs: 0, avgTokens: 0, avgSteps: 0 })
}
