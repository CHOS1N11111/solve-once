import { useEffect, useState } from 'react'
import { ArrowRight, Check, CircleAlert, CircleCheck, History, Search, ShieldCheck } from 'lucide-react'
import { localStore } from './benchmark.ts'
import { createHandoff, guide, original, repeat, revision, type HandoffView, type HandoffAction } from './handoff.ts'
import { Bot, Handoff } from './ui.tsx'

type Session = { mode: 'local' | 'meko'; view: HandoffView }

async function request(action?: HandoffAction): Promise<Session> {
  const response = await fetch('/api/handoff', action ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
  } : { cache: 'no-store' })
  if (!response.ok) throw new Error()
  return response.json()
}

function timing(ms: number | undefined) {
  return ms === undefined ? '—' : (ms < 0.1 ? '<0.1' : ms.toFixed(1)) + ' ms'
}

export function HandoffPage({ server = false }: { server?: boolean }) {
  const [demo] = useState(() => createHandoff(async () => localStore(), crypto.randomUUID()))
  const [session, setSession] = useState<Session | undefined>(() => server ? undefined : { mode: 'local', view: demo.view() })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [revised, setRevised] = useState(true)

  useEffect(() => {
    if (server) request().then(setSession).catch(() => setError(true))
    return () => { void demo.close() }
  }, [demo, server])

  async function step(action: HandoffAction) {
    setBusy(true)
    try {
      setSession(server ? await request(action) : { mode: 'local', view: await demo.act(action) })
    } catch { setError(true) }
    finally { setBusy(false) }
  }

  const view = session?.view
  const stage = view?.stage
  const afterApproval = stage === 'saved' || stage === 'hit' || stage === 'miss'
  const ticket = afterApproval ? repeat : original

  return <main className="page"><div className="page-inner pilot">
    <div className="page-intro">
      <div className="row between handoff-intro">
        <h1>Agent handoff</h1>
        {!server && <a className="secondary" href="#handoff/lookup"><Search size={15}/>Search published fixes</a>}
      </div>
      <p>Approve a fix with Theo. Then check whether Iris can find it for a different customer.</p>
    </div>
    {error || stage === 'failed' ? <div className="caution row" role="alert"><CircleAlert size={18}/>
      Session stopped. Reload to inspect its last state before taking another action.</div> :
    !view ? <p>Checking session…</p> :
    <div className="pilot-grid">
      <section className="pilot-case">
        <div className="row between">
          <span className="row"><Bot name={ticket.agent} size={31}/><b>{ticket.agent} · #{ticket.id}</b></span>
          <span className="status muted">{afterApproval ? 'Repeat issue' : 'First issue'}</span>
        </div>
        <h2>{ticket.subject}</h2><p>{ticket.message}</p>
        {stage === 'ready' && <>
          <p className="fine">Only fixes approved in this run can be reused. Start by checking the available context for Theo’s ticket.</p>
          <button disabled={busy} className="primary" onClick={() => step('search')}><Search size={16}/>Search as Theo</button>
        </>}
        {stage === 'review' && <>
          <h3>Review the fix</h3>
          <p className="fine">Search returned {view.candidates} candidate records. No fix has been approved in this run.</p>
          {[guide.fix, revision].map((fix, index) => <label key={fix} className="choice">
            <input type="radio" name="fix" checked={revised === Boolean(index)} onChange={() => setRevised(Boolean(index))}/>
            <span><b>{index ? 'Specialist revision' : 'Help center draft'}</b>{fix}</span>
          </label>)}
          <button disabled={busy} className="primary" onClick={() => step(revised ? 'approve-revision' : 'approve-guide')}>
            <Check size={16}/>Approve &amp; save</button>
        </>}
        {stage === 'saved' && <>
          <p className="fine">Theo saved the approved fix for #1024. Iris must retrieve that exact record before using it.</p>
          <button disabled={busy} className="primary" onClick={() => step('recall')}><Search size={16}/>Search as Iris</button>
        </>}
        {stage === 'hit' && <>
          <h3 className="row"><CircleCheck size={18}/>Verified reuse from #1024</h3>
          <p className="answer">{view.fix}</p>
          <p className="fine">The returned record matches the original source ticket, approved text and session ID.</p>
        </>}
        {stage === 'miss' && <p className="caution">No verified record returned. Route this ticket to a reviewer. No fix was reused.</p>}
        {busy && <p role="status" className="fine">Waiting for the context store…</p>}
      </section>
      <aside className="pilot-receipt">
        <div className="source-box">
          <div className="row between source-title"><b>Context store</b>
            <span className="status good">{session?.mode === 'meko' ? 'Meko · live' : 'Local simulation'}</span></div>
          <Handoff from={original.agent} to={repeat.agent}/>
          <div className="pilot-meter">
            <b className="row"><History size={15}/>Session activity</b>
            <div className="row between"><span>Theo’s search</span>{timing(view.searchMs)}</div>
            <div className="row between"><span>Approved write</span>{timing(view.saveMs)}</div>
            <div className="row between"><span>Iris’s search</span>{timing(view.recallMs)}</div>
            <small>{view.searches} / 2 searches · {view.writes} / 1 write</small>
          </div>
        </div>
        <p className="fine"><ShieldCheck size={15}/>{session?.mode === 'meko'
          ? 'This session sends two synthetic queries and one approved record to Meko. Actions run only when clicked.'
          : 'This isolated rehearsal uses synthetic data. It leaves your inbox and shared memory unchanged.'}</p>
        {!server && stage === 'hit' && <a href="#insights" className="text-button">Compare all 36 tickets<ArrowRight size={15}/></a>}
      </aside>
    </div>}
  </div></main>
}
