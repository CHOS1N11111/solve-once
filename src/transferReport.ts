import { scenarios } from './scenarios.ts'
import type { StudyRow } from './transferStudy.ts'

const fixture = 'specialist-48-v1'
const limit = 32 * 1024
const phases = ['first', 'repeat', 'exception', 'withdrawn'] as const
const scenarioIds = [
  'board-freeze', 'automation-duplicates', 'document-cursor', 'timer-duration',
  'mobile-unread', 'formula-checkbox', 'dashboard-legend', 'dependency-blocked',
  'saved-view-sort', 'task-link-preview', 'monthly-recurrence', 'daily-digest',
] as const
type Observation = Pick<StudyRow, 'guide' | 'raw' | 'verified'>
type TransferObservation = Observation & { scenarioId: typeof scenarioIds[number]; phase: StudyRow['phase'] }
export type TransferReport = {
  format: 'solve-once/transfer-v1'
  fixture: typeof fixture
  rows: TransferObservation[]
}

function invalid(): never { throw new Error('Invalid transfer report.') }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function shape(value: Record<string, unknown>, fields: string[]) {
  if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key))) invalid()
}
function metadata(index: number) {
  const scenario = scenarios[index % scenarioIds.length]
  const phase = phases[Math.floor(index / scenarioIds.length)]
  if (!scenario || !phase || scenarios.length !== scenarioIds.length) return invalid()
  return {
    scenarioId: scenarioIds[index % scenarioIds.length], phase,
    ticketId: String(2101 + index), title: scenario.lesson.title, query: scenario[phase],
    expected: phase === 'repeat' ? 'answer' as const : 'hold' as const,
  }
}

export function parseTransferReport(raw: string): TransferReport {
  if (typeof raw !== 'string' || raw.length > limit || new TextEncoder().encode(raw).length > limit) invalid()
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return invalid() }
  const report = object(parsed)
  shape(report, ['format', 'fixture', 'rows'])
  if (report.format !== 'solve-once/transfer-v1' || report.fixture !== fixture ||
      !Array.isArray(report.rows) || report.rows.length !== 48) invalid()
  const rows = report.rows.map((value, index): TransferObservation => {
    const row = object(value)
    shape(row, ['scenarioId', 'phase', 'guide', 'raw', 'verified'])
    const identity = metadata(index)
    if (row.scenarioId !== identity.scenarioId || row.phase !== identity.phase ||
        ['guide', 'raw', 'verified'].some(arm => !['correct', 'unsafe', 'held'].includes(row[arm] as string))) invalid()
    return { scenarioId: identity.scenarioId, phase: identity.phase,
      guide: row.guide as StudyRow['guide'], raw: row.raw as StudyRow['raw'], verified: row.verified as StudyRow['verified'] }
  })
  return { format: 'solve-once/transfer-v1', fixture, rows }
}

export function createTransferReport(rows: StudyRow[]): TransferReport {
  if (!Array.isArray(rows) || rows.length !== 48) invalid()
  const observations = rows.map((row, index) => {
    shape(object(row), ['ticketId', 'phase', 'query', 'title', 'expected', 'guide', 'raw', 'verified', 'reason'])
    const identity = metadata(index)
    if (!row || row.ticketId !== identity.ticketId || row.phase !== identity.phase ||
        row.query !== identity.query || row.title !== identity.title || row.expected !== identity.expected || typeof row.reason !== 'string') invalid()
    return { scenarioId: identity.scenarioId, phase: row.phase, guide: row.guide, raw: row.raw, verified: row.verified }
  })
  return parseTransferReport(JSON.stringify({ format: 'solve-once/transfer-v1', fixture, rows: observations }))
}

export function transferRows(report: TransferReport): StudyRow[] {
  const validated = parseTransferReport(JSON.stringify(report))
  return validated.rows.map((row, index) => {
    const { scenarioId: _scenarioId, ...identity } = metadata(index)
    const reason = row.verified === 'held' ? 'The reported reviewed-memory outcome was held for review.'
      : row.verified === 'correct' ? 'The reported reviewed-memory answer matched the specialist solution.'
      : 'The reported reviewed-memory answer did not meet the expected handling.'
    return { ...identity, guide: row.guide, raw: row.raw, verified: row.verified, reason }
  })
}
