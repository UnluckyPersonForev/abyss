import { useEffect, useState } from 'react'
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

export default function NewTab({ settings, stats }: { settings: Settings; stats: Stats | null }) {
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
  const seen = new Set<string>()
  const tiles = [...marks, ...sites, ...STARTERS]
    .filter((s) => {
      const h = hostOf(s.url)
      if (!h || seen.has(h) || settings.hiddenTiles.includes(h)) return false
      seen.add(h)
      return true
    })
    .slice(0, 8)
  const siteName = (s: { url: string; title: string }) => {
    const starter = STARTERS.find((x) => hostOf(x.url) === hostOf(s.url))
    if (starter) return starter.title
    const h = hostOf(s.url).split('.')
    const core = h.length > 2 && h[h.length - 2].length <= 3 ? h[h.length - 3] : h[h.length - 2] || h[0]
    return core ? core[0].toUpperCase() + core.slice(1) : s.title
  }
  const hide = (url: string) => call('setSettings', { hiddenTiles: [...settings.hiddenTiles, hostOf(url)] })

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
            <div key={s.url} className="dial" onClick={() => call('navigate', s.url)} title={s.url}>
              <button className="dial-x" title="Remove this shortcut" onClick={(e) => { e.stopPropagation(); hide(s.url) }}><Icon name="x" size={12} /></button>
              <img src={`https://icons.duckduckgo.com/ip3/${hostOf(s.url)}.ico`} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
              <span>{siteName(s)}</span>
            </div>
          ))}
        </div>

        <div className="nt-stats">
          <div title="Ads, trackers and cookie pop-ups Shields stopped since you installed Abyss"><b>{totals.blocked.toLocaleString()}</b><span>ads & trackers blocked</span></div>
          <div title="Memory the browser uses right now"><b>{stats ? (stats.totalMemMB / 1024).toFixed(1) + ' GB' : '—'}</b><span>memory in use</span></div>
          <div title="Unused tabs put to sleep to free memory; they wake up when you click them"><b>{stats ? Math.round(stats.savedMB) + ' MB' : '—'}</b><span>freed by sleeping tabs</span></div>
        </div>
      </div>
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
