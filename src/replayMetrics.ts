import { tickets } from './data.ts'
import { parseRunReport, type RunReport, type RunRow } from './runReport.ts'

export type ReplayGroup = {
  count: number; searches: number; writes: number; calls: number
  avgMs?: number; avgControlMs?: number; p90Ms?: number; avgOps?: number; avgTokens?: number
}
export type ReplayMetrics = { first: ReplayGroup; repeat: ReplayGroup; all: ReplayGroup }

export function sharedTime(row: RunRow): number {
  return row.searchMs + (row.sourceId !== undefined ? 0 : row.draftMs ?? 0) + (row.writeMs ?? 0)
}

// Compare the same tickets in each phase. A control-only draft contributes
// to the control time but never to shared time, calls or tokens.
export function replayMetrics(report: RunReport): ReplayMetrics {
  const observations = report.rows.map(row => ({ row, ms: sharedTime(row) }))
  const group = (items: typeof observations): ReplayGroup => {
    const rows = items.map(item => item.row)
    const count = rows.length
    const searches = count
    const writes = rows.filter(row => row.published).length
    const generations = rows.filter(row => row.sourceId === undefined && row.draftMs !== undefined)
    const calls = generations.length
    if (!count) return { count, searches, writes, calls }
    const times = items.map(item => item.ms).sort((a, b) => a - b)
    const position = (count - 1) * 0.9
    const lower = Math.floor(position)
    const p90Ms = times[lower] + (times[Math.ceil(position)] - times[lower]) * (position - lower)
    const measuredTokens = report.model && generations.every(row => row.usage !== undefined)
    return {
      count, searches, writes, calls,
      avgMs: times.reduce((sum, time) => sum + time, 0) / count, p90Ms,
      ...(report.model ? { avgControlMs: rows.reduce((sum, row) => sum + row.draftMs!, 0) / count } : {}),
      avgOps: (searches + writes + calls) / count,
      ...(measuredTokens ? { avgTokens: generations.reduce((sum, row) => sum + row.usage!.totalTokens, 0) / count } : {}),
    }
  }
  return {
    first: group(observations.filter(item => item.row.published)),
    repeat: group(observations.filter(item => !item.row.published)),
    all: group(observations),
  }
}

// Every exported string is a validated fixture identity, fixed enum or number.
// Blank cells mean unavailable/not applicable; a verified skip is an actual zero.
export function replayCsv(report: RunReport): string {
  const validated = parseRunReport(JSON.stringify(report))
  const header = [
    'ticket', 'agent', 'source', 'phase', 'searches', 'writes', 'search_ms', 'write_ms',
    'shared_ms', 'control_ms', 'shared_calls', 'control_calls', 'control_only_calls', 'actual_calls',
    'shared_tokens', 'control_tokens', 'shared_input_tokens', 'shared_output_tokens', 'shared_reasoning_tokens',
    'control_input_tokens', 'control_output_tokens', 'control_reasoning_tokens',
    'shared_check', 'control_check', 'matched_guide',
    'shared_operations', 'control_operations', 'saved_ms', 'cross_agent',
  ]
  const lines = validated.rows.map(row => {
    const hit = row.sourceId !== undefined
    const agent = tickets.find(ticket => ticket.id === row.ticketId)!.agent
    const sourceAgent = hit ? tickets.find(ticket => ticket.id === row.sourceId)!.agent : undefined
    const calls = row.draftMs === undefined ? 0 : 1
    const token = (field: 'inputTokens' | 'outputTokens' | 'totalTokens' | 'reasoningTokens', shared: boolean): number | '' =>
      !validated.model ? '' : shared && hit ? 0 : row.usage?.[field] ?? ''
    return [
      row.ticketId, agent, row.sourceId ?? '',
      row.published ? 'first' : 'repeat', 1, Number(row.published), row.searchMs, row.writeMs ?? '',
      sharedTime(row), validated.model ? row.draftMs : '', hit ? 0 : calls, calls, hit ? calls : 0, calls,
      token('totalTokens', true), token('totalTokens', false),
      token('inputTokens', true), token('outputTokens', true), token('reasoningTokens', true),
      token('inputTokens', false), token('outputTokens', false), token('reasoningTokens', false),
      row.sharedPass ? 'pass' : 'fail', row.baselinePass ? 'pass' : 'fail', row.matchedGuide ?? '',
      1 + Number(row.published) + Number(validated.model && !hit), validated.model ? 1 : '',
      validated.model ? row.draftMs! - sharedTime(row) : '', hit ? agent !== sourceAgent : '',
    ].join(',')
  })
  return [header.join(','), ...lines].join('\r\n') + '\r\n'
}
