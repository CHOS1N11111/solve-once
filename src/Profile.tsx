import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, BookOpen, CheckCheck, ChevronDown, CircleHelp, HardDrive, Layers3, Pencil, RotateCcw, Settings, ShieldCheck, UserRound, Workflow } from 'lucide-react'
import { tickets } from './data.ts'
import { memoryStatus, type Workspace } from './workspace.ts'
import { Dialog } from './ui.tsx'
import { initials, validatePreferences, type Preferences, type ProfileDetails } from './preferences.ts'

export function ProfileMenu({ profile, edit, settings, help, reset }: {
  profile: ProfileDetails; edit: () => void; settings: () => void; help: () => void; reset: () => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  function focusItem(last = false) {
    const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    items?.[last ? items.length - 1 : 0]?.focus()
  }
  useEffect(() => { if (open) focusItem() }, [open])
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus() }
    if (event.key === 'Tab') { setOpen(false); return }
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      const current = items.indexOf(document.activeElement as HTMLElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      items[next]?.focus()
    }
  }
  function run(action: () => void) { setOpen(false); trigger.current?.focus(); action() }
  return <div className="account-control" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false)
  }}>
    <button ref={trigger} className="profile row account-trigger" aria-label={`${profile.name}, demo account menu`}
      aria-haspopup="menu" aria-expanded={open} aria-controls="account-menu" onClick={() => setOpen(!open)}
      onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (open) focusItem(event.key === 'ArrowUp'); else setOpen(true) } }}>
      <span className="avatar">{initials(profile.name)}</span><ChevronDown size={14}/>
    </button>
    {open && <div id="account-menu" ref={menu} className="account-menu" role="menu" aria-label="Demo account" onKeyDown={keyboard}>
      <div className="account-identity"><span className="avatar">{initials(profile.name)}</span><div><strong>{profile.name}</strong><small>Demo reviewer · Orbit</small></div></div>
      <a href="#profile" role="menuitem" onClick={() => run(() => {})}><UserRound size={16}/>Profile<ArrowRight size={14}/></a>
      <button role="menuitem" onClick={() => run(edit)}><Pencil size={16}/>Edit profile</button>
      <button role="menuitem" onClick={() => run(settings)}><Settings size={16}/>Settings</button>
      <div className="account-menu-rule"/>
      <button role="menuitem" onClick={() => run(help)}><CircleHelp size={16}/>Demo guide</button>
      <button role="menuitem" onClick={() => run(reset)}><RotateCcw size={16}/>Reset demo</button>
      <p className="account-footnote">Fictional identity. Saved in this browser.</p>
    </div>}
  </div>
}

export function ProfilePage({ profile, state, edit, settings, openTicket }: {
  profile: ProfileDetails; state: Workspace; edit: () => void; settings: () => void; openTicket: (id: string) => void
}) {
  const reviewed = Object.entries(state.resolved).filter(([, review]) => review.reviewedBy === 'alex')
  const shared = state.memories.filter(memory => memory.reviewedBy === 'alex' && memoryStatus(memory) === 'active')
  const escalated = Object.keys(state.escalations)
  const handled = [...new Set([...reviewed.map(([id]) => id), ...escalated])]
  const allTickets = [...state.extra, ...tickets]
  return <main className="profile-page">
    <div className="profile-content">
      <div className="profile-page-heading row between"><div><span className="profile-eyebrow">DEMO ACCOUNT</span><h1>Profile</h1></div><span className="demo"><span className="dot"/>Sample workspace</span></div>
      <section className="profile-card">
        <div className="profile-cover"><span className="profile-cover-label"><ShieldCheck size={16}/>Human judgment, shared knowledge.</span><div className="profile-cover-orbit"/></div>
        <div className="profile-card-body">
          <div className="profile-person row between"><span className="avatar profile-avatar">{initials(profile.name)}</span><button className="secondary" onClick={edit}><Pencil size={15}/>Edit profile</button></div>
          <div className="profile-name row"><h2>{profile.name}</h2><span className="status muted">Demo identity</span></div>
          <p className="profile-role">Orbit support reviewer</p><p className="profile-bio">{profile.bio || 'A fictional reviewer in the Orbit demo.'}</p>
          <div className="profile-local row"><HardDrive size={15}/>Local to this browser<span>·</span>Fictional team &amp; tickets</div>
        </div>
      </section>
      <section className="profile-stats" aria-label="Demo account activity">
        <div><span className="profile-stat-icon"><CheckCheck size={20}/></span><strong>{reviewed.length}</strong><span>Ticket reviews</span><small>Approved in this demo</small></div>
        <div><span className="profile-stat-icon"><Layers3 size={20}/></span><strong>{shared.length}</strong><span>Active shared solutions</span><small>From this account's approvals</small></div>
        <div><span className="profile-stat-icon"><Workflow size={20}/></span><strong>{escalated.length}</strong><span>Escalated tickets</span><small>Sent for human review</small></div>
      </section>
      <div className="profile-bottom">
        <section className="profile-activity"><div className="row between"><div><h2>Reviewed and escalated tickets</h2><p>This demo account's activity in this browser.</p></div><BookOpen size={20}/></div>
          {handled.length ? <ul>{handled.map(id => { const ticket = allTickets.find(ticket => ticket.id === id); return <li key={id}><button onClick={() => openTicket(id)}><span className="profile-ticket-number">#{id}</span><span><strong>{ticket?.subject ?? 'Demo ticket'}</strong><small>{state.resolved[id] ? 'Reviewed' : 'Escalated for review'}</small></span><ArrowRight size={16}/></button></li> })}</ul>
            : <div className="profile-empty"><CheckCheck size={27}/><h3>No reviews yet</h3><p>Approved solutions and escalated tickets appear here.</p><a className="text-button" href="#inbox">Open inbox <ArrowRight size={15}/></a></div>}
        </section>
        <aside className="profile-aside"><span className="profile-stat-icon"><ShieldCheck size={22}/></span><h2>A fictional Orbit account</h2><p>This sample workspace excludes preloaded reviews from the demo account's totals.</p><p>Profile edits and review preferences stay in this browser. No account is created.</p><button className="secondary" onClick={settings}><Settings size={15}/>Review settings</button></aside>
      </div>
    </div>
  </main>
}

export function EditProfileDialog({ preferences, save, close }: { preferences: Preferences; save: (next: Preferences) => void; close: () => void }) {
  const [name, setName] = useState(preferences.profile.name)
  const [bio, setBio] = useState(preferences.profile.bio)
  return <Dialog title="Edit demo profile" close={close}>
    <p>Use fictional details. Your profile is stored only in this browser.</p>
    <form className="profile-form" onSubmit={event => { event.preventDefault(); if (name.trim()) save(validatePreferences({ ...preferences, profile: { name, bio } })) }}>
      <div className="profile-edit-preview row"><span className="avatar">{initials(name)}</span><span>Demo identity · Orbit support reviewer</span></div>
      <label>Display name<input autoFocus value={name} onChange={event => setName(event.target.value)} required maxLength={60} pattern=".*\S.*"/></label>
      <label>Bio<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={280} rows={3}/><small>{bio.length}/280 characters</small></label>
      <div className="modal-actions"><button className="secondary" type="button" onClick={close}>Cancel</button><button className="primary">Save profile</button></div>
    </form>
  </Dialog>
}

export function SettingsDialog({ preferences, save, close }: { preferences: Preferences; save: (next: Preferences) => void; close: () => void }) {
  const [lifetimeDays, setLifetimeDays] = useState(preferences.lifetimeDays)
  const [shareDefault, setShareDefault] = useState(preferences.shareDefault)
  return <Dialog title="Review settings" close={close}>
    <p>Set your defaults for this sample workspace. Changes apply to new reviews.</p>
    <form className="profile-form" onSubmit={event => { event.preventDefault(); save({ ...preferences, lifetimeDays, shareDefault }) }}>
      <fieldset className="profile-lifetime"><legend>Shared solution lifetime</legend><p>How long newly approved shared solutions remain eligible for reuse.</p><div className="row">{([7, 30, 90] as const).map(days => <label key={days}><input type="radio" name="lifetime" value={days} checked={lifetimeDays === days} onChange={() => setLifetimeDays(days)}/><span>{days} days</span></label>)}</div></fieldset>
      <label className="profile-sharing row"><input type="checkbox" checked={shareDefault} onChange={event => setShareDefault(event.target.checked)}/><span><strong>Share approved solutions by default</strong><small>You can change this on each review before approving.</small></span></label>
      <p className="local-note"><HardDrive size={17}/>Saved only in this browser. Existing solutions keep their current expiry.</p>
      <div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary">Save settings</button></div>
    </form>
  </Dialog>
}
