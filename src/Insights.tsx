import { RecoveryStudy } from './RecoveryStudy.tsx'
import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, Play, ChartColumn, ChevronDown, RotateCcw } from 'lucide-react'
import { tickets } from './data.ts'
import { benchmark, localStore, type Report, type Sample } from './benchmark.ts'
import { contextCounter } from './contextTokens.ts'
import { inboxStats, pairedSummary, parseReport, summarize } from './reports.ts'
import { MemoryChecks } from './MemoryChecks.tsx'
import { RunReplay } from './RunReplay.tsx'
import { parseRunReport, type RunReport } from './runReport.ts'
import type { Actions } from './main.tsx'

type SavedRun =
  | { kind: 'benchmark'; report: Report; imported: boolean; version: number }
  | { kind: 'session'; report: RunReport; version: number; bundled?: boolean }
let runVersion = 0

function loadRecording(): SavedRun | undefined {
  const recording = document.querySelector('script#recorded-run[type="application/json"]')?.textContent
  if (!recording) return
  try { return { kind: 'session', report: parseRunReport(recording), version: ++runVersion, bundled: true } }
  catch { return }
}

const recording = loadRecording()
let lastRun = recording

function time(ms: number) {
  return (ms === 0 ? '0' : ms < 0.001 ? '<0.001' : ms.toFixed(ms < 1 ? 3 : 1)) + ' ms'
}

function Results({ report, imported }: { report: Report; imported: boolean }) {
  const all = summarize(report.samples)
  const repeats = report.samples.filter(sample => sample.phase === 'repeat')
  const [scope, setScope] = useState<'repeat' | 'all' | 'phase'>(report.samples[0].baseline ? repeats.length ? 'repeat' : 'all' : 'phase')
  const paired = pairedSummary(scope === 'repeat' ? repeats : report.samples)
  const phase = scope === 'phase'
  const left = phase ? summarize(report.samples.filter(s => s.phase === 'first')) : paired.baseline
  const right = phase ? summarize(repeats) : paired.shared
  const difference = left.avgTokens ? 100 * (right.avgTokens - left.avgTokens) / left.avgTokens : undefined

  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    link.download = 'solve-once-' + report.mode + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return <>
    <div className="run-title row between"><span className="row"><span className="dot"/>
      {imported ? 'Imported · self-reported · ' : 'Browser run · '}{report.mode === 'meko' ? 'Meko' : 'Local simulation'}
    </span><button className="text-button" onClick={download}><Download size={15}/>Export JSON</button></div>
    <div className="summaries">
      <div><small>Expected answers</small><strong>{all.correct} / {all.count}</strong></div>
      <div><small>Verified reuses</small><strong>{all.reused} / {repeats.length}</strong></div>
      <div><small>Cross-agent reuses</small><strong>{all.crossAgent}</strong></div>
    </div>
    <section className="comparison">
      <div className="row between compare-heading"><h2>{phase ? 'First vs. repeat' : 'Same tickets, two workflows'}</h2>
        {paired.count > 0 && <div className="row scope" aria-label="Comparison">
          <button aria-pressed={scope === 'repeat'} disabled={!repeats.length} onClick={() => setScope('repeat')}>Repeats ({repeats.length})</button>
          <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All ({all.count})</button>
          <button aria-pressed={phase} onClick={() => setScope('phase')}>By phase</button>
        </div>}
      </div>
      {!phase && <div className="pair-results">
        <div><small>Context per ticket</small><b>{difference === undefined ? 'No baseline tokens' :
          difference === 0 ? 'No change' : Math.abs(difference).toFixed(1) + '% ' + (difference < 0 ? 'less' : 'more')}</b></div>
        <div><small>Expected answers</small><b>{left.correct}/{paired.count} → {right.correct}/{paired.count}</b></div>
        <div><small>Simulated reviews skipped</small><b>{paired.reviewsAvoided}</b></div>
      </div>}
      <div className="row between compare-legend"><b>Average per ticket</b>
        <div className="row legend"><span>{phase ? 'First (' + (all.count - repeats.length) + ')' : 'Guide only'}</span>
          <span>{phase ? 'Repeat (' + repeats.length + ')' : 'Shared memory'}</span></div>
      </div>
      {([
        ['Context tokens', 'avgTokens'], ['Workflow steps', 'avgSteps'], ['Processing time', 'avgMs'],
      ] as const).map(([label, field]) => <div className="bar-row" key={label}>
        <b>{label}</b>
        <div>{[left, right].map((group, index) => <div className="row" key={index}>
          <div className="bar-track"><div style={{ width: 100 * group[field] / (Math.max(left[field], right[field]) || 1) + '%' }}/></div>
          <span>{field === 'avgMs' ? time(group[field]) : group[field].toFixed(field === 'avgTokens' ? 2 : 1)}</span>
        </div>)}</div>
      </div>)}
      <p className="fine">{phase ? 'Both phases use shared memory. ' : 'Both workflows use the same tickets and guide. Only the shared workflow retrieves and saves verified fixes. '}
        Tokens count prepared context using o200k_base. Timing excludes token counting, scoring and reviewer wait. Browser times can round to zero.
        Action checks look for the intended issue, required steps and key limits. They can miss valid paraphrases. No model is called.</p>
    </section>
  </>
}

function Traces({ report }: { report: Report }) {
  const [selected, setSelected] = useState<Sample | null>(null)
  return <div className="run-list">
      <h2>Ticket traces</h2>
      {report.samples.map(sample => <div key={sample.ticketId}>
        <button className="run-item row" aria-expanded={sample === selected} onClick={() => setSelected(sample === selected ? null : sample)}>
          <span>#{sample.ticketId}</span>
          <b>{tickets.find(t => t.id === sample.ticketId)?.subject}</b>
          <span className={'status ' + (sample.sourceId ? 'good' : 'muted')}>
            {sample.sourceId ? 'Reused #' + sample.sourceId : sample.phase === 'first' ? 'First' : 'Miss'}
          </span><ChevronDown size={15}/>
        </button>
        {sample === selected && <div className="sample">
          {sample.baseline && <div className="trace-baseline">
            <b>Guide only · {sample.baseline.correct ? 'Expected answer' : 'Unexpected answer'}</b>
            <p>{sample.baseline.steps.join(' → ')}</p>
            <small>{sample.baseline.tokens} tokens · {sample.baseline.steps.length} steps · {time(sample.baseline.elapsedMs)}</small>
          </div>}
          <b>Shared memory · {sample.sourceAgent ? sample.sourceAgent + ' → ' : ''}{sample.agent} · {sample.correct ? 'Expected answer' : 'Unexpected answer'}</b>
          <p>{sample.steps.join(' → ')}</p>
          <small>{sample.tokens} tokens · {sample.steps.length} steps · {time(sample.elapsedMs)}</small>
        </div>}
      </div>)}
    </div>
}

export function Insights({ state }: Actions) {
  const stats = inboxStats(state)
  const [run, setRun] = useState(lastRun)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const operation = useRef(0)
  useEffect(() => () => { operation.current++ }, [])

  function clearRun() {
    operation.current++
    lastRun = undefined
    setRun(undefined)
    setError('')
    setBusy(false)
  }

  async function simulate() {
    const current = ++operation.current
    lastRun = undefined
    setRun(undefined)
    setError('')
    setBusy(true)
    const store = localStore()
    try {
      const { default: entries } = await import('virtual:fixture-tokens')
      const samples = await benchmark(store, [...tickets].reverse(), crypto.randomUUID(), contextCounter(entries))
      if (current !== operation.current) return
      lastRun = { kind: 'benchmark', report: { mode: 'local', samples }, imported: false, version: ++runVersion }
      setRun(lastRun)
    } catch {
      if (current === operation.current) setError('Could not load the local benchmark. Reload the page and try again.')
    } finally {
      await store.close()
      if (current === operation.current) setBusy(false)
    }
  }

  async function read(file: File) {
    const current = ++operation.current
    lastRun = undefined
    setRun(undefined)
    setError('')
    setBusy(true)
    try {
      if (file.size > 256 * 1024) throw new Error()
      const raw = await file.text()
      const value: unknown = JSON.parse(raw)
      const format = value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>).format : undefined
      const next: SavedRun = format === 'solve-once/run-v1'
        ? { kind: 'session', report: parseRunReport(raw), version: ++runVersion }
        : { kind: 'benchmark', report: parseReport(raw), imported: true, version: ++runVersion }
      if (current !== operation.current) return
      lastRun = next
      setRun(lastRun)
    } catch {
      if (current === operation.current) setError('Select a SolveOnce JSON report with 2 or 36 synthetic tickets. The limit is 128 KB for session reports and 256 KB for benchmarks.')
    } finally {
      if (current === operation.current) setBusy(false)
    }
  }

  return <main className="page"><div className="page-inner analytics">
    <div className="page-intro">
      <h1>Insights</h1>
      <p>Compare context size, processing time and answer quality with and without shared memory.</p>
    </div>
    <div className="row run-actions">
      <button className="primary" disabled={busy} onClick={simulate}>
        {run ? <RotateCcw size={16}/> : <Play size={16}/>}{busy ? 'Running…' : 'Run local benchmark'}</button>
      <button className="secondary" disabled={busy} onClick={() => upload.current?.click()}><FileUp size={16}/>Import report</button>
      {recording && run !== recording && <button className="secondary" disabled={busy} onClick={() => {
        lastRun = recording
        setRun(lastRun)
        setError('')
      }}><Play size={16}/>Recorded session</button>}
      <input hidden type="file" accept=".json" ref={upload} onChange={event => {
        const file = event.currentTarget.files?.[0]
        if (file) void read(file)
        event.currentTarget.value = ''
      }}/>
    </div>
    {error && <p className="caution" role="alert">{error}</p>}
    <RecoveryStudy/>
    {run ? run.kind === 'session'
      ? <RunReplay key={run.version} report={run.report} bundled={run.bundled} clear={clearRun}/>
      : <Results key={run.version} report={run.report} imported={run.imported}/> :
      <section className="empty-run">
        <ChartColumn size={32}/><h2>Replay 36 synthetic tickets</h2>
        <p>Compare guide-only answers with a shared memory that starts empty. Two agents handle 12 new issues and 24 repeats. Each reuse must match the approved source record.</p>
        <small>Your {Object.keys(state.resolved).length} reviewed inbox tickets stay unchanged.</small>
      </section>}
    <MemoryChecks/>
    <details className="inbox-stats">
      <summary className="row"><h2>Inbox reviews</h2><small>{stats.reviewed} reviewed locally</small><ChevronDown size={16}/></summary>
      <p className="fine">These counts come from the demo account’s actual approvals in this browser. They exclude sample history and benchmark runs.</p>
      {stats.reviewed ? <div className="pair-results">
        <div><small>Used unchanged</small><b>{stats.unchanged} / {stats.offered} suggested</b></div>
        <div><small>Edited before approval</small><b>{stats.edited}</b></div>
        <div><small>Cross-agent reuses</small><b>{stats.crossAgent}</b></div>
        <div><small>Cross-language reuses</small><b>{stats.crossLanguage}</b></div>
      </div> : <p className="fine">Approve a suggested fix in the <a href="#inbox">inbox</a> to see whether it was used unchanged, edited or translated.</p>}
    </details>
    {run?.kind === 'benchmark' && <Traces key={run.version} report={run.report}/>}
  </div></main>
}
