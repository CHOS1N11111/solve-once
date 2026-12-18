import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Check,
  CircleCheck, CircleDashed, Clock3, Copy, FileText, History, Layers3, ListFilter, Mail, PanelRight,
  Pencil, Plus, Search, ShieldCheck, Sparkles, Tag, X, CornerUpRight, ClipboardCheck, UserRound,
} from 'lucide-react'
import { tickets, type Ticket } from './data.ts'
import { escalate, investigate, resolveTicket, ticketDecision, type Decision } from './workspace.ts'
import type { Actions } from './main.tsx'
import { age, Avatar, Bot, Dialog, Handoff, Priority } from './ui.tsx'

type DeskProps = Actions & { ticket: Ticket; create: () => void }
type TicketProps = Actions & { ticket: Ticket; decision: Decision }
type Filter = 'All tickets' | 'High priority' | 'Needs specialist' | 'Memory matches'

export function Desk({ state, update, openTicket, ticket, create }: DeskProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('All tickets')
  const [showFilters, setShowFilters] = useState(false)
  const [panel, setPanel] = useState<'ticket' | 'list' | 'context'>('ticket')
  const search = useRef<HTMLInputElement>(null)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const all = [...state.extra, ...tickets]
  const resolved = Boolean(state.resolved[ticket.id])
  const [closed, setClosed] = useState(resolved)
  const decision = ticketDecision(state, ticket)
  const count = Object.keys(state.resolved).length
  const props = { state, update, openTicket: select, ticket, decision }

  useEffect(() => {
    setClosed(resolved)
    setPanel('ticket')
  }, [ticket.id, resolved])
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: 'nearest' })
  }, [ticket.id, closed])
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (e.key === '/' && !document.querySelector('dialog[open]') && !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) {
        e.preventDefault()
        setPanel('list')
        requestAnimationFrame(() => search.current?.focus())
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [])

  function select(id: string) {
    setPanel('ticket')
    if (Boolean(state.resolved[id]) !== closed || !visible.some(t => t.id === id)) {
      setFilter('All tickets')
      setQuery('')
      setClosed(Boolean(state.resolved[id]))
    }
    openTicket(id)
  }

  const visible = all.filter(t => {
    if (Boolean(state.resolved[t.id]) !== closed) return false
    if (filter === 'High priority' && t.priority !== 'High') return false
    if (filter === 'Needs specialist' && !state.escalations[t.id]) return false
    if (filter === 'Memory matches' && !ticketDecision(state, t).memory) return false
    return [t.subject, t.name, t.company, t.category, '#' + t.id, t.message, t.agent]
      .some(value => value.toLowerCase().includes(query.trim().toLowerCase()))
  })
  const index = visible.findIndex(t => t.id === ticket.id)
  const filters: Filter[] = ['All tickets', 'High priority', 'Needs specialist', 'Memory matches']

  return <main className={'desk panel-' + panel}>
    <aside className="queue" aria-label="Tickets">
      <div className="queue-head">
        <div className="row between"><h1>Tickets</h1>
          <button className="primary new" aria-label="New ticket" title="New ticket" onClick={create}><Plus size={18} strokeWidth={2.3}/></button>
        </div>
        <div className="row search-row">
          <div className="search"><Search size={16}/>
            <input type="search" aria-label="Search tickets" placeholder="Search tickets" ref={search} value={query} onChange={e => setQuery(e.target.value)}/>
            {!query && <kbd>/</kbd>}
          </div>
          <button className={'icon filter ' + (filter !== 'All tickets' ? 'selected' : '')} title="Filter tickets"
            aria-label="Filter tickets" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><ListFilter size={18}/></button>
          {showFilters && <>
            <button aria-label="Close filters" className="dismiss" onClick={() => setShowFilters(false)}/>
            <div className="popover" onKeyDown={e => { if (e.key === 'Escape') setShowFilters(false) }}>
              {filters.map(f => <button key={f} className="row between" onClick={() => {
                setFilter(f)
                setShowFilters(false)
              }}>{f}{filter === f && <Check size={16}/>}</button>)}
            </div>
          </>}
        </div>
        {filter !== 'All tickets' && <button className="chip" onClick={() => setFilter('All tickets')}>{filter}<X size={12}/></button>}
        <div className="tabs row">
          <button aria-pressed={!closed} onClick={() => setClosed(false)}>Open <span>{all.length - count}</span></button>
          <button aria-pressed={closed} onClick={() => setClosed(true)}>Resolved <span>{count}</span></button>
        </div>
      </div>
      <div className="queue-list">
        {visible.map(t => <button key={t.id} ref={t.id === ticket.id ? selectedRow : null}
          aria-current={t.id === ticket.id ? 'true' : undefined} className="ticket-row" onClick={() => select(t.id)}>
          <Avatar ticket={t}/>
          <span className="row-info">
            <span className="row between"><b>{t.name}</b><small>{age(t.age)}</small></span>
            <span className="subject">{t.subject}</span>
            <span className="row meta"><Priority ticket={t}/><span>#{t.id}</span><i/>{
              state.escalations[t.id] && !closed ? <span className="warning">Escalated</span> : t.category}</span>
          </span>
        </button>)}
        {!visible.length && <div className="empty"><Search size={24}/><b>No tickets here</b>
          {(query || filter !== 'All tickets') && <button className="text-button" onClick={() => {
            setFilter('All tickets')
            setQuery('')
          }}>Clear filters</button>}</div>}
      </div>
    </aside>
    <article className="ticket-detail" key={ticket.id}>
      <div className="case-toolbar row between">
        <div className="row crumb">
          <button className="mobile-back icon" aria-label="Back to tickets" onClick={() => setPanel('list')}><ArrowLeft size={18}/></button>
          Ticket <span>#{ticket.id}</span><CopyTicket id={ticket.id}/>
        </div>
        <div className="row pager">
          {index >= 0 && <small>{index + 1} of {visible.length}</small>}
          <button className="icon" aria-label="Previous ticket" disabled={index <= 0} onClick={() => select(visible[index - 1].id)}><ChevronLeft size={18}/></button>
          <button className="icon" aria-label="Next ticket" disabled={index < 0 || index === visible.length - 1} onClick={() => select(visible[index + 1].id)}><ChevronRight size={18}/></button>
          <button className="open-context icon" aria-label="Show agent context" onClick={() => setPanel('context')}><PanelRight size={18}/></button>
        </div>
      </div>
      <div className="case-inner">
        <h1>{ticket.subject}</h1>
        <div className="case-labels row">
          {resolved ? <span className="status good"><CircleCheck size={14}/>Resolved</span> :
            <span className="status pending"><Clock3 size={13}/>{state.escalations[ticket.id] ? 'Escalated' : 'Needs review'}</span>}
          <span className="divider"/><Priority ticket={ticket} full/>
          <span className="row"><Tag size={14}/>{ticket.category}</span>
        </div>
        <section className="customer">
          <div className="row">
            <Avatar ticket={ticket}/>
            <div><strong>{ticket.name}</strong><small>{ticket.company}</small></div>
            <span className="message-age row"><Mail size={14}/>{ticket.age === 0 ? 'Just now' : age(ticket.age) + ' ago'}</span>
          </div>
          <p>{ticket.message}</p>
        </section>
        <Draft {...props} key={[ticket.id, decision.memory?.id, decision.blocked].join('-')}/>
      </div>
    </article>
    <aside className="context" key={'context-' + ticket.id} aria-label="Agent context">
      <div className="row between"><h2 className="row"><Layers3 size={19}/>Agent context</h2>
        <button className="icon close-context" aria-label="Close agent context" onClick={() => setPanel('ticket')}><X size={18}/></button>
      </div>
      <Context {...props}/>
    </aside>
  </main>
}

function CopyTicket({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  return <button className="icon" aria-label="Copy ticket link" title="Copy ticket link" onClick={async () => {
    const url = new URL('#inbox/' + id, location.href).href
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { window.prompt('Copy ticket link', url) }
  }}>{copied ? <Check size={14}/> : <Copy size={14}/>}</button>
}

function Draft({ state, update, openTicket, ticket, decision }: TicketProps) {
  const { article, memory, fix, blocked } = decision
  const [body, setBody] = useState(fix)
  const [editing, setEditing] = useState(!fix)
  const [reason, setReason] = useState('')
  const [showEscalate, setShowEscalate] = useState(false)
  const [share, setShare] = useState(Boolean(article))
  const done = state.resolved[ticket.id]
  const note = state.escalations[ticket.id]
  const changing = Boolean(article && (!memory || body.trim() !== memory.fix))
  const next = [...state.extra, ...tickets].find(t => {
    if (state.resolved[t.id] || !article || ticket.agent === t.agent) return false
    return investigate(t, state.memories).article?.id === article.id
  })
  const approved = done?.createdId ? state.memories.find(m => m.id === done.createdId) : undefined

  return <>
    {note && <div className="human-note"><b>Specialist review</b><p>{note}</p></div>}
    <section className={'draft ' + (done ? 'done' : '')}>
      <div className="row draft-head">
        {done ? <CircleCheck size={20}/> : <Sparkles size={19}/>}
        <h2>{done ? 'Approved reply' : note || !fix ? 'Specialist reply' : 'Suggested reply'}</h2>
        <span className="agent row"><Bot name={ticket.agent} size={19}/>{ticket.agent}</span>
        {!done && !editing && <button className="edit text-button" onClick={() => setEditing(true)}><Pencil size={14}/>Edit</button>}
      </div>
      <div className="draft-inner">
        {!done && !fix && <p className="caution">{blocked ? 'The previous fix was retired. Write a replacement before resolving.' :
          'No single guide matched this ticket. Request a specialist or enter a one-time reply.'}</p>}
        <p>Hi {ticket.name.split(' ')[0]},</p>
        {editing && !done ? <textarea aria-label="Resolution text" placeholder="Write the steps that solve this issue…" rows={5}
          value={body} onChange={e => setBody(e.target.value)} maxLength={2000}/> : <p>{done?.fix ?? body}</p>}
        {memory ? <button className="reference row" onClick={() => openTicket(memory.sourceId)}>
          <Layers3 size={14}/>{body.trim() === memory.fix ? 'Reused fix' : 'Based on fix'} from #{memory.sourceId}<ArrowUpRight size={13}/>
        </button> : article && <span className="reference row"><BookOpen size={14}/>{blocked || done?.escalated ? 'Specialist review' : 'Orbit help center'}</span>}
        {!done && changing && <label className="row checkbox"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)}/>
          {memory ? 'Replace the shared fix with this revision' : 'Save this fix to shared memory'}</label>}
      </div>
      {!done && <div className="draft-actions row between">
        {editing && fix ? <button className="text-button" onClick={() => { setBody(fix); setEditing(false) }}>Cancel edit</button> :
          !note ? <button className="secondary" onClick={() => setShowEscalate(true)}><CornerUpRight size={15}/>Escalate</button> : <span/>}
        <button className="primary" disabled={!body.trim()}
          onClick={() => update(resolveTicket(state, ticket, body, share), changing && share ? 'Resolved and saved to memory' : 'Ticket resolved')}>
          <Check size={17}/>Approve &amp; resolve</button>
      </div>}
    </section>
    {done && <div className="after-review row between">
      <span className="row"><ShieldCheck size={16}/>{approved ? approved.archived ? 'Fix retired' : 'Saved to memory' :
        memory && memory.fix === done.fix ? 'Reused verified fix' : 'Resolved privately'}</span>
      {next && <button className="text-button" onClick={() => openTicket(next.id)}>Similar ticket #{next.id}<ArrowRight size={15}/></button>}
    </div>}
    {showEscalate && <Dialog title="Escalate to a specialist" close={() => setShowEscalate(false)}>
      <p>The ticket stays open for manual review. A specialist can edit and approve the fix here.</p>
      <label>Review note<textarea rows={4} value={reason} maxLength={500} placeholder="What should the specialist check?" onChange={e => setReason(e.target.value)}/></label>
      <div className="modal-actions"><button className="secondary" onClick={() => setShowEscalate(false)}>Cancel</button>
        <button disabled={!reason.trim()} className="primary" onClick={() => {
          update(escalate(state, ticket, reason), 'Ticket escalated for review')
          setEditing(true)
          setShowEscalate(false)
        }}>Escalate ticket</button></div>
    </Dialog>}
  </>
}

function Context({ state, ticket, openTicket, decision }: TicketProps) {
  const { memory, article, blocked } = decision
  const done = state.resolved[ticket.id]
  const saved = done?.createdId && state.memories.find(item => item.id === done.createdId)
  const note = state.escalations[ticket.id]
  const reused = Boolean(memory && decision.fix === memory.fix)
  const replyOrigin = memory
    ? reused ? ticket.agent + ' reused the shared fix' : 'A reviewer adapted the shared fix'
    : article ? ticket.agent + ' reviewed the guide' : 'A reviewer supplied a one-time reply'
  const timeline = [
    [Search, 'Searched context', 'Shared fixes and help center'],
    [memory ? Layers3 : FileText, memory ? 'Found a verified fix' : blocked ? 'Excluded retired fix' : article ? 'Found a guide' : 'No clear match',
      memory ? 'Learned by ' + memory.agent + ' on #' + memory.sourceId : article?.category ?? 'A specialist is needed'],
    ...(decision.fix ? [[ClipboardCheck, done?.escalated ? 'Specialist reply' : 'Prepared reply', replyOrigin] as const] : []),
    ...(note ? [[UserRound, 'Escalated for review', 'Specialist requested'] as const] : []),
    [done ? CircleCheck : CircleDashed, done ? 'Approved and resolved' : 'Awaiting approval',
      done ? done.createdId ? 'Saved to shared memory' : reused ? 'Reused approved fix' : 'Resolved privately' : 'Human review required'],
  ] as const

  return <>
    <section className="source-box">
      <div className="source-title row between"><b>Shared memory</b>
        <span className={'status ' + (memory || (saved && !saved.archived) ? 'good' : 'muted')}>
          {memory ? <><Check size={13} strokeWidth={2.7}/>Match</> : saved ? saved.archived ? 'Retired' : 'Saved' : blocked ? 'Retired' : 'No match'}
        </span>
      </div>
      {memory ? <>
        <Handoff from={memory.agent} to={ticket.agent}/>
        <button className="source-detail" onClick={() => openTicket(memory.sourceId)}>
          <strong>{article?.title}</strong>
          <span className="row">Source ticket #{memory.sourceId}<ArrowUpRight size={14}/></span>
        </button>
      </> : saved ? <p>{saved.archived ? 'This fix is kept for history and excluded from new replies.' :
        ticket.agent + ' learned this fix after review. Other agents can now reuse it.'}</p> :
        <p>{blocked ? 'This fix was withdrawn. A reviewer must supply a new one.' :
        'No approved fix was found for this issue.'}</p>}
    </section>
    {article && <details className="knowledge">
      <summary className="row"><BookOpen size={17}/><span>Knowledge base</span><span className="number">1</span><ChevronDown size={15}/></summary>
      <div><b>{article.title}</b><p>{article.excerpt}</p><small>Orbit help center · {article.category}</small></div>
    </details>}
    <section className="trace">
      <h3 className="row"><History size={17}/>Decision trace</h3>
      <ol>{timeline.map(([Icon, title, info], i) =>
        <li key={title} className={i === timeline.length - 1 && !done ? 'current' : ''}>
          <span className="trace-icon"><Icon size={14}/></span>
          <div><b>{title}</b><small>{info}</small></div>
        </li>)}</ol>
    </section>
  </>
}
