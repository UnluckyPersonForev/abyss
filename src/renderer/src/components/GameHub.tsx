// Game Hub (abyss://games): your installed games with a Play button, free-to-keep games, a wishlist
// with price alerts, deals and upcoming releases. No sponsored entries; every list says where it's from.
import { useEffect, useMemo, useRef, useState } from 'react'
import { call, type Deal, type FreeGame, type OwnedGame, type SoonGame, type WishItem } from '../api'
import { sfx } from '../sounds'
import { Icon } from './Icon'

const open = (url: string) => call('newTab', url)
const STORE_LABEL = { steam: 'Steam', epic: 'Epic', gog: 'GOG' }
const DEAL_STORES = [
  { id: '1,7,25', label: 'All' },
  { id: '1', label: 'Steam' },
  { id: '7', label: 'GOG' },
  { id: '25', label: 'Epic' }
]

function timeLeft(iso?: string): string {
  if (!iso) return ''
  const ms = new Date(iso).getTime() - Date.now()
  if (!isFinite(ms)) return ''
  if (ms <= 0) return 'ended'
  const h = Math.floor(ms / 3600_000)
  return h >= 48 ? `${Math.floor(h / 24)} days left` : h >= 1 ? `${h} h left` : `${Math.max(1, Math.round(ms / 60_000))} min left`
}
const startsIn = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '')
const ago = (t?: number) => {
  if (!t) return 'Not played yet'
  const d = Math.floor((Date.now() - t) / 86400_000)
  return d < 1 ? 'Played today' : d < 2 ? 'Played yesterday' : d < 60 ? `Played ${d} days ago` : `Played ${new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`
}
const money = (n?: number) => (n == null ? '—' : n === 0 ? 'Free' : '$' + n.toFixed(2))

/** Load a list; keep the old one on screen while refreshing, and say so if it fails. */
function useList<T>(load: (force: boolean) => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const run = (force = false) => {
    setBusy(true)
    load(force).then((d) => { setData(d); setErr('') }, (e) => setErr(String(e?.message ?? e).replace(/^Error invoking remote method 'abyss': (Error: )?/, ''))).finally(() => setBusy(false))
  }
  useEffect(() => run(), deps)
  return { data, err, busy, reload: run }
}

// store portrait → store header → Steam's local image cache → the name on a gradient
function Cover({ g }: { g: OwnedGame }) {
  const [src, setSrc] = useState<string | undefined>(g.art ?? g.header)
  const [step, setStep] = useState(g.art ? 0 : 1)
  const next = async () => {
    if (step === 0 && g.header) { setStep(1); setSrc(g.header); return }
    if (step <= 1) {
      setStep(2)
      const local = await call<string | null>('gamesArt', g.id).catch(() => null)
      if (local) { setSrc(local); return }
    }
    setStep(3)
  }
  useEffect(() => { if (!src) next() }, [])
  return step === 3 || !src ? (
    <div className="gh-cover-text"><span>{g.name}</span></div>
  ) : (
    <img src={src} alt="" loading="lazy" onError={next} className={step === 1 ? 'wide' : ''} />
  )
}

function Library() {
  const lib = useList((f) => call<OwnedGame[]>('gamesLibrary', f))
  const [q, setQ] = useState('')
  const [all, setAll] = useState(false)
  const games = (lib.data ?? []).filter((g) => g.name.toLowerCase().includes(q.toLowerCase()))
  const shown = all || q ? games : games.slice(0, 12)
  const play = (g: OwnedGame) => { sfx.on(); call('gamesPlay', g.id) }
  return (
    <section className="gh-sec">
      <header>
        <h2><Icon name="game" /> Your games {lib.data && <span className="gh-count">{lib.data.length}</span>}</h2>
        <input className="gh-search" placeholder="Find a game…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="icon-btn" title="Scan again" onClick={() => lib.reload(true)}><Icon name="reload" size={15} /></button>
      </header>
      {lib.data && !lib.data.length && <p className="muted">No Steam, Epic or GOG games found on this PC.</p>}
      <div className="gh-lib">
        {shown.map((g) => (
          <div key={g.id} className="gh-game" onDoubleClick={() => play(g)} onContextMenu={(e) => { e.preventDefault(); call('gamesHide', g.id).then(() => lib.reload(true)) }} title={`${g.name}\nDouble-click to play · right-click to hide from the hub`}>
            <Cover g={g} />
            <div className="gh-game-info">
              <b>{g.name}</b>
              <span>{STORE_LABEL[g.store]}{g.sizeGB ? ` · ${g.sizeGB} GB` : ''}</span>
              <span>{ago(g.lastPlayed)}</span>
            </div>
            <button className="gh-play" onClick={() => play(g)}><Icon name="play" size={14} /> Play</button>
          </div>
        ))}
      </div>
      {!q && games.length > 12 && <button className="btn small gh-more" onClick={() => setAll((a) => !a)}>{all ? 'Show fewer' : `Show all ${games.length}`}</button>}
    </section>
  )
}

function Free() {
  const free = useList((f) => call<{ items: FreeGame[]; errors: string[] }>('gamesFree', f))
  const items = free.data?.items ?? []
  const now = items.filter((g) => !g.upcoming)
  const next = items.filter((g) => g.upcoming)
  return (
    <section className="gh-sec">
      <header>
        <h2><Icon name="zap" /> Free to keep</h2>
        <span className="muted small">Epic weekly free games · PC giveaways via GamerPower</span>
        <button className="icon-btn" title="Refresh" onClick={() => free.reload(true)}><Icon name="reload" size={15} /></button>
      </header>
      {free.err && <p className="warn small">Couldn't load free games: {free.err}</p>}
      {free.data?.errors.map((e) => <p key={e} className="warn small">Couldn't reach {e}</p>)}
      {!free.data && !free.err && <p className="muted">Loading…</p>}
      <div className="gh-row">
        {[...now, ...next].map((g) => (
          <a key={g.store + g.title} className={'gh-free' + (g.upcoming ? ' soon' : '')} onClick={() => open(g.url)}>
            <div className="gh-img">{g.image ? <img src={g.image} alt="" loading="lazy" /> : null}<span className="gh-chip">{g.store}</span></div>
            <b>{g.title}</b>
            <span className="muted small">
              {g.upcoming ? `Free from ${startsIn(g.from)}` : g.until ? timeLeft(g.until) : 'Free now'}
              {g.worth ? ` · worth ${g.worth}` : ''}
            </span>
          </a>
        ))}
      </div>
    </section>
  )
}

function Wishlist() {
  const [wl, setWl] = useState<{ items: WishItem[]; alerts: boolean } | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ gameID: string; title: string; thumb: string; cheapest: number; steamAppID?: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const load = () => call<{ items: WishItem[]; alerts: boolean }>('wishList').then(setWl)
  useEffect(() => { load(); call('wishCheck').then(load, () => {}) }, [])
  useEffect(() => {
    clearTimeout(timer.current)
    if (q.trim().length < 2) { setHits([]); return }
    timer.current = setTimeout(() => call<typeof hits>('gamesSearch', q).then((h) => { setHits(h); setErr('') }, () => setErr("Search isn't answering right now.")), 350)
  }, [q])
  const add = async (h: (typeof hits)[number]) => {
    sfx.on(); setQ(''); setHits([]); setBusy(true)
    await call('wishAdd', h).catch(() => {})
    setBusy(false); load()
  }
  const target = (w: WishItem, v: string) => call('wishTarget', w.gameID, v === '' ? null : +v).then(load)
  return (
    <section className="gh-sec">
      <header>
        <h2><Icon name="star" /> Wishlist &amp; price alerts</h2>
        <label className="gh-alerts">
          <input type="checkbox" checked={!!wl?.alerts} onChange={(e) => call('wishAlerts', e.target.checked).then(load)} /> Desktop alert when a game here goes on sale
        </label>
      </header>
      <div className="gh-add">
        <input className="gh-search wide" placeholder="Add a game: type its name…" value={q} onChange={(e) => setQ(e.target.value)} />
        {hits.length > 0 && (
          <ul className="gh-hits">
            {hits.map((h) => (
              <li key={h.gameID} onClick={() => add(h)}>
                <img src={h.thumb} alt="" /><span>{h.title}</span><b>{money(h.cheapest)}</b><Icon name="plus" size={14} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {err && <p className="warn small">{err}</p>}
      {busy && <p className="muted small">Checking its price…</p>}
      {wl && !wl.items.length && <p className="muted">Nothing here yet. Add games you want; Abyss checks their prices every 6 hours while it's open and tells you when one goes on sale (or below the price you set).</p>}
      <ul className="gh-wish">
        {wl?.items.map((w) => {
          const deal = w.price != null && (w.target != null ? w.price <= w.target : (w.savings ?? 0) > 0)
          return (
            <li key={w.gameID} className={deal ? 'deal' : ''}>
              {w.thumb && <img src={w.thumb} alt="" />}
              <div className="gh-wish-main">
                <b>{w.title}</b>
                <span className="muted small">
                  {w.price != null ? <>Now <b className={deal ? 'gh-good' : ''}>{money(w.price)}</b>{w.savings ? ` (−${w.savings}%)` : ''} at {w.store}</> : 'Checking…'}
                  {w.lowest != null && ` · lowest ever ${money(w.lowest)}`}
                </span>
              </div>
              <label className="gh-target" title="Alert me at or below this price">
                Alert ≤ $<input type="number" min={0} step={1} defaultValue={w.target ?? ''} placeholder="any sale" onBlur={(e) => target(w, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
              </label>
              {w.url && <button className="btn small" onClick={() => open(w.url!)}>Store</button>}
              <button className="icon-btn" title="Remove" onClick={() => call('wishRemove', w.gameID).then(load)}><Icon name="x" size={14} /></button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Deals() {
  const [store, setStore] = useState('1,7,25')
  const deals = useList((f) => call<Deal[]>('gamesDeals', store, f), [store])
  const [wished, setWished] = useState<Set<string>>(new Set())
  useEffect(() => { call<{ items: WishItem[] }>('wishList').then((w) => setWished(new Set(w.items.map((i) => i.gameID)))) }, [])
  const wish = (d: Deal) => {
    sfx.on()
    call('wishAdd', { gameID: d.gameID, title: d.title, thumb: d.thumb, steamAppID: d.steamAppID })
    setWished((s) => new Set(s).add(d.gameID))
  }
  return (
    <section className="gh-sec">
      <header>
        <h2><Icon name="download" /> Deals</h2>
        <div className="gh-tabs">
          {DEAL_STORES.map((s) => <button key={s.id} className={'chip' + (store === s.id ? ' on' : '')} onClick={() => setStore(s.id)}>{s.label}</button>)}
        </div>
        <span className="muted small">via CheapShark</span>
        <button className="icon-btn" title="Refresh" onClick={() => deals.reload(true)}><Icon name="reload" size={15} /></button>
      </header>
      {deals.err && <p className="warn small">Couldn't load deals: {deals.err}</p>}
      {!deals.data && !deals.err && <p className="muted">Loading…</p>}
      <div className="gh-deals">
        {(deals.data ?? []).slice(0, 24).map((d) => (
          <div key={d.gameID} className="gh-deal">
            <div className="gh-img" onClick={() => open(d.url)}><img src={d.thumb} alt="" loading="lazy" /><span className="gh-chip off">−{d.savings}%</span></div>
            <b onClick={() => open(d.url)}>{d.title}</b>
            <div className="gh-price">
              <s>{money(d.normal)}</s> <b>{money(d.price)}</b>
              <span className="muted small">{d.store}{d.steamRating ? ` · ${d.steamRating}% positive` : d.metacritic ? ` · Metacritic ${d.metacritic}` : ''}</span>
              <button className={'icon-btn' + (wished.has(d.gameID) ? ' on' : '')} title={wished.has(d.gameID) ? 'On your wishlist' : 'Add to wishlist'} onClick={() => !wished.has(d.gameID) && wish(d)}>
                <Icon name={wished.has(d.gameID) ? 'star-on' : 'star'} size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function ComingSoon() {
  const soon = useList((f) => call<SoonGame[]>('gamesSoon', f))
  const title = <h2><Icon name="history" /> Most wished-for upcoming games</h2>
  if (soon.err) return <section className="gh-sec"><header>{title}</header><p className="warn small">Couldn't load: {soon.err}</p></section>
  return (
    <section className="gh-sec">
      <header>{title}<span className="muted small">Steam's most-wishlisted games that aren't out yet</span></header>
      {!soon.data && <p className="muted">Loading…</p>}
      <div className="gh-row">
        {(soon.data ?? []).map((g) => (
          <a key={g.id} className="gh-free" onClick={() => open(g.url)}>
            <div className="gh-img"><img src={g.image} alt="" loading="lazy" /><span className="gh-chip">{g.date}</span></div>
            <b>{g.name}</b>
          </a>
        ))}
      </div>
    </section>
  )
}

export default function GameHub() {
  const scroller = useRef<HTMLDivElement>(null)
  const today = useMemo(() => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }), [])
  return (
    <div className="gamehub" ref={scroller}>
      <div className="gh-hero">
        <div>
          <h1>Game Hub</h1>
          <p className="muted">{today} · no ads, no sponsored games — just your library, free games and real deals.</p>
        </div>
      </div>
      <Library />
      <Free />
      <Wishlist />
      <Deals />
      <ComingSoon />
    </div>
  )
}
