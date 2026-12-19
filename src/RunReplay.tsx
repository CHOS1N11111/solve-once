import { useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { tickets } from './data.ts'
import { Bot, duration } from './ui.tsx'
import { runSummary, type RunReport, type RunRow } from './runReport.ts'
import { replayCsv, replayMetrics, sharedTime } from './replayMetrics.ts'
import './runReplay.css'

const ticket = (id?: string) => tickets.find(item => item.id === id)
const crossAgent = (row: RunRow) => !!row.sourceId && ticket(row.sourceId)?.agent !== ticket(row.ticketId)?.agent
const number = (value?: number) => value === undefined ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 2 })
const time = (value?: number) => value === undefined ? '—' : duration(value)
const checks = (row: RunRow) => row.baselinePass && row.sharedPass

function download(report: RunReport) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([replayCsv(report)], { type: 'text/csv;charset=utf-8' }))
  link.download = 'solve-once-tickets.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function Tickets({ report }: { report: RunReport }) {
  const filters = [
    ['All tickets', report.rows], ['Cross-agent', report.rows.filter(crossAgent)],
    ['Missed repeats', report.rows.filter(row => !row.published && !row.sourceId)],
    ['Failed checks', report.rows.filter(row => !checks(row))],
  ] as const
  const [filter, setFilter] = useState(0)
  const [position, setPosition] = useState(0)
  const entries = filters[filter][1]
  const row = entries[position]
  const subject = ticket(row.ticketId)!
  const source = ticket(row.sourceId)
  return <details className="rr-player">
    <summary>Ticket replay · {report.rows.length}</summary>
    <div className="rr-filter row between">
      <select aria-label="Filter replay tickets" value={filter} onChange={event => {
        setFilter(Number(event.target.value))
        setPosition(0)
      }}>
        {filters.map(([name, rows], index) => <option key={name} value={index} disabled={!rows.length}>{name} ({rows.length})</option>)}
      </select>
      <div className="row rr-controls">
        <button className="icon" aria-label="Previous ticket" disabled={!position} onClick={() => setPosition(position - 1)}><ChevronLeft size={17}/></button>
        {position + 1} / {entries.length}
        <button className="icon" aria-label="Next ticket" disabled={position + 1 === entries.length} onClick={() => setPosition(position + 1)}><ChevronRight size={17}/></button>
      </div>
    </div>
    <div className="rr-path" role="group" aria-label="Choose ticket">
      {entries.map((item, i) => <button key={item.ticketId} title={'#' + item.ticketId + ' · ' + ticket(item.ticketId)?.subject}
        aria-label={'Ticket #' + item.ticketId} className={!checks(item) ? 'failed' : item.sourceId ? 'hit' : ''}
        aria-current={position === i ? 'step' : undefined} onClick={() => setPosition(i)}/>)}
    </div>
    <div className="rr-subject" aria-live="polite">
      <h3>#{row.ticketId} · {subject.subject}</h3>
      <div className="row rr-agents">
        {source ? <><Bot name={source.agent} size={23}/>{source.agent} · #{source.id}</> : row.published ? 'First encounter' : 'No verified match'}
        <ArrowRight size={16}/><Bot name={subject.agent} size={23}/>{subject.agent}
        {source && <span className="status good">{report.model ? 'Model skipped' : 'Verified reuse'}</span>}
      </div>
    </div>
    <table className="rr-table"><thead><tr><th>Per ticket</th><th>Control</th><th>Shared</th></tr></thead>
      <tbody>
        <tr><th>Checks</th>{[row.baselinePass, row.sharedPass].map((ok, index) =>
          <td key={index} className={ok ? '' : 'rr-fail'}>{ok ? 'Pass' : 'Fail'}</td>)}</tr>
        {report.model && <tr><th>Model tokens</th><td>{number(row.usage?.totalTokens)}</td><td>{source ? '0' : number(row.usage?.totalTokens)}</td></tr>}
        <tr><th>Time</th><td>{time(row.draftMs)}</td><td>{time(sharedTime(row))}</td></tr>
      </tbody>
    </table>
    <div className="rr-trace">
      <span>Search {time(row.searchMs)}</span>
      {report.model && <span>Generation {time(row.draftMs)}{source && ' (control only)'}</span>}
      {row.published && <span>Write {time(row.writeMs)}</span>}
      <span>{row.counts.memory} memory · {row.counts.knowledge} knowledge · {row.counts.conversations} conversation hits</span>
      {row.usage && <span>{number(row.usage.inputTokens)} in · {number(row.usage.outputTokens)} out
        {row.usage.reasoningTokens !== undefined && ' (includes ' + number(row.usage.reasoningTokens) + ' reasoning)'}</span>}
      {row.matchedGuide && <span>Draft copied the guide</span>}
    </div>
  </details>
}

export function RunReplay({ report, clear, bundled = false }: { report: RunReport; clear: () => void; bundled?: boolean }) {
  const { rows, model } = report
  const total = runSummary(rows)
  const { first, repeat, all } = replayMetrics(report)
  const withGuideCheck = rows.filter(row => row.matchedGuide !== undefined)
  const saved = total.baselineTokens && total.sharedTokens !== undefined
    ? (100 * (1 - total.sharedTokens / total.baselineTokens)).toFixed(1) + '%' : undefined
  const bars: [string, number | undefined][] = model ? [
    ['Control', total.baselineTokens], ['Shared', total.sharedTokens],
  ] : [
    ['Same agent', total.hits - total.crossAgent], ['Cross-agent', total.crossAgent], ['Missed', repeat.count - total.hits],
  ]
  const maximum = Math.max(...bars.map(([, value]) => value ?? 0), 1)
  const avgControl = rows.reduce((acc, row) => acc + (row.draftMs ?? 0), 0) / all.count
  return <section className="run-replay" aria-label={bundled ? 'Recorded evaluation replay' : 'Imported evaluation replay'}>
    <header className="rr-header row between">
      <span>{bundled ? 'Recorded' : 'Imported'} · {model ? 'Model' : 'Guide'} · {report.meko ? 'Meko' : 'Local memory'}</span>
      <div className="row">
        <button className="text-button" onClick={() => download(report)}><Download size={15}/>CSV</button>
        <button className="icon" onClick={clear} aria-label="Clear report" title="Clear report"><X size={16}/></button>
      </div>
    </header>
    <div className="rr-metrics">
      <div><span>Verified reuse</span><strong>{total.hits}<small> / {repeat.count}</small></strong></div>
      <div><span>Cross-agent</span><strong>{total.crossAgent}</strong></div>
      <div><span>{model ? 'Tokens saved' : 'Fixes saved'}</span><strong>{model ? saved ?? '—' : total.writes}</strong></div>
      <div><span>Shared checks</span><strong>{total.sharedPass}<small> / {total.tickets}</small></strong></div>
    </div>
    <div className="rr-comparison">
      <section>
        <h3>{model ? 'Model tokens' : 'Repeat tickets'}</h3>
        {bars.map(([label, value]) => <div className="rr-bar" key={label}>
          <div className="row between">{label}<b>{number(value)}</b></div>
          <div><i style={{ width: 100 * (value ?? 0) / maximum + '%' }}/></div>
        </div>)}
        {model && <div className="rr-deltas">
          <div className="row between">Calls <b>{total.actualCalls} → {all.calls}</b></div>
          <div className="row between">Avg. time <b>{time(avgControl)} → {time(all.avgMs)}</b></div>
          <div className="row between">Checks passed <b>{total.baselinePass} → {total.sharedPass}</b></div>
        </div>}
      </section>
      <section>
        <h3>First vs. repeat</h3>
        <table className="rr-table">
          <thead><tr><th>Per ticket</th><th>First ({first.count})</th><th>Repeat ({repeat.count})</th></tr></thead>
          <tbody>
            {model && <tr><th>Model tokens</th><td>{number(first.avgTokens)}</td><td>{number(repeat.avgTokens)}</td></tr>}
            <tr><th>Service calls</th><td>{number(first.avgOps)}</td><td>{number(repeat.avgOps)}</td></tr>
            <tr><th>Avg. time</th><td>{time(first.avgMs)}</td><td>{time(repeat.avgMs)}</td></tr>
            <tr><th>P90 time</th><td>{time(first.p90Ms)}</td><td>{time(repeat.p90Ms)}</td></tr>
          </tbody>
        </table>
      </section>
    </div>
    <Tickets report={report}/>
    <details className="insight-method"><summary>Method and usage</summary>
      <p>Self-reported · {report.recordedAt ? report.recordedAt.slice(0, 10) + ' UTC · ' : ''}
        {report.method ?? 'Scoring version unrecorded'}. English rule checks can miss valid paraphrases.</p>
      <p>{total.searches} searches and {total.writes} writes.
        {model ? ' The run made ' + total.actualCalls + ' model calls including ' + total.avoidedCalls + ' control-only drafts. Shared totals exclude those drafts.' : ' This run used the guide without model calls.'}
        {withGuideCheck.length > 0 && ' ' + withGuideCheck.filter(row => row.matchedGuide).length + ' of ' + withGuideCheck.length + ' drafts repeated the guide verbatim.'}</p>
      <p>Control time covers generation. Shared time includes search, any generation and writes. The phase table compares different tickets in the shared workflow. P90 is the 90th percentile of individual ticket times. Review time is excluded.</p>
      <p>Only the original reviewed procedure was published. The replay omits prompts and replies. A dash means unavailable.</p>
    </details>
  </section>
}
