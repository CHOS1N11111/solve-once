import type { ModelUsage } from '../tools/model.ts'
import { expected, tickets } from './data.ts'

export type RunRow = {
  ticketId: string
  sourceId?: string
  published: boolean
  searchMs: number
  writeMs?: number
  draftMs?: number
  usage?: ModelUsage
  matchedGuide?: boolean
  counts: { memory: number; knowledge: number; conversations: number }
  baselinePass: boolean
  sharedPass: boolean
}

export type RunReport = {
  format: 'solve-once/run-v1'
  model: boolean
  meko: boolean
  rows: RunRow[]
  method?: 'orbit-actions-v2'
  recordedAt?: string
}

const limit = 128 * 1024
const required = ['ticketId', 'published', 'searchMs', 'counts', 'baselinePass', 'sharedPass']
const optional = ['sourceId', 'writeMs', 'draftMs', 'usage', 'matchedGuide']

function invalid(): never { throw new Error('Invalid session run report.') }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function shape(value: Record<string, unknown>, fields: string[], extras: string[] = []) {
  if (fields.some(key => !Object.hasOwn(value, key)) ||
      Object.keys(value).some(key => !fields.includes(key) && !extras.includes(key))) invalid()
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid()
  return value
}
function time(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) return invalid()
  return value
}
function usage(value: unknown): ModelUsage {
  const stats = object(value)
  shape(stats, ['inputTokens', 'outputTokens', 'totalTokens'], ['reasoningTokens'])
  const inputTokens = count(stats.inputTokens)
  const outputTokens = count(stats.outputTokens)
  const totalTokens = count(stats.totalTokens)
  if (inputTokens + outputTokens !== totalTokens) invalid()
  const reasoningTokens = Object.hasOwn(stats, 'reasoningTokens') ? count(stats.reasoningTokens) : undefined
  if (reasoningTokens !== undefined && reasoningTokens > outputTokens) invalid()
  return { inputTokens, outputTokens, totalTokens, ...(reasoningTokens !== undefined ? { reasoningTokens } : {}) }
}

// Bound totals as well as individual observations so imported measurements
// remain finite and integer counts retain their precision in every summary.
function validateTotals(rows: RunRow[]) {
  let tokens = 0
  let counts = 0
  let elapsed = 0
  for (const row of rows) {
    counts = count(counts + count(row.counts.memory) + count(row.counts.knowledge) + count(row.counts.conversations))
    elapsed = time(elapsed + time(row.searchMs))
    for (const value of [row.writeMs, row.draftMs]) if (value !== undefined) elapsed = time(elapsed + time(value))
    if (row.usage !== undefined) tokens = count(tokens + usage(row.usage).totalTokens)
  }
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) invalid()
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) invalid()
  return value
}

// Imported reports contain fixture identities and numeric or boolean observations only.
// Measurements and pass labels remain self-reported, not service attestations.
export function parseRunReport(raw: string): RunReport {
  if (typeof raw !== 'string' || raw.length > limit || new TextEncoder().encode(raw).length > limit) invalid()
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return invalid() }
  const report = object(parsed)
  shape(report, ['format', 'model', 'meko', 'rows'], ['method', 'recordedAt'])
  if (report.format !== 'solve-once/run-v1' || typeof report.model !== 'boolean' ||
      typeof report.meko !== 'boolean' || !Array.isArray(report.rows)) invalid()
  const hasMethod = Object.hasOwn(report, 'method')
  const hasRecordedAt = Object.hasOwn(report, 'recordedAt')
  if (hasMethod && report.method !== 'orbit-actions-v2') invalid()
  const recordedAt = hasRecordedAt ? timestamp(report.recordedAt) : undefined
  const order = report.rows.length === 2 ? ['1024', '1048'] : [...tickets].reverse().map(ticket => ticket.id)
  if (report.rows.length !== order.length) invalid()
  const published = new Map<string, string>()
  const rows = report.rows.map((value: unknown, index: number): RunRow => {
    const row = object(value)
    shape(row, required, optional)
    const ticketId = order[index]
    if (row.ticketId !== ticketId || typeof row.published !== 'boolean' ||
        typeof row.baselinePass !== 'boolean' || typeof row.sharedPass !== 'boolean') invalid()
    const issue = expected[ticketId]
    const source = published.get(issue)
    const hasWrite = Object.hasOwn(row, 'writeMs')
    const hasSource = Object.hasOwn(row, 'sourceId')
    if (row.published !== !source || hasWrite !== !source) invalid()
    const counts = object(row.counts)
    shape(counts, ['memory', 'knowledge', 'conversations'])
    const observations = {
      memory: count(counts.memory), knowledge: count(counts.knowledge), conversations: count(counts.conversations),
    }
    if (hasSource && (!source || row.sourceId !== source || observations.memory === 0 || !row.sharedPass)) invalid()
    if (!hasSource && row.sharedPass !== row.baselinePass) invalid()
    const hasDraft = Object.hasOwn(row, 'draftMs')
    const hasUsage = Object.hasOwn(row, 'usage')
    const hasMatchedGuide = Object.hasOwn(row, 'matchedGuide')
    if (hasDraft !== report.model || (!report.model && hasUsage)) invalid()
    if (hasMatchedGuide && (!report.model || !hasDraft || typeof row.matchedGuide !== 'boolean')) invalid()
    const result: RunRow = {
      ticketId, published: row.published, searchMs: time(row.searchMs), counts: observations,
      baselinePass: row.baselinePass, sharedPass: row.sharedPass,
      ...(hasWrite ? { writeMs: time(row.writeMs) } : {}),
      ...(hasSource ? { sourceId: source! } : {}),
      ...(hasDraft ? { draftMs: time(row.draftMs) } : {}),
      ...(hasUsage ? { usage: usage(row.usage) } : {}),
      ...(hasMatchedGuide ? { matchedGuide: row.matchedGuide as boolean } : {}),
    }
    if (!source) published.set(issue, ticketId)
    return result
  })
  validateTotals(rows)
  return { format: 'solve-once/run-v1', model: report.model, meko: report.meko, rows,
    ...(hasMethod ? { method: 'orbit-actions-v2' } : {}), ...(hasRecordedAt ? { recordedAt } : {}) }
}

export function runSummary(rows: RunRow[]): {
  tickets: number; searches: number; writes: number; hits: number; crossAgent: number;
  avoidedCalls: number; baselinePass: number; sharedPass: number;
  baselineTokens?: number; sharedTokens?: number; actualCalls: number; avgSearchMs: number;
} {
  validateTotals(rows)
  const summary = {
    tickets: rows.length, searches: rows.length, writes: 0, hits: 0, crossAgent: 0,
    avoidedCalls: 0, baselinePass: 0, sharedPass: 0, actualCalls: 0, avgSearchMs: 0,
  }
  for (const row of rows) {
    const hit = row.sourceId !== undefined
    const draft = row.draftMs !== undefined
    const agent = tickets.find(ticket => ticket.id === row.ticketId)?.agent
    const author = tickets.find(ticket => ticket.id === row.sourceId)?.agent
    summary.writes += Number(row.published)
    summary.hits += Number(hit)
    summary.crossAgent += Number(hit && agent !== undefined && author !== undefined && agent !== author)
    summary.avoidedCalls += Number(hit && draft)
    summary.actualCalls += Number(draft)
    summary.baselinePass += Number(row.baselinePass)
    summary.sharedPass += Number(row.sharedPass)
    summary.avgSearchMs += row.searchMs / rows.length
  }
  const complete = rows.length > 0 && rows.every(row => row.draftMs !== undefined && row.usage !== undefined)
  if (!complete) return summary
  return {
    ...summary,
    baselineTokens: rows.reduce((total, row) => total + row.usage!.totalTokens, 0),
    sharedTokens: rows.reduce((total, row) => total + (row.sourceId === undefined ? row.usage!.totalTokens : 0), 0),
  }
}
