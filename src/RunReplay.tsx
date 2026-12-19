import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleCheck, Cloud, Database, FileCheck2, FileText, GitBranch, HardDrive, Layers3, LockKeyhole, Search, Sparkles, X } from 'lucide-react'
import { tickets } from './data.ts'
import { Bot, duration } from './ui.tsx'
import { runSummary, type RunReport } from './runReport.ts'
import './runReplay.css'

function number(value?: number) { return value === undefined ? 'Unavailable' : value.toLocaleString('en-US') }

export function RunReplay({ report, clear, bundled = false }: { report: RunReport; clear: () => void; bundled?: boolean }) {
  const [position, setPosition] = useState(0)
  const replayId = useId()
  useEffect(() => { setPosition(0) }, [report])
  const summary = runSummary(report.rows)
  const guideObservations = report.rows.filter(row => row.matchedGuide !== undefined)
  const guideMatches = guideObservations.filter(row => row.matchedGuide).length
  const index = Math.min(position, Math.max(0, report.rows.length - 1))
  const row = report.rows[index]
  const ticket = tickets.find(ticket => ticket.id === row?.ticketId)
  const source = tickets.find(ticket => ticket.id === row?.sourceId)
  const hit = row?.sourceId !== undefined
  const sharedTime = (item: RunReport['rows'][number]) => item.searchMs + (report.model && item.sourceId === undefined ? item.draftMs ?? 0 : 0) + (item.writeMs ?? 0)
  const phases = [
    { label: 'First encounters', rows: report.rows.filter(row => row.published) },
    { label: 'Repeat encounters', rows: report.rows.filter(row => !row.published) },
  ].map(phase => {
    const totals = runSummary(phase.rows)
    const count = phase.rows.length
    const generations = report.model ? totals.actualCalls - totals.avoidedCalls : 0
    return {
      ...phase,
      tokens: report.model && count && totals.sharedTokens !== undefined ? totals.sharedTokens / count : undefined,
      operations: count ? (totals.searches + totals.writes + generations) / count : undefined,
      time: count ? phase.rows.reduce((total, item) => total + sharedTime(item), 0) / count : undefined,
      searches: count ? totals.searches / count : 0,
      writes: count ? totals.writes / count : 0,
      generations: count ? generations / count : 0,
    }
  })
  const tokensAvailable = summary.baselineTokens !== undefined && summary.sharedTokens !== undefined
  const reduction = summary.baselineTokens && summary.sharedTokens !== undefined && summary.sharedTokens < summary.baselineTokens
    ? (100 * (1 - summary.sharedTokens / summary.baselineTokens)).toFixed(1) + '% fewer tokens'
    : 'Input + output'
  const repeats = summary.tickets - summary.writes
  const bars = report.model ? [
    { label: 'Control', value: summary.baselineTokens },
    { label: 'Shared workflow', value: summary.sharedTokens },
  ] : [
    { label: 'Same agent', value: summary.hits - summary.crossAgent },
    { label: 'Different agent', value: summary.crossAgent },
    { label: 'No verified match', value: repeats - summary.hits },
  ]
  const maximum = report.model ? Math.max(summary.baselineTokens ?? 0, summary.sharedTokens ?? 0, 1) : repeats
  const player = useRef<HTMLElement>(null)
  const firstHandoff = report.rows.findIndex(item => item.sourceId &&
    tickets.find(t => t.id === item.sourceId)?.agent !== tickets.find(t => t.id === item.ticketId)?.agent)
  const avgDraft = report.rows.reduce((sum, item) => sum + (item.draftMs ?? 0), 0) / summary.tickets
  const avgShared = report.rows.reduce((sum, item) => sum + sharedTime(item), 0) / summary.tickets

  return <section className="run-replay" aria-label={bundled ? 'Recorded evaluation replay' : 'Imported evaluation replay'}>
    <header className="rr-header">
      <div className="rr-heading"><span className="rr-eyebrow"><LockKeyhole size={12}/>{bundled ? 'Recorded session' : 'Read-only imported replay'}</span><h2>Evaluation replay</h2><p>Compare first encounters with repeat tickets.</p></div>
      <button className="secondary" onClick={clear}><X size={15}/>Clear report</button>
    </header>
    <div className="rr-provenance"><div className="row">
      <span className="rr-source">{report.meko ? <Cloud size={14}/> : <HardDrive size={14}/>} {report.meko ? 'Live Meko' : 'Local store'}</span>
      <span className="rr-source">{report.model ? <Sparkles size={14}/> : <FileText size={14}/>} {report.model ? 'Model' : 'Guide'}</span>
    </div><span>{bundled ? 'Bundled · self-reported' : 'Imported · self-reported'}</span></div>

    <div className="rr-metrics">
      <div className="rr-metric"><span className="rr-metric-icon">{report.model ? <Sparkles size={18}/> : <Database size={18}/>}</span>
        <small>{report.model ? 'Actual model calls' : 'Reviewed fixes'}</small>
        <strong>{report.model ? summary.actualCalls : summary.writes}</strong>
        <p>{report.model ? 'Including control drafts' : 'One per issue family'}</p></div>
      <div className="rr-metric rr-metric-teal"><span className="rr-metric-icon"><Layers3 size={18}/></span>
        <small>Verified reuses</small><strong>{summary.hits}<span> / {repeats}</span></strong><p>Repeat tickets</p></div>
      <div className="rr-metric"><span className="rr-metric-icon"><GitBranch size={18}/></span>
        <small>{report.model ? 'Potential calls avoided' : 'Cross-agent reuses'}</small>
        <strong>{report.model ? summary.avoidedCalls : summary.crossAgent}</strong>
        <p>{report.model ? 'Shared workflow vs. control' : 'A different agent replied'}</p></div>
    </div>

    <div className="rr-comparison">
      <section className="rr-tokens" aria-labelledby={replayId + '-tokens'}>
        <div className="rr-section-title"><h3 id={replayId + '-tokens'}>{report.model ? 'Model token totals' : 'Repeat ticket outcomes'}</h3>
          <span className="rr-subtle">{report.model ? reduction : repeats + (repeats === 1 ? ' repeat' : ' repeats')}</span></div>
        {bars.map(({ label, value }, i) => <div className={'rr-token-row ' + (i === 1 ? 'rr-shared' : 'rr-control')} key={label}>
          <div><span>{label}</span><strong>{number(value)}</strong></div>
          <div className={'rr-token-track' + (value === undefined ? ' rr-unavailable' : '')}><span style={{ width: 100 * (value ?? 0) / maximum + '%' }}/></div>
        </div>)}
        {report.model && <div className="rr-operation-detail">
          <div><b>Control time / ticket</b><span>{duration(avgDraft)}</span></div>
          <div><b>Shared time / ticket</b><span>{duration(avgShared)}</span></div>
        </div>}
        <p className="rr-note">{report.model
          ? (tokensAvailable ? 'Shared totals exclude drafts generated only for the control.' : 'Token totals require usage for every draft.') + ' Time compares generation alone with search, any generation and writes on the same tickets.'
          : 'Guide-only run. No model calls were made. Run the local benchmark to compare context tokens.'}</p>
        {firstHandoff >= 0 && <button className="text-button rr-jump" onClick={() => {
          setPosition(firstHandoff)
          player.current?.focus({ preventScroll: true })
          player.current?.scrollIntoView({ block: 'start' })
        }}>View a cross-agent handoff<ArrowRight size={15}/></button>}
      </section>
      <section className="rr-times rr-phase-comparison" aria-labelledby={replayId + '-times'}><div className="rr-section-title"><h3 id={replayId + '-times'}>First vs repeat</h3><span className="rr-subtle">Shared workflow · average / ticket</span></div>
        <table className="rr-phase-table"><thead><tr><th scope="col">Per ticket</th>{phases.map(phase => <th scope="col" key={phase.label}>{phase.label === 'First encounters' ? 'First' : 'Repeat'}<small>{phase.rows.length} {phase.rows.length === 1 ? 'ticket' : 'tickets'}</small></th>)}</tr></thead>
          <tbody>{([
            ['Model tokens', 'tokens'], ['Service operations', 'operations'], ['Measured time', 'time'],
          ] as const).map(([label, field]) => {
            if (!report.model && field === 'tokens') return null
            const maximum = Math.max(...phases.map(phase => phase[field] ?? 0)) || 1
            return <tr key={field}><th scope="row">{label}</th>{phases.map(phase => {
              const value = phase[field]
              return <td key={phase.label}><strong>{value === undefined ? 'Unavailable' : field === 'time' ? duration(value) : value.toLocaleString('en-US', { maximumFractionDigits: 2 })}</strong>
                <span className={'rr-phase-bar' + (value === undefined ? ' rr-unavailable' : '')}><span style={{ width: value === undefined ? '0%' : 100 * value / maximum + '%' }}/></span></td>
            })}</tr>
          })}</tbody>
        </table>
        <div className="rr-operation-detail">{phases.map(phase => <div key={phase.label}><b>{phase.label === 'First encounters' ? 'First' : 'Repeat'} ops / ticket</b><span>{phase.rows.length ? <>{number(phase.searches)} search · {number(phase.writes)} write{report.model && <> · {number(phase.generations)} model</>}</> : 'Unavailable'}</span></div>)}</div>
        <p className="rr-note">Operations count searches, writes{report.model ? ' and shared model calls' : ''}. Timing excludes control-only drafts, local CPU and review. First and repeat groups contain different tickets.</p>
      </section>
    </div>

    <div className="rr-observations" aria-label="Run observations">
      <div><Search size={16}/><strong>{summary.searches}</strong><span>searches</span></div>
      <div><Database size={16}/><strong>{summary.writes}</strong><span>writes</span></div>
      {report.model
        ? <div><GitBranch size={16}/><strong>{summary.crossAgent}</strong><span>cross-agent hits</span></div>
        : <div><Search size={16}/><strong>{duration(summary.avgSearchMs)}</strong><span>average search</span></div>}
      <div><CircleCheck size={16}/><strong>{summary.tickets ? Math.round(100 * summary.sharedPass / summary.tickets) + '%' : 'Unavailable'}</strong><span>shared checks passed</span></div>
    </div>
    <div className="rr-method"><FileCheck2 size={17}/><p>Recorded checks passed on <b>{summary.baselinePass}/{summary.tickets}</b> control tickets and <b>{summary.sharedPass}/{summary.tickets}</b> shared tickets. New reports check English instructions, key limits and issue IDs. Older reports use fixed phrases. Valid paraphrases can fail.{guideObservations.length > 0 && ` ${guideMatches} of ${guideObservations.length} model drafts repeated the guide verbatim.`}</p></div>

    <section ref={player} tabIndex={-1} className="rr-player" aria-labelledby={replayId + '-title'}>
      <div className="rr-player-heading"><div><span className="rr-eyebrow">TICKET BY TICKET</span><h3 id={replayId + '-title'}>Follow the handoff</h3></div>
        <div className="rr-player-controls"><button className="secondary rr-step-button" disabled={index === 0 || !row} onClick={() => setPosition(index - 1)} aria-label="Previous ticket"><ChevronLeft size={17}/></button>
          <span aria-live="polite">{row ? index + 1 : 0} <span>/ {report.rows.length}</span></span>
          <button className="secondary rr-step-button" disabled={!row || index === report.rows.length - 1} onClick={() => setPosition(index + 1)} aria-label="Next ticket"><ChevronRight size={17}/></button></div>
      </div>
      <div className="rr-progress" aria-label="Choose a ticket">{report.rows.map((item, itemIndex) => <button key={item.ticketId} aria-label={`Ticket ${itemIndex + 1}, #${item.ticketId}`}
        aria-current={itemIndex === index ? 'step' : undefined} className={item.sourceId ? 'rr-progress-hit' : ''} onClick={() => setPosition(itemIndex)}/>)}</div>
      {row ? <>
        <div className="rr-ticket-heading"><div><span className="rr-ticket-id">#{row.ticketId}</span><span className={'status ' + (hit ? 'good' : 'muted')}>{hit ? 'Verified reuse' : row.published ? 'First encounter' : 'Memory miss'}</span></div><h3>{ticket?.subject ?? 'Synthetic support ticket'}</h3></div>
        <div className="rr-handoff">
          <div className="rr-actor">{source ? <Bot name={source.agent} size={34}/> : <span className="rr-guide-icon"><FileText size={20}/></span>}<div><small>{hit ? 'APPROVED SOURCE' : 'REFERENCE'}</small><strong>{source ? `${source.agent} · #${source.id}` : 'Orbit guide'}</strong><p>{source?.subject ?? 'Fixed, reviewed manual solution'}</p></div></div>
          <span className="rr-handoff-arrow"><ArrowRight size={20}/></span>
          <div className="rr-actor">{ticket && <Bot name={ticket.agent} size={34}/>}<div><small>RESPONDING AGENT</small><strong>{ticket?.agent ?? 'Demo agent'} · #{row.ticketId}</strong><p>{hit ? source?.agent !== ticket?.agent ? 'Cross-agent handoff' : 'Same-agent reuse' : 'Investigates the issue'}</p></div></div>
        </div>
        <ol className="rr-timeline">
          <li><span className="rr-event-icon"><Search size={17}/></span><div><div className="rr-event-heading"><h4>Search {report.meko ? 'Meko' : 'local store'}</h4><b>{duration(row.searchMs)}</b></div><p>{row.counts.memory} memory · {row.counts.knowledge} knowledge · {row.counts.conversations} conversation results</p><small>{hit ? 'Exact approved source record verified.' : 'No exact approved source record verified.'}</small></div></li>
          <li className={hit ? 'rr-event-verified' : ''}><span className="rr-event-icon">{hit ? <Check size={18}/> : report.model ? <Sparkles size={17}/> : <FileText size={17}/>}</span><div><div className="rr-event-heading"><h4>{hit ? 'Reuse verified manual solution' : report.model ? 'Draft once for both workflows' : 'Prepare guide solution'}</h4><b>{hit ? report.model ? 'Model skipped' : 'Verified reuse' : report.model && row.draftMs !== undefined ? duration(row.draftMs) : 'Local guide'}</b></div><p>{hit ? 'Uses the approved manual solution without a model request.' : report.model ? 'Both workflows share one model draft.' : 'Uses the Orbit guide without a model request.'}</p>
            {!hit && report.model && <small>{row.usage ? `${number(row.usage.inputTokens)} input + ${number(row.usage.outputTokens)} output = ${number(row.usage.totalTokens)} model tokens${row.usage.reasoningTokens !== undefined ? ` · ${number(row.usage.reasoningTokens)} reasoning tokens included in output` : ''}` : 'Token usage unavailable.'}</small>}</div></li>
          {row.published && <li><span className="rr-event-icon"><Database size={17}/></span><div><div className="rr-event-heading"><h4>Approve manual solution and write</h4><b>{row.writeMs === undefined ? 'Unavailable' : duration(row.writeMs)}</b></div><p>Writes the fixed original guide solution. Raw model output is not saved.</p></div></li>}
        </ol>
        <div className="rr-ticket-footer"><span className="row"><CircleCheck size={15}/>Shared answer check <b>{row.sharedPass ? 'Pass' : 'Fail'}</b></span><span>Shared measured time <strong>{duration(sharedTime(row))}</strong></span></div>
        {report.model && <div className="rr-control-detail"><span className="rr-control-label">CONTROL WORKFLOW</span><p>{hit ? 'This draft ran only for the control. Its time and tokens are excluded from shared totals.' : 'Both workflows share this draft. It counts as one actual call.'}{row.matchedGuide !== undefined && (row.matchedGuide ? ' Model draft repeated the guide verbatim.' : ' Model draft wording differed from the guide.')}</p><div><span>Generation <b>{row.draftMs === undefined ? 'Unavailable' : duration(row.draftMs)}</b></span><span>Tokens <b>{number(row.usage?.totalTokens)}</b></span><span>Phrase check <b>{row.baselinePass ? 'Pass' : 'Fail'}</b></span></div></div>}
      </> : <p className="rr-empty">No ticket observations are available in this report.</p>}
    </section>
    <p className="rr-disclaimer"><LockKeyhole size={13}/>Viewing this report makes no service requests and leaves the inbox unchanged.
      {report.model && ' Control drafts counted toward actual usage. Potential calls avoided describe the shared workflow alone.'}</p>
  </section>
}
