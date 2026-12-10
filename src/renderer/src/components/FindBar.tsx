import { useEffect, useRef, useState } from 'react'
import { call, on } from '../api'
import { Icon } from './Icon'

export default function FindBar({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState({ active: 0, total: 0 })
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  useEffect(() => on('find-result', setRes), [])

  return (
    <div className="findbar">
      <Icon name="search" size={14} />
      <input
        ref={ref}
        value={q}
        placeholder="Find in page"
        onChange={(e) => { setQ(e.target.value); call('find', e.target.value) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') call('find', q, !e.shiftKey, true)
          if (e.key === 'Escape') onClose()
        }}
      />
      <span className="mono muted">{q ? `${res.active}/${res.total}` : ''}</span>
      <button className="icon-btn" onClick={() => call('find', q, false, true)} title="Previous (Shift+Enter)"><Icon name="back" /></button>
      <button className="icon-btn" onClick={() => call('find', q, true, true)} title="Next (Enter)"><Icon name="forward" /></button>
      <button className="icon-btn" onClick={onClose} title="Close (Esc)"><Icon name="x" /></button>
    </div>
  )
}
