import { useEffect, useState } from 'react'
import { call, type Settings } from '../api'
import { THEMES } from '../themes'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import { Toggle } from './ControlPanel'

export interface UpdateState { state: 'dev' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'; current: string; version?: string; notes?: string; percent?: number; error?: string }

function Updates({ u }: { u: UpdateState | null }) {
  if (!u) return null
  const line = {
    dev: 'Running from source (dev build). Updates work in the installed app.',
    idle: 'Abyss checks for updates by itself.',
    checking: 'Checking GitHub for a new version…',
    none: `You have the latest version (${u.current}).`,
    available: `Version ${u.version} is available (you have ${u.current}).`,
    downloading: `Downloading ${u.version}… ${u.percent ?? 0}%`,
    ready: `Version ${u.version} is downloaded. Restart Abyss to finish.`,
    error: u.error ?? 'Update failed.'
  }[u.state]
  return (
    <div className="updates">
      <p className={u.state === 'error' ? 'error' : 'muted'}>{line}</p>
      {u.state === 'downloading' && <div className="dl-bar"><div style={{ width: (u.percent ?? 0) + '%' }} /></div>}
      {u.notes && (u.state === 'available' || u.state === 'ready') && <p className="upd-notes">{u.notes}</p>}
      {(u.state === 'idle' || u.state === 'none' || u.state === 'error') && <button className="btn" onClick={() => call('updCheck')}>Check for updates</button>}
      {u.state === 'available' && <button className="btn primary" onClick={() => call('updDownload')}>Update</button>}
      {u.state === 'ready' && <button className="btn primary" onClick={() => call('updInstall')}>Restart & update</button>}
    </div>
  )
}

export default function SettingsPanel({ settings, update }: { settings: Settings; update: UpdateState | null }) {
  const [ver, setVer] = useState<{ app: string; chrome: string; electron: string } | null>(null)
  useEffect(() => { call<typeof ver>('version').then(setVer) }, [])

  return (
    <div className="settings">
      <h2><Icon name="gear" /> Settings</h2>
      <h3>Theme</h3>
      <div className="themes">
        {THEMES.map((t) => (
          <button key={t.id} className={'theme-card' + (settings.theme === t.id ? ' on' : '')} onClick={() => { sfx.click(); call('setSettings', { theme: t.id }) }}
            style={{ background: t.vars['--bg'], color: t.vars['--text'], borderColor: settings.theme === t.id ? t.vars['--accent'] : t.vars['--line'] }}>
            <span className="swatch" style={{ background: t.vars['--grad'] }} />
            <b style={{ fontFamily: t.vars['--font'] }}>{t.name}</b>
            <small style={{ color: t.vars['--muted'] }}>{t.tagline}</small>
          </button>
        ))}
      </div>

      <div className="ctl-row"><div><b>Interface sounds</b><p className="muted">Short synthesized clicks and blips.</p></div><Toggle on={settings.sounds} onChange={(v) => call('setSettings', { sounds: v })} /></div>
      <div className="ctl-row">
        <div><b>Tabs</b><p className="muted">Across the top like Chrome, or down the side.</p></div>
        <select value={settings.tabLayout} onChange={(e) => call('setSettings', { tabLayout: e.target.value })}>
          <option value="top">Top</option>
          <option value="side">Side</option>
        </select>
      </div>
      {settings.tabLayout === 'side' && <div className="ctl-row"><div><b>Compact sidebar</b><p className="muted">Icons only. Ctrl+Shift+B.</p></div><Toggle on={settings.sidebarCollapsed} onChange={(v) => call('setSettings', { sidebarCollapsed: v })} /></div>}
      <div className="ctl-row">
        <div><b>Search engine</b></div>
        <select value={settings.searchEngine} onChange={(e) => call('setSettings', { searchEngine: e.target.value })}>
          <option value="duckduckgo">DuckDuckGo</option>
          <option value="brave">Brave Search</option>
          <option value="google">Google</option>
          <option value="bing">Bing</option>
        </select>
      </div>

      <h3>Updates</h3>
      <Updates u={update} />

      <h3>Privacy</h3>
      <ul className="facts">
        <li>No telemetry. Abyss sends nothing about you anywhere.</li>
        <li>No sponsored tiles, no news feed, no crypto.</li>
        <li>Ad & tracker blocking is on by default.</li>
        <li>Each Space has its own cookies and logins.</li>
      </ul>

      <h3>Keyboard</h3>
      <ul className="keys">
        {[['Ctrl+K', 'Command bar'], ['Ctrl+Shift+A', 'Ask AI about this tab'], ['Ctrl+T / Ctrl+W', 'New / close tab'], ['Ctrl+Shift+T', 'Reopen closed tab'], ['Ctrl+L', 'Address bar'], ['Ctrl+Tab', 'Next tab'], ['Ctrl+1…9', 'Go to tab'], ['Ctrl+F', 'Find in page'], ['Ctrl+Shift+G', 'Abyss Control'], ['Ctrl+D', 'Bookmark'], ['Ctrl+H / Ctrl+J', 'History / Downloads'], ['F11 / F12', 'Fullscreen / DevTools']].map(([k, v]) => (
          <li key={k}><kbd>{k}</kbd><span>{v}</span></li>
        ))}
      </ul>
      {ver && <p className="muted small">Abyss {ver.app} · Chromium {ver.chrome} · Electron {ver.electron}</p>}
    </div>
  )
}
