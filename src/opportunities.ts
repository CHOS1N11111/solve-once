import { tickets, type Ticket } from './data.ts'
import { investigate, type Workspace } from './workspace.ts'

// Surface pending cases that can use an existing review without another lesson.
export function reuseOpportunities(state: Workspace, now = Date.now()): Map<string, Ticket[]> {
  const result = new Map<string, Ticket[]>()
  const seen = new Set<string>()
  const owners = new Map<string, Ticket['agent']>()
  for (const ticket of [...state.extra, ...tickets]) {
    if (seen.has(ticket.id)) continue
    seen.add(ticket.id)
    if (state.resolved[ticket.id] || state.escalations[ticket.id]) continue
    const decision = investigate(ticket, state.memories, now)
    const memory = decision.memory
    if (decision.blocked || !memory || !decision.fix || ticket.id === memory.sourceId) continue
    const group = result.get(memory.id) ?? []
    group.push(ticket)
    result.set(memory.id, group)
    owners.set(memory.id, memory.agent)
  }
  const priority = { High: 0, Normal: 1, Low: 2 }
  for (const [id, group] of result) {
    const owner = owners.get(id)
    group.sort((left, right) => priority[left.priority] - priority[right.priority]
      || Number(left.agent === owner) - Number(right.agent === owner)
      || right.age - left.age
      || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
  }
  return result
}
