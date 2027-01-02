import { parseRunReport, runSummary, type RunReport, type RunRow } from '../src/runReport.ts'
import { sharedTime } from '../src/replayMetrics.ts'
import { loadRunReport } from './bundleReplay.ts'

// Each missed ticket shares one draft across both arms. The only generation
// time available to offset searches and writes comes from verified reuse.
function analyzeGroup(rows: RunRow[], model: boolean) {
  const totals = runSummary(rows)
  const drafts = rows.filter(row => !row.sourceId && row.draftMs !== undefined)
  const searchMs = rows.reduce((sum, row) => sum + row.searchMs, 0)
  const writeMs = rows.reduce((sum, row) => sum + (row.writeMs ?? 0), 0)
  const sharedMs = rows.reduce((sum, row) => sum + sharedTime(row), 0)
  const controlMs = rows.reduce((sum, row) => sum + (row.draftMs ?? 0), 0)
  const avoidedDraftMs = rows.reduce((sum, row) => sum + (row.sourceId ? row.draftMs ?? 0 : 0), 0)
  const deltas = model ? rows.map(row => row.draftMs! - sharedTime(row)) : []
  return {
    count: rows.length, hits: totals.hits, crossAgent: totals.crossAgent,
    controlPass: totals.baselinePass, sharedPass: totals.sharedPass,
    operations: {
      searches: totals.searches, writes: totals.writes, generations: drafts.length,
      total: totals.searches + totals.writes + drafts.length,
    },
    searchMs, writeMs, sharedMs,
    ...(model && {
      controlMs, avoidedDraftMs, netSavedMs: avoidedDraftMs - searchMs - writeMs,
      faster: deltas.filter(value => value > 0).length,
      slower: deltas.filter(value => value < 0).length,
      tied: deltas.filter(value => value === 0).length,
      ...(totals.baselineTokens !== undefined && { controlTokens: totals.baselineTokens }),
      ...(drafts.every(row => row.usage) && { sharedTokens: drafts.reduce((sum, row) => sum + row.usage!.totalTokens, 0) }),
    }),
  }
}

export function analyzeRun(report: RunReport) {
  const { rows, model, meko, method, recordedAt } = parseRunReport(JSON.stringify(report))
  return {
    model, meko, method, recordedAt, actualModelCalls: model ? rows.length : 0,
    all: analyzeGroup(rows, model),
    first: analyzeGroup(rows.filter(row => row.published), model),
    repeat: analyzeGroup(rows.filter(row => !row.published), model),
    missedRepeats: rows.filter(row => !row.published && !row.sourceId).map(row => row.ticketId),
    failedChecks: {
      control: rows.filter(row => !row.baselinePass).map(row => row.ticketId),
      shared: rows.filter(row => !row.sharedPass).map(row => row.ticketId),
    },
  }
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new Error()
    console.log(JSON.stringify(analyzeRun(await loadRunReport(process.argv[2])), null, 2))
  } catch {
    console.error('Pass one valid two-ticket or 36-ticket session report to analyze.')
    process.exitCode = 1
  }
}
