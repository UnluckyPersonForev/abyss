// Side apps: a rail of app icons at the right edge, and the slot the open app's page is placed in.
import { useLayoutEffect, useRef } from 'react'
import { call, type DockState } from '../api'
import { SIDE_APPS } from '../../../shared/apps'
import { sfx } from '../sounds'
import { Icon } from './Icon'

const icon = (host: string) => `https://www.google.com/s2/favicons?domain=${host}&sz=64`

export function DockSlot({ dock }: { dock: DockState }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const push = () => { const r = el.getBoundingClientRect(); call('setDockBounds', { x: r.left, y: r.top, width: r.width, height: r.height }) }
    const ro = new ResizeObserver(push)
    ro.observe(el)
    window.addEventListener('resize', push)
    push()
    return () => { ro.disconnect(); window.removeEventListener('resize', push); call('setDockBounds', { x: 0, y: 0, width: 0, height: 0 }) }
  }, [dock.open, dock.wide])
  if (!dock.open) return null
  return <div ref={ref} className={'dock-slot' + (dock.wide ? ' wide' : '')}><span className="muted small">Loading…</span></div>
}

export default function AppRail({ dock }: { dock: DockState }) {
  return (
    <nav className="app-rail" aria-label="Side apps">
      <button className="rail-app rail-hub" title="Game Hub — your games, free games, deals" onClick={() => { sfx.click(); call('openGameHub') }}>
        <Icon name="game" size={19} />
      </button>
      <i className="rail-sep" />
      {SIDE_APPS.map((a) => (
        <button
          key={a.id}
          className={'rail-app' + (dock.open === a.id ? ' open' : '') + (dock.running.includes(a.id) ? ' running' : '')}
          title={a.name + (dock.running.includes(a.id) ? ' — right-click to reload or quit' : '')}
          onClick={() => { sfx.click(); call('dockToggle', a.id) }}
          onContextMenu={(e) => { e.preventDefault(); call('dockMenu', a.id) }}
        >
          <img src={icon(a.host)} alt="" />
          {dock.audible.includes(a.id) && <i className="rail-sound" />}
        </button>
      ))}
    </nav>
  )
}
