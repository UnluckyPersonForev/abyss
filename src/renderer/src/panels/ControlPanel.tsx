// Abyss Control — live CPU/RAM/network + the limiters (the GX Control equivalent, but limits
// that keep tab state: sleeping tabs wake up where they were).
import { useEffect, useRef, useState } from 'react'
import { call, type Settings, type Stats } from '../api'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import Dropdown from '../components/Dropdown'

const HIST = 60

type L = Settings['limits']
const PRESETS: { id: string; name: string; icon: string; desc: string; limits: Partial<L> }[] = [
  { id: 'off', name: 'No limits', icon: 'zap', desc: 'Everything runs at full speed.', limits: { ramOn: false, cpuOn: false, netOn: false, sleepAfterMin: 0 } },
  { id: 'balanced', name: 'Balanced', icon: 'gauge', desc: 'Unused tabs sleep after 30 min.', limits: { ramOn: false, cpuOn: false, netOn: false, sleepAfterMin: 30 } },
  { id: 'gaming', name: 'Gaming', icon: 'game', desc: 'Browser stays out of your game\u2019s way.', limits: { ramOn: true, ramMB: 2048, cpuOn: true, cpuPct: 20, netOn: false, sleepAfterMin: 10 } },
  { id: 'saver', name: 'Battery saver', icon: 'moon', desc: 'Least memory and CPU possible.', limits: { ramOn: true, ramMB: 1536, cpuOn: true, cpuPct: 15, netOn: false, sleepAfterMin: 5 } }
]
const matches = (l: L, p: Partial<L>) => (Object.keys(p) as (keyof L)[]).every((k) => l[k] === p[k])

export default function ControlPanel({ stats, settings }: { stats: Stats | null; settings: Settings }) {
  const L = settings.limits
  const [cpuH, setCpuH] = useState<number[]>([])
  const [ramH, setRamH] = useState<number[]>([])
  const [netH, setNetH] = useState<number[]>([])
  useEffect(() => {
    if (!stats) return
    setCpuH((h) => [...h, stats.totalCpu].slice(-HIST))
    setRamH((h) => [...h, stats.totalMemMB].slice(-HIST))
    setNetH((h) => [...h, stats.downKBs].slice(-HIST))
  }, [stats])

  const set = (patch: Partial<Settings['limits']>) => call('setSettings', { limits: patch })
  const tabs = (stats?.procs ?? []).filter((p) => p.tabId !== null).sort((a, b) => b.cpu - a.cpu || b.memMB - a.memMB)
  const fmtMB = (mb: number) => (mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB')
  const active = PRESETS.find((p) => matches(L, p.limits))
  const [advanced, setAdvanced] = useState(false)

  return (
    <div className="ctl">
      <h2><Icon name="gauge" /> Performance</h2>
      <p className="muted lead">Now: <b className="mono">{(stats?.totalCpu ?? 0).toFixed(0)}% CPU</b> and <b className="mono">{fmtMB(stats?.totalMemMB ?? 0)}</b> of memory. Pick how hard the browser should hold back.</p>
      <div className="presets">
        {PRESETS.map((p) => (
          <button key={p.id} className={'preset' + (active?.id === p.id ? ' on' : '')} onClick={() => { sfx.on(); set(p.limits) }}>
            <Icon name={p.icon} size={18} />
            <b>{p.name}</b>
            <small>{p.desc}</small>
          </button>
        ))}
      </div>
      {!active && <p className="muted small">Custom settings. See Fine-tune below.</p>}
      {stats?.game && L.gameMode && (
        <div className="game-banner"><Icon name="game" /> Game mode — <b>{stats.game}</b> is running. Background tabs are held back.</div>
      )}

      <button className="disclosure" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}>
        <Icon name={advanced ? 'back' : 'forward'} size={14} /> Fine-tune limits
      </button>
      {advanced && <>
      <Limiter
        icon="ram" title="RAM limiter" value={fmtMB(stats?.totalMemMB ?? 0)} history={ramH} max={Math.max(L.ramMB * 1.2, ...ramH)} cap={L.ramOn ? L.ramMB : undefined}
        on={L.ramOn} onToggle={(v) => set({ ramOn: v })}
        desc="Above the limit, the least-used background tabs go to sleep. They wake up with scroll and history intact."
      >
        <Slider min={512} max={16384} step={256} value={L.ramMB} fmt={fmtMB} onChange={(v) => set({ ramMB: v })} />
      </Limiter>

      <Limiter
        icon="cpu" title="CPU limiter" value={(stats?.totalCpu ?? 0).toFixed(1) + ' %'} history={cpuH} max={100} cap={L.cpuOn ? L.cpuPct : undefined}
        on={L.cpuOn} onToggle={(v) => set({ cpuOn: v })}
        desc="Background tabs run at low priority. If the browser stays above the cap, the hungriest background tab goes to sleep."
      >
        <Slider min={5} max={100} step={5} value={L.cpuPct} fmt={(v) => v + ' %'} onChange={(v) => set({ cpuPct: v })} />
      </Limiter>

      <Limiter
        icon="net" title="Network limiter" value={(stats?.downKBs ?? 0) >= 1024 ? ((stats!.downKBs / 1024).toFixed(1) + ' MB/s') : (stats?.downKBs ?? 0) + ' KB/s'} history={netH} max={Math.max(L.netOn ? L.netKBs : 0, ...netH, 100)} cap={L.netOn ? L.netKBs : undefined}
        on={L.netOn} onToggle={(v) => set({ netOn: v })}
        desc="Caps the browser's bandwidth so games and calls keep theirs."
      >
        <Slider min={128} max={51200} step={128} value={L.netKBs} fmt={(v) => (v >= 1024 ? (v / 1024).toFixed(1) + ' MB/s' : v + ' KB/s')} onChange={(v) => set({ netKBs: v })} />
      </Limiter>

      <div className="ctl-row">
        <div>
          <b><Icon name="moon" /> Sleep unused tabs after</b>
          <p className="muted">Pinned and playing tabs never sleep.</p>
        </div>
        <Dropdown className="inline" value={String(L.sleepAfterMin)} onChange={(v) => set({ sleepAfterMin: +v })}
          choices={[0, 5, 15, 30, 60, 120].map((m) => ({ value: String(m), label: m === 0 ? 'Never' : m < 60 ? m + ' min' : m / 60 + ' h' }))} />
      </div>
      <div className="ctl-row">
        <div>
          <b><Icon name="game" /> Automatic Game mode</b>
          <p className="muted">When a game from Steam, Epic, Riot, Xbox… is running: CPU cap 15 %, RAM cap 1.5 GB, tabs sleep after 5 min.</p>
        </div>
        <Toggle on={L.gameMode} onChange={(v) => set({ gameMode: v })} />
      </div>
      </>}
      {!advanced && (
        <div className="ctl-row">
          <div>
            <b><Icon name="game" /> Automatic Game mode</b>
            <p className="muted">Holds tabs back by itself while a game is running.</p>
          </div>
          <Toggle on={L.gameMode} onChange={(v) => set({ gameMode: v })} />
        </div>
      )}

      <div className="ctl-saved">
        <div><b>{stats?.sleptTabs ?? 0}</b><span>tabs slept</span></div>
        <div><b>{fmtMB(stats?.savedMB ?? 0)}</b><span>memory freed</span></div>
      </div>

      <h3>Tabs using the most</h3>
      <ul className="hot">
        {tabs.slice(0, 10).map((p) => (
          <li key={p.tabId}>
            <span className="hot-title">{p.title}</span>
            <span className="mono">{p.cpu.toFixed(1)}%</span>
            <span className="mono">{fmtMB(p.memMB)}</span>
            <button className="icon-btn" title="Sleep" onClick={() => p.tabId && call('sleepTab', p.tabId)}><Icon name="moon" size={14} /></button>
            <button className="icon-btn" title="Close" onClick={() => p.tabId && call('close', p.tabId)}><Icon name="x" size={14} /></button>
          </li>
        ))}
        {!tabs.length && <li className="muted">No awake tabs besides this one.</li>}
      </ul>
    </div>
  )
}

function Limiter(props: { icon: string; title: string; value: string; history: number[]; max: number; cap?: number; on: boolean; onToggle: (v: boolean) => void; desc: string; children: React.ReactNode }) {
  return (
    <section className={'limiter' + (props.on ? ' on' : '')}>
      <header>
        <Icon name={props.icon} />
        <b>{props.title}</b>
        <span className="lim-val mono">{props.value}</span>
        <Toggle on={props.on} onChange={props.onToggle} />
      </header>
      <Spark data={props.history} max={props.max} cap={props.cap} />
      {props.on && props.children}
      <p className="muted">{props.desc}</p>
    </section>
  )
}

function Spark({ data, max, cap }: { data: number[]; max: number; cap?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const w = (c.width = c.clientWidth * 2), h = (c.height = c.clientHeight * 2)
    const g = c.getContext('2d')!
    const st = getComputedStyle(document.documentElement)
    const A = st.getPropertyValue('--accent').trim(), B = st.getPropertyValue('--accent-2').trim(), bad = st.getPropertyValue('--bad').trim()
    g.clearRect(0, 0, w, h)
    if (data.length < 2) return
    const m = max || 1
    const pts = data.map((v, i) => [(i / (HIST - 1)) * w, h - (Math.min(v, m) / m) * (h - 4) - 2])
    const off = (HIST - data.length) / (HIST - 1) * w
    const grd = g.createLinearGradient(0, 0, w, 0)
    grd.addColorStop(0, A); grd.addColorStop(1, B)
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x + off, y) : g.moveTo(x + off, y)))
    g.strokeStyle = grd; g.lineWidth = 3; g.stroke()
    g.lineTo(w, h); g.lineTo(off, h); g.closePath()
    const fill = g.createLinearGradient(0, 0, 0, h)
    fill.addColorStop(0, A + '55'); fill.addColorStop(1, A + '00')
    g.fillStyle = fill; g.fill()
    if (cap !== undefined) {
      const y = h - (Math.min(cap, m) / m) * (h - 4) - 2
      g.setLineDash([8, 6]); g.strokeStyle = bad; g.lineWidth = 2
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke()
    }
  }, [data, max, cap])
  return <canvas ref={ref} className="spark" />
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={'toggle' + (on ? ' on' : '')} role="switch" aria-checked={on} onClick={() => { on ? sfx.off() : sfx.on(); onChange(!on) }}>
      <span />
    </button>
  )
}

function Slider({ min, max, step, value, fmt, onChange }: { min: number; max: number; step: number; value: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="slider">
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => setV(+e.target.value)} onPointerUp={() => onChange(v)} onKeyUp={() => onChange(v)} />
      <span className="mono">{fmt(v)}</span>
    </div>
  )
}
