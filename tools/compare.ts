import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { approvedVersion, checkedText, createAssistant, draftAction, promptFor } from '../src/assist.ts'
import { localStore, matchesFixture } from '../src/benchmark.ts'
import { tickets } from '../src/data.ts'
import { ModelRequestError } from '../src/modelFailure.ts'
import { replayMetrics, type ReplayGroup } from '../src/replayMetrics.ts'
import { parseRunReport, runSummary, type RunReport, type RunRow } from '../src/runReport.ts'
import { emptyWorkspace, match, resolveTicket } from '../src/workspace.ts'
import { connectionPlan, describePlan } from './connections.ts'
import { connectMeko, traceMeko } from './meko.ts'
import { createModelClient, type ModelClient, type ModelUsage } from './model.ts'
import { createProgressWriter, type ProgressPhase, type RunProgress } from './progress.ts'

type Dependencies = {
  connect: typeof connectMeko
  createModel: typeof createModelClient
  write: (report: RunReport) => Promise<string>
  output: (line: string) => void
  progress: (progress: RunProgress) => Promise<void>
}

async function saveReport(report: RunReport) {
  await mkdir('reports', { recursive: true })
  const path = 'reports/session-' + randomUUID() + '.json'
  await writeFile(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  return path
}

export async function runComparison(
  args: string[], env: Record<string, string | undefined> = process.env, overrides?: Partial<Dependencies>,
): Promise<RunReport | undefined> {
  const injected = overrides !== undefined
  overrides ??= {}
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
  const persist = (plan.model || plan.meko)
    ? overrides.progress ?? (!injected ? createProgressWriter() : undefined)
    : undefined
  const progress: RunProgress = {
    format: 'solve-once/progress-v1', status: 'running', total: batch.length, completed: 0,
    phase: 'setup', attempts: { searches: 0, writes: 0, generations: 0 },
    usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, unknown: 0 },
  }
  let persistenceFailed = false
  const checkpoint = async (phase: ProgressPhase) => {
    progress.phase = phase
    try { await persist?.(structuredClone(progress)) }
    catch { persistenceFailed = true; throw new Error('Could not persist evaluation progress.') }
  }
  await checkpoint('setup')
  let generationPhase: 'generation' | 'control' = 'generation'
  let searchMs: number | undefined
  let writeMs: number | undefined
  let draftMs: number | undefined
  let modelFailure: ModelRequestError | undefined
  let session: ReturnType<typeof createAssistant> | undefined
  try {
    const provider = plan.model ? (overrides.createModel ?? createModelClient)(env) : undefined
    let calls = 0
    const model: ModelClient | undefined = provider && {
      async generate(instructions, input) {
        if (++calls > plan.limits.generations) throw new Error('Model limit reached.')
        progress.attempts.generations++
        progress.usage.unknown++
        let usageRecorded = false
        const recordUsage = (tokens: ModelUsage | undefined) => {
          if (!tokens || usageRecorded) return
          progress.usage.inputTokens += tokens.inputTokens
          progress.usage.outputTokens += tokens.outputTokens
          progress.usage.totalTokens += tokens.totalTokens
          progress.usage.unknown--
          usageRecorded = true
        }
        await checkpoint(generationPhase)
        try {
          const started = performance.now()
          const answer = await provider.generate(instructions, input)
          draftMs = performance.now() - started
          recordUsage(answer.usage)
          await checkpoint(generationPhase)
          return answer
        }
        catch (error) {
          if (error instanceof ModelRequestError) {
            recordUsage(error.usage)
            modelFailure = error
          }
          throw modelFailure ?? new Error('Model generation failed. No retry was attempted.')
        }
      },
    }
    const connect = overrides.connect ?? connectMeko
    session = createAssistant({
      connect: async () => {
        await checkpoint('connect')
        const store = plan.meko ? await connect(env.MEKO_API_KEY!.trim(), env.MEKO_DATAPACK_ID!.trim(), {
          onTrace: traceMeko(output, () => progress.ticketId),
        }) : localStore()
        return {
          async search(agent, query) {
            progress.attempts.searches++
            await checkpoint('search')
            const started = performance.now()
            const result = await store.search(agent, query)
            searchMs = performance.now() - started
            await checkpoint('search')
            return result
          },
          async save(agent, text) {
            progress.attempts.writes++
            await checkpoint('write')
            const started = performance.now()
            await store.save(agent, text)
            writeMs = performance.now() - started
            await checkpoint('write')
          },
          close: () => store.close(),
        }
      },
      runId: randomUUID(), model, meko: plan.meko, limits: plan.limits,
    })
    const rows: RunRow[] = []
    let state = emptyWorkspace()
    try {
      for (const { ticket, article } of batch) {
        progress.ticketId = ticket.id
        await checkpoint('ticket')
        const prior = state.memories.find(m => m.articleId === article.id)
        const { result } = await session.run(draftAction(ticket))
        if (result?.action !== 'draft') throw modelFailure ?? new Error('The comparison draft failed.')
        const hit = result.source === 'verified'
        const passed = matchesFixture(ticket, article.id, result.fix)
        const row: RunRow = {
          ticketId: ticket.id, published: !prior, searchMs: searchMs ?? result.searchMs, counts: result.counts,
          baselinePass: passed, sharedPass: passed,
        }
        if (hit) row.sourceId = result.sourceId
        // Misses use one common generation. Only a verified hit needs a separate control answer.
        if (hit && model) {
          generationPhase = 'control'
          const prompt = promptFor(ticket, result.language, article.fix)
          const start = performance.now()
          const answer = await model.generate(prompt.instructions, prompt.input)
          row.draftMs = draftMs ?? performance.now() - start
          row.usage = answer.usage
          const control = checkedText(answer.text, answer.usage)
          row.baselinePass = matchesFixture(ticket, article.id, control)
          row.matchedGuide = control === article.fix
          generationPhase = 'generation'
        } else if (result.generated) {
          row.draftMs = draftMs ?? result.modelMs
          row.usage = result.usage
          row.matchedGuide = result.fix === article.fix
        }
        if (!prior) {
          // Only the reviewed fixture guide can become evidence for a later ticket.
          state = resolveTicket(state, ticket, article.fix, true, { reviewedBy: 'sample' })
          // The comparison uses English tickets only. Keep the fixture payload
          // consistent with earlier runs and omit unused translations.
          const { translations: _translations, ...approved } = approvedVersion(state.memories[0])
          const saved = await session.run({ action: 'publish', approved })
          if (saved.result?.action !== 'publish') throw new Error('The reviewed fixture could not be saved.')
          row.writeMs = writeMs ?? saved.result.saveMs
        }
        rows.push(row)
        progress.completed = rows.length
        await checkpoint('ticket')
        if (persist && !injected) {
          const decision = hit ? 'verified reuse from #' + result.sourceId : prior ? 'fallback' : 'first draft'
          output(`Completed ${progress.completed}/${progress.total} · #${ticket.id} · ${decision} · ${progress.attempts.generations} model requests`)
        }
      }
    } finally { await session.close() }
    await checkpoint('validation')
    const report = parseRunReport(JSON.stringify({ format: 'solve-once/run-v1', model: plan.model, meko: plan.meko, rows,
      method: 'orbit-actions-v2', recordedAt: new Date().toISOString() }))
    let path: string
    await checkpoint('report')
    try { path = await (overrides.write ?? saveReport)(report) }
    catch { throw new Error('Could not write the comparison report.') }
    const { first, repeat, all } = replayMetrics(report)
    const averages = (phase: ReplayGroup) => ({
      tickets: phase.count, control: phase.avgControlMs, shared: phase.avgMs,
    })
    output(JSON.stringify({
      model: report.model, meko: report.meko, ...runSummary(report.rows),
      avgTimeMs: { first: averages(first), repeat: averages(repeat), all: averages(all) },
    }, null, 2))
    output('Import in Insights: ' + path)
    progress.status = 'complete'
    await checkpoint('report')
    return report
  } catch (error) {
    progress.status = 'failed'
    progress.failureStage = progress.phase
    // A failed persistence operation is never retried. Its previous atomic
    // snapshot remains available and no later provider request is started.
    if (!persistenceFailed) await checkpoint(progress.phase)
    if (plan.meko || plan.model) {
      const { searches, writes, generations } = progress.attempts
      const hint = progress.phase === 'connect' && plan.meko ? ' Check Meko connectivity and tool schemas.' : ''
      output(`Stopped at ${progress.phase} · ${progress.completed}/${progress.total} completed · attempts (search/write/model) ${searches}/${writes}/${generations}.${hint}`)
    }
    throw error
  } finally {
    await session?.close()
  }
}

if (import.meta.main) {
  try { await runComparison(process.argv.slice(2)) }
  catch (error) {
    console.error(error instanceof ModelRequestError ? error.message : 'Comparison stopped. Check flags, configuration and service limits before starting a new run.')
    process.exitCode = 1
  }
}
