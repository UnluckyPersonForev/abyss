import { useEffect, useRef, useState } from 'react'
import { call, hostOf, type Settings, type Stats } from '../api'
import { themeById, THEMES } from '../themes'
import { sfx } from '../sounds'
import Wallpaper from './Wallpaper'
import { Icon } from './Icon'

// Shown until the user's own history fills the grid.
const STARTERS = [
  { url: 'https://www.youtube.com/', title: 'YouTube' },
  { url: 'https://www.twitch.tv/', title: 'Twitch' },
  { url: 'https://discord.com/app', title: 'Discord' },
  { url: 'https://www.reddit.com/', title: 'Reddit' },
  { url: 'https://store.steampowered.com/', title: 'Steam' },
  { url: 'https://en.wikipedia.org/', title: 'Wikipedia' },
  { url: 'https://mail.google.com/', title: 'Gmail' },
  { url: 'https://github.com/', title: 'GitHub' }
]

const MAX_TILES = 12
type Tile = { url: string; title: string; custom?: boolean }

function normalizeUrl(raw: string): string | null {
  let u = raw.trim()
  if (!u) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u
  try {
    const p = new URL(u)
    return /^https?:$/.test(p.protocol) && p.hostname.includes('.') || p.hostname === 'localhost' ? p.href : null
  } catch {
    return null
  }
}

export default function NewTab({ settings, stats }: { settings: Settings; stats: Stats | null }) {
  const [editing, setEditing] = useState<{ index: number | null; from?: Tile } | null>(null) // index null = new
  const [sites, setSites] = useState<{ url: string; title: string }[]>([])
  const [marks, setMarks] = useState<{ url: string; title: string }[]>([])
  const [totals, setTotals] = useState({ blocked: 0 })
  const [q, setQ] = useState('')
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    call<typeof sites>('topSites').then(setSites)
    call<typeof marks>('bookmarks').then((b) => setMarks(b.slice(0, 8)))
    call<typeof totals>('totals').then(setTotals)
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  const theme = themeById(settings.theme)
  const engine = { duckduckgo: 'DuckDuckGo', google: 'Google', brave: 'Brave Search', bing: 'Bing' }[settings.searchEngine]
  const custom: Tile[] = settings.shortcuts.map((s) => ({ ...s, custom: true }))
  const seen = new Set<string>(custom.map((s) => hostOf(s.url)))
  const auto: Tile[] = [...marks, ...sites, ...STARTERS].filter((s) => {
    const h = hostOf(s.url)
    if (!h || seen.has(h) || settings.hiddenTiles.includes(h)) return false
    seen.add(h)
    return true
  })
  // Your own shortcuts first, then suggestions fill the row up to 8.
  const tiles: Tile[] = [...custom, ...auto.slice(0, Math.max(0, 8 - custom.length))].slice(0, MAX_TILES)
  const canAdd = custom.length < MAX_TILES
  const siteName = (s: Tile) => {
    if (s.custom && s.title) return s.title
    const starter = STARTERS.find((x) => hostOf(x.url) === hostOf(s.url))
    if (starter) return starter.title
    const h = hostOf(s.url).split('.')
    const core = h.length > 2 && h[h.length - 2].length <= 3 ? h[h.length - 3] : h[h.length - 2] || h[0]
    return core ? core[0].toUpperCase() + core.slice(1) : s.title
  }
  const remove = (t: Tile) => {
    sfx.close()
    if (t.custom) call('setSettings', { shortcuts: settings.shortcuts.filter((s) => s.url !== t.url) })
    else call('setSettings', { hiddenTiles: [...settings.hiddenTiles, hostOf(t.url)] })
  }
  const save = (title: string, url: string) => {
    const list = [...settings.shortcuts]
    const item = { url, title: title.trim() || siteName({ url, title: '' }) }
    if (editing?.index != null) list[editing.index] = item
    else list.push(item)
    const patch: Partial<Settings> = { shortcuts: list }
    // Editing a suggested tile turns it into your own; hide the suggestion so it doesn't show twice.
    if (editing?.from && !editing.from.custom) patch.hiddenTiles = [...settings.hiddenTiles, hostOf(editing.from.url)]
    call('setSettings', patch)
    sfx.on()
    setEditing(null)
  }

  return (
    <div className="newtab">
      <Wallpaper key={theme.id} kind={theme.wallpaper} vars={theme.vars} />
      <div className="nt-inner">
        <div className="nt-clock">
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          <span>{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        </div>
        <form className="nt-search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) call('navigate', q) }}>
          <Icon name="search" size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search with ${engine} or type an address`} />
        </form>

        {!settings.welcomed && <Welcome settings={settings} />}

        <div className="nt-dial">
          {tiles.map((s) => (
            <div key={s.url} className={'dial' + (s.custom ? ' custom' : '')} onClick={() => call('navigate', s.url)} title={s.url}>
              <div className="dial-tools">
                <button title="Edit shortcut" onClick={(e) => {
                  e.stopPropagation()
                  setEditing({ index: s.custom ? settings.shortcuts.findIndex((x) => x.url === s.url) : null, from: s })
                }}><Icon name="edit" size={12} /></button>
                <button title="Remove shortcut" onClick={(e) => { e.stopPropagation(); remove(s) }}><Icon name="x" size={12} /></button>
              </div>
              <img src={`https://icons.duckduckgo.com/ip3/${hostOf(s.url)}.ico`} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
              <span>{siteName(s)}</span>
            </div>
          ))}
          {canAdd && (
            <button className="dial add" title="Add a shortcut" onClick={() => { sfx.click(); setEditing({ index: null }) }}>
              <span className="add-plus"><Icon name="plus" size={22} /></span>
              <span>Add shortcut</span>
            </button>
          )}
        </div>
        {editing && (
          <ShortcutForm
            initial={editing.from ? { title: siteName(editing.from), url: editing.from.url } : undefined}
            isNew={editing.index == null && !editing.from}
            onSave={save}
            onCancel={() => setEditing(null)}
          />
        )}

        <div className="nt-stats">
          <div title="Ads, trackers and cookie pop-ups Shields stopped since you installed Abyss"><b>{totals.blocked.toLocaleString()}</b><span>ads & trackers blocked</span></div>
          <div title="Memory the browser uses right now"><b>{stats ? (stats.totalMemMB / 1024).toFixed(1) + ' GB' : '—'}</b><span>memory in use</span></div>
          <div title="Unused tabs put to sleep to free memory; they wake up when you click them"><b>{stats ? Math.round(stats.savedMB) + ' MB' : '—'}</b><span>freed by sleeping tabs</span></div>
        </div>
      </div>
    </div>
  )
}

function ShortcutForm({ initial, isNew, onSave, onCancel }: {
  initial?: { title: string; url: string }
  isNew: boolean
  onSave: (title: string, url: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [err, setErr] = useState('')
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { first.current?.focus() }, [])
  const submit = () => {
    const u = normalizeUrl(url)
    if (!u) return setErr('Enter a web address, like youtube.com')
    onSave(title, u)
  }
  return (
    <div className="sc-backdrop" onMouseDown={onCancel}>
      <form className="sc-form" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); submit() }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
        <h3>{isNew ? 'Add shortcut' : 'Edit shortcut'}</h3>
        <label className="field"><span>Name</span>
          <input ref={first} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Netflix" maxLength={40} />
        </label>
        <label className="field"><span>Address</span>
          <input value={url} onChange={(e) => { setUrl(e.target.value); setErr('') }} placeholder="netflix.com" />
        </label>
        {err && <p className="error">{err}</p>}
        <div className="sc-actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary">{isNew ? 'Add' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}

function Welcome({ settings }: { settings: Settings }) {
  return (
    <div className="welcome">
      <h2>Welcome to Abyss</h2>
      <ul>
        <li><Icon name="shield" /><span><b>Ads, trackers and cookie pop-ups are blocked.</b> The shield number in the address bar shows how many on each page.</span></li>
        <li><Icon name="gauge" /><span><b>CPU · RAM</b> at the top right opens Performance: limits and automatic Game mode.</span></li>
        <li><Icon name="vpn" /><span><b>VPN</b> hides your IP in this browser only. Add a Mullvad number or a WireGuard file once.</span></li>
        <li><Icon name="zap" /><span>Press <kbd>Ctrl</kbd> + <kbd>K</kbd> to find any action by typing. Everything is also in the <b>⋮</b> menu.</span></li>
      </ul>
      <div className="welcome-themes">
        <span>Pick a look:</span>
        {THEMES.map((t) => (
          <button key={t.id} className={settings.theme === t.id ? 'on' : ''} title={t.tagline} onClick={() => { sfx.click(); call('setSettings', { theme: t.id }) }}>
            <i style={{ background: t.vars['--grad'] }} />{t.name}
          </button>
        ))}
      </div>
      <div className="welcome-actions">
        <button className="btn primary" onClick={() => { sfx.on(); call('setSettings', { welcomed: true }) }}>Got it</button>
        <span className="muted small">Moving from Chrome? Settings → <b>Import</b> brings your bookmarks and history.</span>
      </div>
    </div>
  )
}
