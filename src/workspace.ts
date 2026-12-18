import { articles, tickets, type Article, type Ticket } from './data.ts'

export type Memory = {
  id: string
  articleId: string
  sourceId: string
  fix: string
  agent: Ticket['agent']
  archived: boolean
}

type Resolution = {
  fix: string
  articleId?: string
  usedId?: string
  createdId?: string
  escalated: boolean
}

export type Workspace = {
  extra: Ticket[]
  memories: Memory[]
  resolved: Record<string, Resolution>
  escalations: Record<string, string>
}

export type Decision = {
  article?: Article
  memory?: Memory
  fix: string
  blocked: boolean
}

export function emptyWorkspace(): Workspace {
  return { extra: [], memories: [], resolved: {}, escalations: {} }
}

// Require one unambiguous issue family before reusing any approved text.
export function match(ticket: Ticket): Article | undefined {
  const text = ' ' + (ticket.subject + ' ' + ticket.message).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' '
  const matches = articles.filter(article =>
    article.terms.every(group => group.some(term => text.includes(' ' + term + ' '))))
  return matches.length === 1 ? matches[0] : undefined
}

export function investigate(ticket: Ticket, memories: Memory[]): Decision {
  const article = match(ticket)
  const versions = memories.filter(m => m.articleId === article?.id)
  const memory = versions.find(m => !m.archived)
  // A withdrawn fix must not return through the original playbook.
  const blocked = !memory && versions.length > 0
  return { article, memory, blocked, fix: blocked ? '' : memory?.fix ?? article?.fix ?? '' }
}

export function escalate(state: Workspace, ticket: Ticket, reason: string): Workspace {
  if (!reason.trim() || state.resolved[ticket.id]) throw new Error('A pending case and a reason are required.')
  return { ...state, escalations: { ...state.escalations, [ticket.id]: reason.trim() } }
}

export function archiveMemory(state: Workspace, id: string): Workspace {
  return { ...state, memories: state.memories.map(m => m.id === id ? { ...m, archived: true } : m) }
}

export function resolveTicket(state: Workspace, ticket: Ticket, fix: string, share = true): Workspace {
  fix = fix.trim()
  if (!fix || fix.length > 2000 || state.resolved[ticket.id]) throw new Error('Invalid or duplicate resolution.')
  const { memory, article } = investigate(ticket, state.memories)
  const resolution: Resolution = {
    fix, articleId: article?.id, usedId: memory?.id, escalated: Boolean(state.escalations[ticket.id]),
  }
  let memories = state.memories
  if (share && article && fix !== memory?.fix) {
    if (memory) memories = archiveMemory(state, memory.id).memories
    resolution.createdId = 'fix-' + ticket.id
    memories = [{
      id: resolution.createdId, articleId: article.id, agent: ticket.agent,
      fix, sourceId: ticket.id, archived: false,
    }, ...memories]
  }
  return { ...state, memories, resolved: { ...state.resolved, [ticket.id]: resolution } }
}

// Reconstruct a small review history through the same approval path as the inbox.
export function initialWorkspace(): Workspace {
  let state = emptyWorkspace()
  for (const index of [35, 33, 31, 29, 28, 26, 24, 14, 12]) {
    const ticket = tickets[index]
    state = resolveTicket(state, ticket, investigate(ticket, state.memories).fix)
  }
  return state
}

export function newTicket(state: Workspace, subject: string, message: string): Ticket {
  const ticket: Ticket = {
    id: String(Number(tickets[0].id) + state.extra.length + 1),
    name: 'Demo Customer', company: 'Orbit sandbox', priority: 'Normal',
    age: 0, subject: subject.trim(), message: message.trim(),
    category: 'Other', agent: state.extra.length % 2 ? 'Iris' : 'Theo',
  }
  ticket.category = match(ticket)?.category ?? 'Other'
  return ticket
}

export function reuseCount(state: Workspace, memory: Memory) {
  return Object.values(state.resolved).filter(r => r.usedId === memory.id && r.fix === memory.fix).length
}

export function ticketDecision(state: Workspace, ticket: Ticket): Decision {
  const result = state.resolved[ticket.id]
  if (!result) return investigate(ticket, state.memories)
  return {
    article: articles.find(a => a.id === result.articleId),
    memory: state.memories.find(m => m.id === result.usedId),
    fix: result.fix, blocked: false,
  }
}
