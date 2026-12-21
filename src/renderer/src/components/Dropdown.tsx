// A select in the app's own style (the native one opens a plain Windows list).
// Button shows the current choice; the list opens above or below, whichever has room.
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

export interface Choice { value: string; label: string; hint?: string; style?: React.CSSProperties }

export default function Dropdown({ value, choices, onChange, title, className = '' }: {
  value: string; choices: Choice[]; onChange: (v: string) => void; title?: string; className?: string
}) {
  const [open, setOpen] = useState(false)
  const [hi, setHiState] = useState(0) // highlighted row while open
  const hiRef = useRef(0) // the same, readable at once by fast key presses
  const setHi = (i: number) => { hiRef.current = i; setHiState(i) }
  const [up, setUp] = useState(false)
  const [end, setEnd] = useState(false) // line the list up with the right edge when there's no room on the right
  const openRef = useRef(false)
  openRef.current = open
  const root = useRef<HTMLDivElement>(null)
  const cur = choices.find((c) => c.value === value) ?? choices[0]

  useEffect(() => {
    if (!open) return
    setHi(Math.max(0, choices.findIndex((c) => c.value === value)))
    const r = root.current!.getBoundingClientRect()
    setUp(window.innerHeight - r.bottom < choices.length * 44 + 16 && r.top > window.innerHeight - r.bottom)
    const box = (root.current!.closest('aside, .ai-panel') ?? document.body).getBoundingClientRect()
    setEnd(r.left + 280 > Math.min(window.innerWidth, box.right) - 8)
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const pick = (v: string) => { openRef.current = false; setOpen(false); if (v !== value) onChange(v) }
  const key = (e: React.KeyboardEvent) => {
    if (!openRef.current && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault(); openRef.current = true; setOpen(true); setHi(Math.max(0, choices.findIndex((c) => c.value === value))); return
    }
    if (!openRef.current) return
    if (e.key === 'Escape') { e.preventDefault(); openRef.current = false; setOpen(false) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hiRef.current + 1) % choices.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hiRef.current - 1 + choices.length) % choices.length) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(choices[hiRef.current].value) }
  }

  return (
    <div ref={root} className={'dd ' + className + (open ? ' open' : '')}>
      <button type="button" className="dd-btn" title={title} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} onKeyDown={key}>
        <span className="dd-label" style={cur?.style}>{cur?.label}</span>
        <Icon name="chevron" size={13} />
      </button>
      {open && (
        <div className={'dd-list' + (up ? ' up' : '') + (end ? ' end' : '')} role="listbox">
          {choices.map((c, i) => (
            <div key={c.value} role="option" aria-selected={c.value === value} className={'dd-opt' + (i === hi ? ' hi' : '') + (c.value === value ? ' on' : '')}
              onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(c.value) }}>
              <span className="dd-text"><b style={c.style}>{c.label}</b>{c.hint && <small>{c.hint}</small>}</span>
              {c.value === value && <Icon name="check" size={14} />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
