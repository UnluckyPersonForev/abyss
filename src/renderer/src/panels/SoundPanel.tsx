// Per-tab sound: volume boost up to 600 % and a 3-band EQ, applied live while you drag.
import { useEffect, useRef, useState } from 'react'
import { call, hostOf, isInternal, type AudioFx, type TabInfo } from '../api'
import { Icon } from '../components/Icon'

const PRESETS: { name: string; fx: Partial<AudioFx> }[] = [
  { name: 'Flat', fx: { bass: 0, mid: 0, treble: 0 } },
  { name: 'Bass boost', fx: { bass: 8, mid: 0, treble: 1 } },
  { name: 'Voice', fx: { bass: -4, mid: 5, treble: 3 } },
  { name: 'Treble', fx: { bass: 0, mid: 0, treble: 7 } }
]

export default function SoundPanel({ tab }: { tab: TabInfo | null }) {
  const [fx, setFx] = useState<AudioFx>(tab?.fx ?? { gain: 1, bass: 0, mid: 0, treble: 0 })
  const [res, setRes] = useState<{ on: number; blocked: number } | null>(null)
  const pending = useRef<Partial<AudioFx>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => { if (tab) setFx(tab.fx) }, [tab?.id])

  if (!tab || isInternal(tab.url)) return <div><h2><Icon name="sound" /> Sound</h2><p className="muted">Open a website to change its sound.</p></div>

  // live while dragging, at most ~20 updates a second
  const change = (p: Partial<AudioFx>) => {
    setFx((f) => ({ ...f, ...p }))
    pending.current = { ...pending.current, ...p }
    if (timer.current) return
    timer.current = setTimeout(async () => {
      timer.current = undefined
      const send = pending.current
      pending.current = {}
      setRes(await call('setFx', send))
    }, 50)
  }

  const band = (key: 'bass' | 'mid' | 'treble', label: string) => (
    <label className="eq-band">
      <span>{label}</span>
      <input type="range" min={-12} max={12} step={1} value={fx[key]} onChange={(e) => change({ [key]: +e.target.value })} />
      <b className="mono">{fx[key] > 0 ? '+' : ''}{fx[key]} dB</b>
    </label>
  )

  return (
    <div className="sound">
      <h2><Icon name="sound" /> Sound <span className="muted small">· {hostOf(tab.url)}</span></h2>

      <h3>Volume</h3>
      <div className="vol">
        <input type="range" min={0} max={600} step={10} value={Math.round(fx.gain * 100)} onChange={(e) => change({ gain: +e.target.value / 100 })} />
        <b className={'mono' + (fx.gain > 1 ? ' boost' : '')}>{Math.round(fx.gain * 100)}%</b>
      </div>
      <div className="chips">
        {[100, 200, 300, 600].map((p) => <button key={p} className={'btn small' + (Math.round(fx.gain * 100) === p ? ' on' : '')} onClick={() => change({ gain: p / 100 })}>{p}%</button>)}
      </div>

      <h3>Equalizer</h3>
      {band('bass', 'Bass')}
      {band('mid', 'Mid')}
      {band('treble', 'Treble')}
      <div className="chips">
        {PRESETS.map((p) => <button key={p.name} className="btn small" onClick={() => change(p.fx)}>{p.name}</button>)}
      </div>

      {res && res.on === 0 && res.blocked > 0 && (
        <p className="warn small">This site's player is protected, so its sound can't be changed here. The tab's own volume still works.</p>
      )}
      {res && res.on === 0 && res.blocked === 0 && (
        <p className="muted small">Settings apply as soon as something plays on this tab.</p>
      )}
      <p className="muted small">Applies to this tab only. A limiter stops loud boosts from crackling.</p>
      <button className="btn" onClick={() => change({ gain: 1, bass: 0, mid: 0, treble: 0 })}>Reset</button>
    </div>
  )
}
