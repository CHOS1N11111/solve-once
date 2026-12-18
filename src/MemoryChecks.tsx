import { useId, useState } from 'react'
import { memoryChecks, type MemoryCheck } from './checks.ts'
import './checks.css'

const groups: MemoryCheck['group'][] = ['Validity', 'Conflicts', 'Languages', 'Routing']

export function MemoryChecks() {
  const heading = useId()
  const [checks, setChecks] = useState<MemoryCheck[] | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const passed = checks?.filter(check => check.passed).length ?? 0

  function run() {
    setError('')
    try {
      setChecks(memoryChecks())
      setAttempt(value => value + 1)
    } catch {
      setChecks(null)
      setError('The local checks could not complete. Try running them again.')
    }
  }

  return <section className="memory-checks" aria-labelledby={heading}>
    <div className="memory-checks-heading">
      <div><h2 id={heading}>Memory checks</h2>
        <p>Run isolated local checks for validity, conflicts, languages and routing. Your inbox and imported results stay unchanged.</p>
      </div>
      <button className="secondary memory-checks-run" onClick={run}>{checks ? 'Run checks again' : 'Run checks'}</button>
    </div>
    <div className="memory-checks-announcement" role="status" aria-live="polite">
      {checks && <p className={'memory-checks-total' + (passed !== checks.length ? ' memory-checks-total-failed' : '')}>
        <strong>{passed} / {checks.length} passed</strong>
        <span>{passed === checks.length ? 'All local checks passed.' : `${checks.length - passed} local checks need attention.`}</span>
      </p>}
    </div>
    {error && <p className="memory-checks-error" role="alert">{error}</p>}
    {checks ? <div className="memory-checks-groups">{groups.map(group => {
      const entries = checks.filter(check => check.group === group)
      const successes = entries.filter(check => check.passed).length
      const failed = successes !== entries.length
      return <details className={'memory-checks-group' + (failed ? ' memory-checks-group-failed' : '')}
        key={`${attempt}-${group}`} open={failed}>
        <summary><span className="memory-checks-group-name">{group}</span>
          <span className="memory-checks-group-count">{successes} / {entries.length} passed</span>
        </summary>
        <ul className="memory-checks-list">{entries.map(check => <li key={check.id}
          className={'memory-checks-item' + (!check.passed ? ' memory-checks-item-failed' : '')}>
          <div className="memory-checks-item-heading"><h3>{check.label}</h3>
            <span className="memory-checks-result">{check.passed ? 'Passed' : 'Failed'}</span>
          </div>
          <dl className="memory-checks-evidence"><div><dt>Expected</dt><dd>{check.expected}</dd></div>
            <div><dt>Actual</dt><dd>{check.actual}</dd></div></dl>
        </li>)}</ul>
      </details>
    })}</div> : !error && <p className="memory-checks-empty">Check memory rules against separate fixtures. Results appear here after you run the checks.</p>}
  </section>
}
