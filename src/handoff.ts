import type { ContextStore } from '../tools/meko.ts'
import { tickets } from './data.ts'
import { match } from './workspace.ts'

export const original = tickets.find(ticket => ticket.id === '1024')!
export const repeat = tickets.find(ticket => ticket.id === '1048')!
export const guide = match(original)!
export const revision = 'Filter tasks by date and export one month at a time. Check that consecutive ranges do not overlap, then combine the CSV files under a single header.'

export type HandoffAction = 'search' | 'approve-guide' | 'approve-revision' | 'recall'
export type HandoffView = {
  stage: 'ready' | 'review' | 'saved' | 'hit' | 'miss' | 'failed'
  fix?: string
  searches: number
  writes: number
  candidates?: number
  searchMs?: number
  saveMs?: number
  recallMs?: number
}

const transitions: Record<HandoffAction, HandoffView['stage']> = {
  search: 'ready', 'approve-guide': 'review', 'approve-revision': 'review', recall: 'saved',
}

// One session shares only a constrained synthetic fix. Never expose raw search results.
export function createHandoff(connect: () => Promise<ContextStore>, runId: string) {
  let state: HandoffView = { stage: 'ready', searches: 0, writes: 0 }
  let store: ContextStore | undefined
  let busy = false
  let closed = false
  let receipt = ''

  const view = () => ({ ...state })
  async function close() {
    if (closed) return
    closed = true
    await store?.close()
  }

  async function act(action: HandoffAction): Promise<HandoffView> {
    if (busy || closed || state.stage !== transitions[action]) throw new Error('Step unavailable.')
    busy = true
    try {
      if (action === 'search') {
        store = await connect()
        const start = performance.now()
        state.searches++
        const found = await store.search(original.agent, original.subject + ' ' + original.message)
        state = {
          ...state, stage: 'review', searchMs: performance.now() - start,
          candidates: found.memory.length + found.knowledge.length + found.conversations.length,
        }
      } else if (action === 'approve-guide' || action === 'approve-revision') {
        const fix = action === 'approve-revision' ? revision : guide.fix
        receipt = JSON.stringify({
          runId, issue: guide.id, title: guide.title, symptom: original.subject,
          fix, sourceId: original.id, sourceAgent: original.agent,
        })
        const start = performance.now()
        state.writes++
        await store!.save(original.agent, receipt)
        state = { ...state, stage: 'saved', fix, saveMs: performance.now() - start }
      } else {
        const start = performance.now()
        state.searches++
        const result = await store!.search(repeat.agent, repeat.subject + ' ' + repeat.message)
        const record = result.memory.find(text => text === receipt)
        const matched = record && match(repeat)?.id === guide.id
        state = {
          ...state, stage: matched ? 'hit' : 'miss',
          fix: matched ? JSON.parse(record).fix : undefined,
          recallMs: performance.now() - start,
        }
        await close()
      }
      return view()
    } catch {
      state = { stage: 'failed', searches: state.searches, writes: state.writes }
      try { await close() } catch { /* A failed session is never retried. */ }
      throw new Error('Handoff stopped.')
    } finally {
      busy = false
    }
  }
  return { act, view, close }
}
