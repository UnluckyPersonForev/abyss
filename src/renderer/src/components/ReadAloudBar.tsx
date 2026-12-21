import { useEffect, useState } from 'react'
import { subscribe, togglePause, stop, setRate, skip, type ReadState } from '../readAloud'
import { Icon } from './Icon'
import Dropdown from './Dropdown'

const RATES = [0.8, 1, 1.25, 1.5, 1.75, 2]

export default function ReadAloudBar() {
  const [s, setS] = useState<ReadState | null>(null)
  useEffect(() => subscribe(setS), [])
  if (!s?.active) return null
  return (
    <div className="permbar readbar">
      <Icon name="sound" />
      <span className="read-title">Reading aloud: <b>{s.title}</b></span>
      <div className="read-progress"><div style={{ width: Math.round(s.progress * 100) + '%' }} /></div>
      <button className="icon-btn" title="Back one sentence" onClick={() => skip(-1)}><Icon name="back" size={14} /></button>
      <button className="icon-btn" title={s.paused ? 'Resume' : 'Pause'} onClick={togglePause}><Icon name={s.paused ? 'play' : 'pause'} size={14} /></button>
      <button className="icon-btn" title="Forward one sentence" onClick={() => skip(1)}><Icon name="forward" size={14} /></button>
      <Dropdown className="inline" value={String(s.rate)} onChange={(v) => setRate(+v)} title="Speed"
        choices={RATES.map((r) => ({ value: String(r), label: r + '×' }))} />
      <button className="icon-btn" title="Stop" onClick={stop}><Icon name="x" size={14} /></button>
    </div>
  )
}
