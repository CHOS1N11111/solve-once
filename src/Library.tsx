import { useState } from 'react'
import { Archive, ArrowUpRight, Search } from 'lucide-react'
import type { Actions } from './main.tsx'
import { articles } from './data.ts'
import { archiveMemory, reuseCount, type Memory } from './workspace.ts'
import { Bot, Dialog } from './ui.tsx'

export function Library({ state, update, openTicket }: Actions) {
  const [retired, setRetired] = useState(false)
  const [query, setQuery] = useState('')
  const [retiring, setRetiring] = useState<Memory | null>(null)
  const activeCount = state.memories.filter(memory => !memory.archived).length
  const term = query.trim().toLowerCase()
  const shown = state.memories.filter(memory => {
    const article = articles.find(item => item.id === memory.articleId)
    return memory.archived === retired &&
      `${article?.title ?? ''} ${memory.fix} ${article?.category ?? ''} #${memory.sourceId}`.toLowerCase().includes(term)
  })
  const close = () => setRetiring(null)

  return <main className="page"><div className="page-inner">
    <div className="page-intro"><h1>Shared memory</h1>
      <p>Review approved fixes, trace their sources and retire guidance your agents should stop reusing.</p>
    </div>
    <div className="row between library-bar">
      <div className="tabs row" aria-label="Memory status">
        <button aria-pressed={!retired} onClick={() => setRetired(false)}>Active <span>{activeCount}</span></button>
        <button aria-pressed={retired} onClick={() => setRetired(true)}>Retired <span>{state.memories.length - activeCount}</span></button>
      </div>
      <div className="search"><Search size={17} aria-hidden="true"/>
        <input type="search" aria-label="Search shared memory" placeholder="Search memory…" value={query}
          onChange={event => setQuery(event.target.value)}/>
      </div>
    </div>
    <div className="memory-grid">{shown.map(memory => {
      const article = articles.find(item => item.id === memory.articleId)
      const uses = reuseCount(state, memory)
      return <article className="memory-card" key={memory.id}>
        <div className="row between">
          <span className="row"><Bot name={memory.agent} size={24}/>{memory.agent}</span>
          <span className={'status ' + (memory.archived ? 'muted' : 'good')}>{article?.category ?? 'Other'}</span>
        </div>
        <h2>{article?.title ?? 'Approved fix'}</h2>
        <p>{memory.fix}</p>
        <footer className="row between">
          <button className="text-button" onClick={() => openTicket(memory.sourceId)}>
            Source #{memory.sourceId}<ArrowUpRight size={14} aria-hidden="true"/>
          </button>
          <small>{uses} {uses === 1 ? 'reuse' : 'reuses'}</small>
          {!memory.archived && <button className="icon" aria-label={'Retire fix: ' + (article?.title ?? 'Approved fix')}
            title="Retire fix" onClick={() => setRetiring(memory)}><Archive size={17} aria-hidden="true"/></button>}
        </footer>
      </article>
    })}</div>
    {shown.length === 0 && <div className="empty" role="status">
      {term ? 'No fixes match your search.' : retired ? 'No retired fixes.' : 'No approved fixes yet.'}
    </div>}
    {retiring && <Dialog title="Retire this fix?" close={close}>
      <p>Retiring this fix blocks future reuse until a new fix is approved. Previously resolved tickets keep their history.</p>
      <div className="modal-actions"><button className="secondary" onClick={close}>Cancel</button>
        <button className="danger" onClick={() => {
          update(archiveMemory(state, retiring.id), 'Fix retired')
          close()
        }}>Retire fix</button></div>
    </Dialog>}
  </div></main>
}
