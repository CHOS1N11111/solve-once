import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X, Flag, Check, Layers3 } from 'lucide-react'
import type { Ticket } from './data.ts'

const colors = [
  ['#fce3d3', '#9a4d25'], ['#dbe9fc', '#315d9e'], ['#f9daea', '#9b4274'],
  ['#d9f1ea', '#126c5c'], ['#e8e1fa', '#6046ac'], ['#f9ebbd', '#875c14'],
]

export function Avatar({ ticket }: { ticket: Ticket }) {
  const [background, color] = colors[Math.abs(1048 - Number(ticket.id)) % colors.length]
  return <span aria-hidden="true" className="avatar" style={{ background, color }}>
    {ticket.name.split(' ').map(word => word[0]).slice(0, 2).join('')}
  </span>
}

export function Priority({ ticket, full = false }: { ticket: Ticket; full?: boolean }) {
  const label = ticket.priority + ' priority'
  return <span className={'priority ' + ticket.priority.toLowerCase()} title={label}>
    <Flag size={full ? 15 : 13} fill={ticket.priority === 'Low' ? 'none' : 'currentColor'} aria-hidden="true"/>
    <span className={full ? undefined : 'visually-hidden'}>{label}</span>
  </span>
}

export function age(minutes: number) {
  return minutes === 0 ? 'Now' : minutes < 60 ? minutes + 'm' : Math.floor(minutes / 60) + 'h'
}

export function duration(value: number) {
  if (value >= 1000) return (value / 1000).toFixed(2) + ' s'
  return (value === 0 ? '0' : value < 0.001 ? '<0.001' : value.toFixed(value < 1 ? 3 : 1)) + ' ms'
}

export function Bot({ name, size = 28 }: { name: Ticket['agent']; size?: number }) {
  const id = useId()
  const iris = name === 'Iris'
  return <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} className="bot">
    <defs>
      <linearGradient id={id} x1="0" x2=".75" y1="0" y2="1">
        <stop stopColor={iris ? '#a89bff' : '#66d6ca'}/>
        <stop offset="1" stopColor={iris ? '#5941d6' : '#128d89'}/>
      </linearGradient>
    </defs>
    <rect x="1" y="1" width="46" height="46" rx="15" fill={'url(#' + id + ')'} />
    <path stroke="white" strokeWidth="2.6" d="M24 10v7"/>
    <circle cx="24" cy="10.5" r="2.4" fill="white"/>
    <path d="M9 25c0-6 4-10 11-10h8c7 0 11 4 11 10v2c0 6-4 9-10 9H19c-6 0-10-3-10-9Z" fill="white"/>
    <rect x="13" y="19.2" width="22" height="12.6" rx="6.3" fill={iris ? '#4736a2' : '#16656c'}/>
    <path d={iris ? 'M20 24v3m8-3v3' : 'M18 26q2-4 4 0m4 0q2-4 4 0'} stroke="white" strokeWidth="2.3" strokeLinecap="round" fill="none"/>
  </svg>
}

export function Handoff({ from, to }: { from: Ticket['agent']; to: Ticket['agent'] }) {
  return <div className="handoff">
    <div><Bot name={from} size={42}/><b>{from}</b></div>
    <span className="dashes"/>
    <div className="receipt"><Layers3 size={21}/><Check size={12} strokeWidth={3.5}/></div>
    <span className="dashes end"/>
    <div><Bot name={to} size={42}/><b>{to}</b></div>
  </div>
}

export function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} aria-labelledby={titleId} onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="modal-body">
      <div className="row between"><h2 id={titleId}>{title}</h2>
        <button className="icon" aria-label="Close dialog" onClick={close}><X size={18}/></button>
      </div>
      {children}
    </div>
  </dialog>
}
