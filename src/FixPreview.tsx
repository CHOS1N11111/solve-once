import { useMemo, useState } from 'react'
import { ArrowUpRight, CheckCircle2, ChevronDown, FlaskConical, ShieldAlert } from 'lucide-react'
import { tickets, type Ticket } from './data.ts'
import { languageNames } from './languages.ts'
import { boardExample, lessonId, type Lesson } from './learning.ts'
import { probeFix, type Probe } from './preview.ts'
import type { Proposal as Suggestion } from './suggestion.ts'
import { resolveTicket, type Memory, type Workspace } from './workspace.ts'
import './fixPreview.css'

const outcomes: Record<Probe['outcome'], string> = {
  reuse: 'Would reuse this fix', excluded: 'Excluded by the reviewer',
  denied: 'The request denies a required condition', missing: 'Missing a required condition',
  ambiguous: 'Conflicting matches need review', translation: 'No approved translation',
  inactive: 'This version is on hold', unrelated: 'This fix does not apply',
}

type Target = { state: Workspace; memory: Memory }
type Proposal = {
  state: Workspace; ticket: Ticket; draft: string; lesson: Lesson; examples?: Suggestion['examples']
  onQuestion: (value: string) => void
}

function prepare(props: Target | Proposal): Target | undefined {
  if ('memory' in props) return props
  try {
    // Run the actual approval checks on an ephemeral workspace.
    const state = resolveTicket(props.state, props.ticket, props.draft, true, { lesson: props.lesson })
    return { state, memory: state.memories[0] }
  } catch { return undefined }
}

export function FixPreview(props: Target | Proposal) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const target = useMemo(() => open ? prepare(props) : undefined, [open, props])
  const guide = target && !target.memory.lesson ? target.memory : undefined
  const sample = useMemo(() => guide && tickets.find(ticket => ticket.id !== guide.sourceId &&
    probeFix(ticket.subject + ' ' + ticket.message, guide, props.state.memories).outcome === 'reuse'),
  [guide, props.state.memories])
  const examples: [string, string][] = []
  if (target) {
    const { memory } = target
    if ('examples' in props && props.examples) {
      examples.push(['Similar request', props.examples.similar], ['Exception', props.examples.exception])
    } else if (('ticket' in props && props.ticket.subject === boardExample.subject) || memory.articleId === lessonId(boardExample.lesson)) {
      examples.push(['Similar request', boardExample.repeat], ['Offline case', boardExample.repeat + ' I am working offline.'])
    } else if (sample) {
      examples.push(['Similar #' + sample.id, sample.subject + ' ' + sample.message])
    }
  }
  const outcome = target && text.trim() ? probeFix(text, target.memory, target.state.memories) : undefined
  function keepExample(value: string) {
    if (!target || !('onQuestion' in props)) return
    if (!value.trim() || probeFix(value, target.memory, target.state.memories).outcome === 'reuse') {
      props.onQuestion(value.trim())
    }
  }
  return <details className="fix-probe" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><FlaskConical size={15}/>Test this fix<ChevronDown size={14}/></summary>
    {open && (target ? <>
      <div className="probe-examples row">{examples.map(([label, value]) =>
        <button type="button" className="text-button" key={label} onClick={() => { setText(value); keepExample(value) }}>{label}</button>)}
      </div>
      <label>Try another request
        <textarea rows={2} maxLength={1500} value={text} onChange={event => setText(event.target.value)}
          onBlur={event => keepExample(event.target.value)}
          placeholder="Describe a similar issue or an exception."/>
      </label>
      {outcome && <div className={'probe-result ' + (outcome.fix ? 'probe-pass' : 'probe-hold')} role="status">
        <b className="row">{outcome.fix ? <CheckCircle2 size={15}/> : <ShieldAlert size={15}/>}{outcomes[outcome.outcome]}</b>
        {outcome.conditions?.map(line => <span className="probe-term" key={line}>{line}</span>)}
        {outcome.fix && <><small>{languageNames[outcome.language]}</small><p lang={outcome.language}>{outcome.fix}</p></>}
      </div>}
    </> : <small>Complete the reply and its matching conditions first.</small>)}
  </details>
}

export function RelatedTickets({ matches, openTicket }: { matches: Ticket[]; openTicket: (id: string) => void }) {
  if (!matches.length) return null
  return <section className="next-matches">
    <h3>Ready for review <small>{matches.length}</small></h3>
    {matches.map(ticket => <button className="row" key={ticket.id} onClick={() => openTicket(ticket.id)}>
      <small>#{ticket.id}</small><span>{ticket.subject}</span><small>{ticket.agent}</small><ArrowUpRight size={14}/>
    </button>)}
  </section>
}
