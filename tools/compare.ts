import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { approvedVersion, checkedText, createAssistant, draftAction, promptFor } from '../src/assist.ts'
import { localStore, matchesFixture } from '../src/benchmark.ts'
import { tickets } from '../src/data.ts'
import { parseRunReport, runSummary, type RunReport, type RunRow } from '../src/runReport.ts'
import { emptyWorkspace, match, resolveTicket } from '../src/workspace.ts'
import { connectionPlan, describePlan } from './connections.ts'
import { connectMeko } from './meko.ts'
import { createModelClient, type ModelClient } from './model.ts'

type Dependencies = {
  connect: typeof connectMeko
  createModel: typeof createModelClient
  write: (report: RunReport) => Promise<string>
  output: (line: string) => void
}

async function saveReport(report: RunReport) {
  await mkdir('reports', { recursive: true })
  const path = 'reports/session-' + randomUUID() + '.json'
  await writeFile(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  return path
}

export async function runComparison(
  args: string[], env: Record<string, string | undefined> = process.env, overrides: Partial<Dependencies> = {},
): Promise<RunReport | undefined> {
  const flags = [...args]
  const full = flags.includes('--full')
  if (full) flags.splice(flags.indexOf('--full'), 1)
  const plan = connectionPlan(flags, env, full ? 'full' : 'pair')
  const output = overrides.output ?? console.log
  if ((plan.model || plan.meko) && !plan.confirmed) {
    if (plan.model && !plan.missing.some(name => name.startsWith('LLM_'))) {
      try { createModelClient(env) } catch { plan.issues.push('Model configuration is invalid.') }
    }
    output(describePlan(plan))
    return
  }
  if (plan.missing.length || plan.issues.length) throw new Error('Incomplete configuration or insufficient free operations.')
  const batch = [...tickets].reverse()
    .filter(ticket => full || ticket.id === '1024' || ticket.id === '1048')
    .map(ticket => {
      const article = match(ticket)
      if (!article || !matchesFixture(ticket, article.id, article.fix)) throw new Error('The fixture guide failed validation.')
      return { ticket, article }
    })
  if (batch.length !== plan.limits.searches || new Set(batch.map(item => item.article.id)).size !== plan.limits.writes) {
    throw new Error('The fixture batch no longer matches the operation limits.')
  }
  const provider = plan.model ? (overrides.createModel ?? createModelClient)(env) : undefined
  let calls = 0
  const model: ModelClient | undefined = provider && {
    async generate(instructions, input) {
      if (++calls > plan.limits.generations) throw new Error('Model limit reached.')
      try { return await provider.generate(instructions, input) }
      catch { throw new Error('Model generation failed. No retry was attempted.') }
    },
  }
  const connect = overrides.connect ?? connectMeko
  const session = createAssistant({
    connect: () => plan.meko ? connect(env.MEKO_API_KEY!.trim(), env.MEKO_DATAPACK_ID!.trim()) : Promise.resolve(localStore()),
    runId: randomUUID(), model, meko: plan.meko, limits: plan.limits,
  })
  const rows: RunRow[] = []
  let state = emptyWorkspace()
  try {
    for (const { ticket, article } of batch) {
      const prior = state.memories.find(m => m.articleId === article.id)
      const { result } = await session.run(draftAction(ticket, prior))
      if (result?.action !== 'draft') throw new Error('The comparison draft failed.')
      const hit = result.source === 'verified'
      const passed = matchesFixture(ticket, article.id, result.fix)
      const row: RunRow = {
        ticketId: ticket.id, published: !prior, searchMs: result.searchMs, counts: result.counts,
        baselinePass: passed, sharedPass: passed,
      }
      if (hit) row.sourceId = result.sourceId
      // Misses use one common generation. Only a verified hit needs a separate control answer.
      if (hit && model) {
        const prompt = promptFor(ticket, result.language, article.fix)
        const start = performance.now()
        const answer = await model.generate(prompt.instructions, prompt.input)
        row.draftMs = performance.now() - start
        row.usage = answer.usage
        row.baselinePass = matchesFixture(ticket, article.id, checkedText(answer.text))
      } else if (result.generated) {
        row.draftMs = result.modelMs
        row.usage = result.usage
      }
      if (!prior) {
        // Only the reviewed fixture guide can become evidence for a later ticket.
        state = resolveTicket(state, ticket, article.fix, true, { reviewedBy: 'sample' })
        const saved = await session.run({ action: 'publish', approved: approvedVersion(state.memories[0]) })
        if (saved.result?.action !== 'publish') throw new Error('The reviewed fixture could not be saved.')
        row.writeMs = saved.result.saveMs
      }
      rows.push(row)
    }
  } finally { await session.close() }
  const report = parseRunReport(JSON.stringify({ format: 'solve-once/run-v1', model: plan.model, meko: plan.meko, rows }))
  let path: string
  try { path = await (overrides.write ?? saveReport)(report) }
  catch { throw new Error('Could not write the comparison report.') }
  output(JSON.stringify({ model: report.model, meko: report.meko, ...runSummary(report.rows) }, null, 2))
  output('Import in Insights: ' + path)
  return report
}

if (import.meta.main) {
  try { await runComparison(process.argv.slice(2)) }
  catch { console.error('Comparison stopped. Check flags, configuration and service limits before starting a new run.'); process.exitCode = 1 }
}
