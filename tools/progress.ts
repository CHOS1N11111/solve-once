import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'

export type ProgressPhase = 'setup' | 'ticket' | 'connect' | 'search' | 'write' | 'generation' | 'control' | 'validation' | 'report' | 'close'
export type RunProgress = {
  format: 'solve-once/progress-v1'
  status: 'running' | 'failed' | 'complete'
  total: number
  completed: number
  ticketId?: string
  phase: ProgressPhase
  failureStage?: ProgressPhase
  attempts: { searches: number; writes: number; generations: number }
  usage: { inputTokens: number; outputTokens: number; totalTokens: number; unknown: number }
}

export function createProgressWriter(): (progress: RunProgress) => Promise<void> {
  const directory = new URL('../reports/', import.meta.url)
  const target = new URL(`progress-${randomUUID()}.json`, directory)
  return async progress => {
    // Serialize only fixed observations. Prompts, results, errors, configuration
    // and filesystem paths never belong in a progress record.
    const snapshot: RunProgress = {
      format: 'solve-once/progress-v1', status: progress.status,
      total: progress.total, completed: progress.completed,
      ...(progress.ticketId ? { ticketId: progress.ticketId } : {}), phase: progress.phase,
      ...(progress.failureStage ? { failureStage: progress.failureStage } : {}),
      attempts: { searches: progress.attempts.searches, writes: progress.attempts.writes, generations: progress.attempts.generations },
      usage: { inputTokens: progress.usage.inputTokens, outputTokens: progress.usage.outputTokens, totalTokens: progress.usage.totalTokens, unknown: progress.usage.unknown },
    }
    await mkdir(directory, { recursive: true })
    const temporary = new URL(`.progress-${randomUUID()}.tmp`, directory)
    try {
      await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' })
      await rename(temporary, target)
    } catch {
      await rm(temporary, { force: true }).catch(() => {})
      throw new Error('Could not persist evaluation progress.')
    }
  }
}
