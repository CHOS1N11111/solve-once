import type { Ticket } from './data.ts'
import { probeFix } from './preview.ts'
import type { Memory } from './workspace.ts'

export type Practice = {
  version: string
  reviewedAt: number
  request: { agent: Ticket['agent']; subject: string; message: string }
}

const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const address = /\b[a-z][a-z\d+.-]*:\/\/|\b(?:data|javascript):|\bwww\.|\S+@\S+\.\S+|\b(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}]{2,63}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b/iu
const credential = /\b(?:bearer|basic)\s+\S+|\b(?:(?:api|secret|private)[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|passwd|pwd|authorization|secret|token|credentials?)["']?\s*(?::|=|\bis\b)\s*\S+|\b(?:sk|rk|pk)-(?:proj-|svcacct-)?[a-z\d_-]{8,}|\b(?:sk|rk|pk)_(?:live|test)_[a-z\d]{8,}|\b(?:gh[pousr]_|github_pat_)[a-z\d_]{16,}|\b(?:AKIA|ASIA)[A-Z\d]{16}\b|\bxox[baprs]-[a-z\d-]{8,}|\beyJ[a-z\d_-]{8,}\.[a-z\d_-]+\.[a-z\d_-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----/i

// Callers supply an explicitly tried alternative or a generated similar request.
// Only the question crosses into practice; version metadata stays outside it.
export function preparePractice(candidate: string, target: Memory, memories: Memory[], now = Date.now()): Practice | undefined {
  if (typeof candidate !== 'string' || !target.lesson || !memories.some(memory => memory.id === target.id) ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(target.reviewedAt) || target.reviewedAt > now ||
      !Number.isSafeInteger(target.expiresAt)) return
  const message = candidate.trim()
  const text = normalize(message)
  if (!message.length || message.length > 1500 || message.includes('\0') || address.test(text) || credential.test(text)) return
  const answers = [target.fix, ...Object.values(target.translations)].map(value => normalize(value ?? '')).filter(Boolean)
  if (answers.some(answer => text.includes(answer))) return
  const subject = 'Support request'
  if (probeFix(subject + ' ' + message, target, memories, now).outcome !== 'reuse') return
  return {
    version: target.id, reviewedAt: target.reviewedAt,
    request: { agent: target.agent === 'Theo' ? 'Iris' : 'Theo', subject, message },
  }
}
