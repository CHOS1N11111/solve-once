import type { Report, Sample } from './benchmark.ts'
import { expected, tickets } from './data.ts'

const limit = 256 * 1024
const steps = new Set([
  'Search shared context', 'Identify issue', 'Verify approved receipt', 'Reuse approved fix',
  'Prepare guide response', 'Simulate fixture approval', 'Save approved fix',
  'Flag for human review', 'Count support context', 'Score response',
])
const fields = ['ticketId', 'agent', 'issue', 'phase', 'correct', 'elapsedMs', 'tokens', 'steps']
const optional = ['sourceId', 'sourceAgent']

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
    const result: Sample = {
      ticketId: ticket.id, agent: ticket.agent, issue: sample.issue as string,
      phase: prior ? 'repeat' : 'first', correct: sample.correct,
      elapsedMs: sample.elapsedMs, tokens: sample.tokens, steps: [...sample.steps] as string[],
      ...(hasSource ? { sourceId: prior!.ticketId, sourceAgent: prior!.agent } : {}),
    }
    if (!prior && result.issue !== 'unrecognized') first.set(result.issue, result)
    return result
  })
  return { mode: report.mode, samples }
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
