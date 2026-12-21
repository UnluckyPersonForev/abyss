import { useEffect, useState } from 'react'
import { call, type BrowserState, type Settings } from '../api'
import { Avatar, GoogleG } from '../components/AccountMenu'
import { allThemes, isCustom, openThemeStudio } from '../themes'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import { Toggle } from './ControlPanel'
import Dropdown from '../components/Dropdown'

export interface UpdateState { state: 'dev' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'; current: string; version?: string; notes?: string; percent?: number; error?: string }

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
    installing: `Installing ${u.version}… Abyss will reopen by itself.`,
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

const COLORS = ['#22d3ee', '#e879f9', '#8b7cff', '#3ddc97', '#fbbf24', '#fb7185', '#60a5fa']

function Accounts({ state }: { state: BrowserState }) {
  const [edit, setEdit] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState('')
  const [cleared, setCleared] = useState<string | null>(null)
  return (
    <div className="accounts">
      <p className="muted">Each account is one Google account (or none) with its own logins, cookies and site data, like Chrome profiles. Tabs of different accounts can sit side by side.</p>
      <button className="g-btn big" onClick={() => call('addGoogleAccount')}><GoogleG size={18} /> Add Google account</button>
      {state.accounts.map((a) => (
        <div key={a.id} className="acct-row">
          <Avatar identity={a.id} state={state} size={28} />
          <div className="acct-main">
            {edit === a.id ? (
              <input className="mm-input" value={name} autoFocus onChange={(e) => setName(e.target.value)}
                onBlur={() => { if (name.trim()) call('updateAccount', a.id, { name: name.trim() }); setEdit(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEdit(null) }} />
            ) : (
              <button className="acct-name" title="Rename" onClick={() => { setEdit(a.id); setName(a.name) }}>{a.name}</button>
            )}
            {a.google ? (
              <span className="small muted acct-google"><GoogleG size={12} /> {a.google.email} · <button className="link small" onClick={() => call('googleSignOut', a.id)}>Sign out of Google</button></span>
            ) : (
              <button className="g-btn" onClick={() => call('googleSignIn', a.id)}><GoogleG size={14} /> Sign in with Google</button>
            )}
            <div className="acct-colors">
              {COLORS.map((c) => <button key={c} className={a.color === c ? 'on' : ''} style={{ background: c }} onClick={() => call('updateAccount', a.id, { color: c })} title="Colour" />)}
            </div>
          </div>
          <div className="acct-actions">
            <button className="link small" onClick={() => call('newTab', undefined, a.id)}>Open tab</button>
            <button className="link small" onClick={async () => { await call('clearAccountData', a.id); setCleared(a.id) }}>{cleared === a.id ? 'Cleared ✓' : 'Sign out of all sites'}</button>
            {state.accounts.length > 1 && <button className="link small danger" onClick={() => call('removeAccount', a.id)}>Delete</button>}
          </div>
        </div>
      ))}
      <div className="acct-add">
        <input className="mm-input" placeholder="New account name, e.g. Work" value={adding} onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && adding.trim()) { call('addAccount', adding.trim()); setAdding('') } }} />
        <button className="btn" disabled={!adding.trim()} onClick={() => { call('addAccount', adding.trim()); setAdding('') }}>Add account</button>
      </div>
      <p className="muted small">Incognito and Guest tabs: ＋ ▾ next to the tabs, or Ctrl+Shift+N. Nothing from them is saved.</p>
      <p className="muted small">Google only lets Chrome itself sync bookmarks and passwords, so those stay on this PC.</p>
    </div>
  )
}

interface Source { id: string; browser: string; profile: string; bookmarks: boolean; history: boolean }

function Import() {
  const [list, setList] = useState<Source[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, string>>({})
  useEffect(() => { call<Source[]>('importSources').then(setList) }, [])
  if (!list) return null
  if (!list.length) return <p className="muted">No Chrome, Edge, Brave, Opera or Vivaldi data found on this PC.</p>
  return (
    <div className="import">
      {list.map((s) => (
        <div key={s.id} className="imp-row">
          <div><b>{s.browser}</b> <span className="muted">· {s.profile}</span></div>
          {done[s.id] ? <span className="small ok">{done[s.id]}</span> : (
            <button className="btn" disabled={!!busy} onClick={async () => {
              setBusy(s.id)
              try {
                const r = await call<{ bookmarks: number; history: number; note?: string }>('importRun', s.id, { bookmarks: true, history: true })
                setDone((d) => ({ ...d, [s.id]: `✓ ${r.bookmarks} bookmarks, ${r.history} history entries` + (r.note ? '. ' + r.note : '') }))
              } catch (e: any) {
                setDone((d) => ({ ...d, [s.id]: String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
              }
              setBusy(null)
            }}>{busy === s.id ? 'Importing…' : 'Import'}</button>
          )}
        </div>
      ))}
      <p className="muted small">Imports bookmarks and history. Passwords: export them as a CSV from the other browser (Settings → Passwords → Export) — the Abyss password manager in the next update will read it.</p>
    </div>
  )
}

interface ExtInfo { id: string; name: string; version: string; icon?: string }

function Extensions() {
  const [list, setList] = useState<ExtInfo[] | null>(null)
  const load = () => call<ExtInfo[]>('extList').then(setList)
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t) }, [])
  return (
    <div className="exts">
      <p className="muted">Install from the Chrome Web Store with <b>Add to Chrome</b>. Most popular extensions work; some don't yet. Extensions are off in Incognito and Guest.</p>
      <button className="btn" onClick={() => call('openWebStore')}><Icon name="globe" size={14} /> Open Chrome Web Store</button>
      <ul className="pw-list">
        {(list ?? []).map((e) => (
          <li key={e.id}>
            {e.icon ? <img src={e.icon} alt="" /> : <Icon name="zap" />}
            <div className="pw-main"><b>{e.name}</b><span className="muted small">{e.version}</span></div>
            <button className="link small danger" onClick={() => call('extRemove', e.id).then(load)}>Remove</button>
          </li>
        ))}
        {list && !list.length && <li className="muted">No extensions yet.</li>}
      </ul>
    </div>
  )
}

function SearchEverything({ settings }: { settings: Settings }) {
  const [n, setN] = useState<number | null>(null)
  const refresh = () => call<{ count: number }>('pagesInfo').then((r) => setN(r.count))
  useEffect(() => { refresh() }, [])
  return (
    <div>
      <div className="ctl-row" style={{ paddingTop: 0 }}>
        <div><b>Remember page text</b><p className="muted">Ctrl+K and History find pages by what they said, not just the title. Stored only on this PC, never for Incognito or Guest.</p></div>
        <Toggle on={settings.rememberPageText} onChange={(v) => call('setSettings', { rememberPageText: v })} />
      </div>
      <p className="muted small">{n ?? '…'} pages remembered · <button className="link small" onClick={() => call('clearPages').then(refresh)}>Clear</button></p>
    </div>
  )
}

function DefaultBrowser() {
  const [st, setSt] = useState<{ packaged: boolean; isDefault: boolean } | null>(null)
  const [err, setErr] = useState('')
  const refresh = () => call<{ packaged: boolean; isDefault: boolean }>('defaultState').then(setSt)
  useEffect(() => { refresh(); window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh) }, [])
  if (!st) return null
  if (st.isDefault) return <p className="ok">✓ Abyss is your default browser.</p>
  return (
    <div className="updates">
      <p className="muted">Links from Discord, email and other apps will open in Abyss. Windows asks you to confirm in its Settings: click <b>Set default</b> there.</p>
      <button className="btn primary" disabled={!st.packaged} onClick={() => call('makeDefault').catch((e: any) => setErr(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))}>Make Abyss the default browser</button>
      {!st.packaged && <p className="muted small">Available in the installed app.</p>}
      {err && <p className="error">{err}</p>}
    </div>
  )
}

export default function SettingsPanel({ settings, update, state }: { settings: Settings; update: UpdateState | null; state: BrowserState }) {
  const [ver, setVer] = useState<{ app: string; chrome: string; electron: string } | null>(null)
  useEffect(() => { call<typeof ver>('version').then(setVer) }, [])

  return (
    <div className="settings">
      <h2><Icon name="gear" /> Settings</h2>
      <h3>Accounts</h3>
      <Accounts state={state} />

      <h3>Default browser</h3>
      <DefaultBrowser />

      <h3>Import from another browser</h3>
      <Import />

      <h3>Theme</h3>
      <div className="themes">
        {allThemes().map((t) => (
          <button key={t.id} className={'theme-card' + (settings.theme === t.id ? ' on' : '')} onClick={() => { sfx.click(); call('setSettings', { theme: t.id }) }}
            style={{ background: t.vars['--bg'], color: t.vars['--text'], borderColor: settings.theme === t.id ? t.vars['--accent'] : t.vars['--line'] }}>
            <span className="swatch" style={{ background: t.vars['--grad'] }} />
            <b style={{ fontFamily: t.vars['--font'] }}>{t.name}</b>
            <small style={{ color: t.vars['--muted'] }}>{t.tagline}</small>
            <span className="theme-edit" role="button" title={isCustom(t.id) ? 'Edit this theme' : 'Make your own version of this theme'}
              onClick={(e) => { e.stopPropagation(); openThemeStudio({ id: t.id }) }}><Icon name="edit" size={13} /></span>
          </button>
        ))}
        <button className="theme-card theme-new" onClick={() => { sfx.click(); openThemeStudio() }}>
          <Icon name="plus" />
          <b>Create theme</b>
          <small className="muted">Pick colours, or describe it to the AI</small>
        </button>
      </div>

      <div className="ctl-row"><div><b>Interface sounds</b><p className="muted">Short synthesized clicks and blips.</p></div><Toggle on={settings.sounds} onChange={(v) => call('setSettings', { sounds: v })} /></div>
      <div className="ctl-row">
        <div><b>Tabs</b><p className="muted">Across the top like Chrome, or down the side.</p></div>
        <Dropdown className="inline" value={settings.tabLayout} onChange={(v) => call('setSettings', { tabLayout: v })}
          choices={[{ value: 'top', label: 'Top', hint: 'like Chrome' }, { value: 'side', label: 'Side', hint: 'a list down the left' }]} />
      </div>
      {settings.tabLayout === 'side' && <div className="ctl-row"><div><b>Compact sidebar</b><p className="muted">Icons only. Ctrl+Shift+B.</p></div><Toggle on={settings.sidebarCollapsed} onChange={(v) => call('setSettings', { sidebarCollapsed: v })} /></div>}
      <div className="ctl-row">
        <div><b>Search engine</b></div>
        <Dropdown className="inline" value={settings.searchEngine} onChange={(v) => call('setSettings', { searchEngine: v })}
          choices={[
            { value: 'duckduckgo', label: 'DuckDuckGo', hint: 'private, no tracking' },
            { value: 'brave', label: 'Brave Search', hint: 'private, own index' },
            { value: 'google', label: 'Google' },
            { value: 'bing', label: 'Bing' }
          ]} />
      </div>

      <h3>Updates</h3>
      <Updates u={update} />

      <h3>Side apps</h3>
      <div className="ctl-row">
        <div><b>Show the side apps rail</b><p className="muted">WhatsApp, Telegram, Discord, Spotify and more on the right edge. An app keeps running when you close its panel, so music keeps playing; right-click its icon to quit it.</p></div>
        <Toggle on={settings.appRail} onChange={(v) => call('setSettings', { appRail: v })} />
      </div>

      <h3>Browsing</h3>
      <div className="ctl-row">
        <div><b>Mouse gestures</b><p className="muted">Hold the right button and draw: ← back, → forward, ↓ new tab, ↑ reopen closed tab, ↓→ close tab, ↑↓ reload. Reload open pages after changing this.</p></div>
        <Toggle on={settings.mouseGestures !== false} onChange={(v) => call('setSettings', { mouseGestures: v })} />
      </div>
      <div className="ctl-row">
        <div><b>Translate pages to</b><p className="muted">Right-click a page → Translate page. The AI translates in place and keeps the layout.</p></div>
        <Dropdown className="inline" value={settings.translateTo || 'English'} onChange={(v) => call('setSettings', { translateTo: v })}
          choices={['English', 'Russian', 'Ukrainian', 'Spanish', 'Portuguese', 'French', 'German', 'Chinese', 'Japanese', 'Arabic'].map((l) => ({ value: l, label: l }))} />
      </div>

      <h3>AI</h3>
      <div className="ctl-row">
        <div><b>AI menu when you select text</b><p className="muted">Select text on any page to get Explain, Translate, Rewrite and Ask AI. Reload open pages after changing this.</p></div>
        <Toggle on={settings.aiSelectMenu !== false} onChange={(v) => call('setSettings', { aiSelectMenu: v })} />
      </div>

      <h3>Extensions <span className="beta">beta</span></h3>
      <Extensions />

      <h3>Search everything</h3>
      <SearchEverything settings={settings} />

      <h3>Passwords &amp; archive</h3>
      <div className="pw-links">
        <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('abyss-panel', { detail: 'passwords' }))}><Icon name="key" size={14} /> Passwords</button>
        <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('abyss-panel', { detail: 'archive' }))}><Icon name="archive" size={14} /> Archived tabs</button>
      </div>

      <h3>Privacy</h3>
      <ul className="facts">
        <li>No telemetry. Abyss sends nothing about you anywhere.</li>
        <li>No sponsored tiles, no news feed, no crypto.</li>
        <li>Ad & tracker blocking is on by default.</li>
        <li>Each Space has its own cookies and logins.</li>
      </ul>

      <h3>Keyboard</h3>
      <ul className="keys">
        {[['Ctrl+K', 'Command bar'], ['Ctrl+Shift+N', 'New Incognito tab'], ['Ctrl+Shift+A', 'Ask AI about this tab'], ['Ctrl+T / Ctrl+W', 'New / close tab'], ['Ctrl+Shift+T', 'Reopen closed tab'], ['Ctrl+L', 'Address bar'], ['Ctrl+Tab', 'Next tab'], ['Ctrl+1…9', 'Go to tab'], ['Ctrl+F', 'Find in page'], ['Shift+click a link', 'Peek at it'], ['Ctrl+Alt+V', 'Mini player: click-through on/off'], ['Ctrl+Shift+G', 'Abyss Control'], ['Ctrl+D', 'Bookmark'], ['Ctrl+H / Ctrl+J', 'History / Downloads'], ['F11 / F12', 'Fullscreen / DevTools']].map(([k, v]) => (
          <li key={k}><kbd>{k}</kbd><span>{v}</span></li>
        ))}
      </ul>
      {ver && <p className="muted small">Abyss {ver.app} · Chromium {ver.chrome} · Electron {ver.electron}</p>}
    </div>
  )
}
