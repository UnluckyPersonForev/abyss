// Link peek: the dimmed page behind, and a header over the preview card (the card itself is a page
// view the main process places at the same spot — see peekRect in browser.ts).
import { useEffect } from 'react'
import { call, hostOf, type PeekInfo } from '../api'
import { Icon } from './Icon'

export default function PeekFrame({ peek, width }: { peek: PeekInfo; width: number }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') call('peekClose') }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const side = Math.round(Math.min(width * 0.07, 120))
  return (
    <div className="peek" onMouseDown={(e) => { if (e.target === e.currentTarget) call('peekClose') }}>
      {peek.shot && <img className="shot peek-shot" src={peek.shot} alt="" />}
      <div className="peek-head" style={{ left: side, right: side }}>
        <Icon name="eye" size={15} />
        <div className="peek-title">
          <b>{peek.title || hostOf(peek.url)}</b>
          <span className="muted small">{peek.loading ? 'Loading… ' : ''}{peek.url}</span>
        </div>
        <button className="btn small" onClick={() => call('peekOpen', 'split')} title="Show next to the page"><Icon name="columns" size={13} /> Side by side</button>
        <button className="btn small primary" onClick={() => call('peekOpen', 'tab')}><Icon name="popout" size={13} /> Open as tab</button>
        <button className="icon-btn" title="Close (Esc)" onClick={() => call('peekClose')}><Icon name="x" size={15} /></button>
      </div>
      <div className="peek-card" style={{ left: side, right: side }} />
    </div>
  )
}
